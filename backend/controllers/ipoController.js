/**
 * CDSC IPO portal automation via Puppeteer + stealth.
 * Canonical approach: drive the live Angular app (cookies + dynamic captcha).
 * See BULK_IPO_PROMPT_AND_PLAN.md for API contract.
 */

const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');

puppeteer.use(StealthPlugin());

/**
 * Bundled Chromium often hangs on Windows (WS endpoint timeout). Prefer system Chrome.
 * Override with env: PUPPETEER_EXECUTABLE_PATH=C:\...\chrome.exe
 */
function resolveChromeExecutable() {
  const envPath = process.env.PUPPETEER_EXECUTABLE_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;

  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA;
    const candidates = [
      local && path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ];
    for (const c of candidates) {
      if (c && fs.existsSync(c)) return c;
    }
  }

  if (process.platform === 'darwin') {
    const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    if (fs.existsSync(mac)) return mac;
  }

  return null;
}

async function launchBrowser() {
  const opts = {
    headless: true,
    /** Default 30000ms causes "Timed out waiting for the WS endpoint" on slow/first run */
    timeout: 120000,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
    ],
  };

  const chromeExe = resolveChromeExecutable();
  if (chromeExe) {
    console.log('[puppeteer] Using executable:', chromeExe);
    return puppeteer.launch({ ...opts, executablePath: chromeExe });
  }

  try {
    console.log('[puppeteer] Using channel: chrome (install Google Chrome if this fails)');
    return await puppeteer.launch({ ...opts, channel: 'chrome' });
  } catch (e) {
    console.warn('[puppeteer] channel:chrome failed, trying bundled Chromium:', e.message);
    return puppeteer.launch({ ...opts });
  }
}

/** @type {Map<string, { browser: import('puppeteer').Browser, page: import('puppeteer').Page, lastActive: number, companies: Array<{ id: string, name: string }> }>} */
const activeSessions = new Map();

/** Spec: sessions expire after 10 minutes idle */
const SESSION_TTL_MS = 10 * 60 * 1000;

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/** Tight polling — only extend intervals if CDSC is slow, not by default. */
const POLL_MS = 80;
const CAPTCHA_DOM_ATTEMPTS = 32;
const RESULT_POLL_MS = 100;

/**
 * Puppeteer Page uses on/off (mitt). Some code paths (RxJS fromEvent) treat the target as a
 * Node EventEmitter and call addListener/removeListener. If only one alias exists, teardown can
 * throw "page.removeListener is not a function". Always bind both from on/off when present.
 */
function patchPageEventEmitterAliases(page) {
  if (!page || typeof page.on !== 'function' || typeof page.off !== 'function') return;
  page.addListener = page.on.bind(page);
  page.removeListener = page.off.bind(page);
}

/** When true, `page.on('response')` fills `meta.captchaSink` with PNG/JPEG bytes from CDSC. */
function attachCdscCaptchaNetworkListener(page, meta) {
  if (!meta.listenCaptchaNetwork) return;
  const handler = async (response) => {
    try {
      const url = response.url();
      if (!url.includes('cdsc.com.np')) return;
      const ct = (response.headers()['content-type'] || '').toLowerCase();
      if (!ct.startsWith('image/')) return;
      const buf = await response.buffer();
      if (buf && buf.length >= 600) {
        meta.captchaSink.networkBase64 = buf.toString('base64');
      }
    } catch (_) {
      /* ignore aborted bodies */
    }
  };
  page.on('response', handler);
  meta._captchaResponseHandler = handler;
}

async function readDomCaptchaBase64(page) {
  return page.evaluate(() => {
    const img = document.querySelector('img[alt="captcha"]');
    if (!img?.src) return null;
    const commaIdx = img.src.indexOf(',');
    if (commaIdx > 0 && img.src.startsWith('data:image')) {
      return img.src.substring(commaIdx + 1);
    }
    return null;
  });
}

async function readDomCaptchaFullSrc(page) {
  return page.evaluate(() => {
    const img = document.querySelector('img[alt="captcha"]');
    return img?.src || null;
  });
}

async function grabCaptchaDom(page) {
  for (let attempt = 0; attempt < CAPTCHA_DOM_ATTEMPTS; attempt++) {
    const base64 = await readDomCaptchaBase64(page);
    if (base64 && base64.length > 500) {
      console.log(`[captcha:dom] ok attempt ${attempt + 1} len=${base64.length}`);
      return base64;
    }
    await delay(POLL_MS);
  }
  console.log('[captcha:dom] timeout');
  return null;
}

/** First paint: race network (optional) vs DOM — both come from live CDSC tab. */
async function captureInitialCaptcha(page, session) {
  const maxWait = Date.now() + POLL_MS * CAPTCHA_DOM_ATTEMPTS;
  while (Date.now() < maxWait) {
    if (session.listenCaptchaNetwork) {
      const net = session.captchaSink?.networkBase64;
      if (net && net.length > 500) {
        console.log('[captcha] initial from CDSC network response len=', net.length);
        return net;
      }
    }
    const dom = await readDomCaptchaBase64(page);
    if (dom && dom.length > 500) {
      console.log('[captcha] initial from DOM data URL len=', dom.length);
      return dom;
    }
    await delay(POLL_MS);
  }
  return grabCaptchaDom(page);
}

/**
 * After reload/refresh: need a *new* image (network byte change or new data URL).
 * `prevDom` / `prevNet` must be captured *before* clicking reload, or the listener/DOM
 * may already show the new captcha and we never observe a diff.
 */
async function captureCaptchaAfterRefresh(page, session, prev) {
  const prevNet =
    prev?.prevNet !== undefined
      ? prev.prevNet
      : session.listenCaptchaNetwork
        ? session.captchaSink?.networkBase64
        : null;
  const prevDom = prev?.prevDom !== undefined ? prev.prevDom : await readDomCaptchaFullSrc(page);
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    if (session.listenCaptchaNetwork) {
      const net = session.captchaSink?.networkBase64;
      if (net && net.length > 500 && net !== prevNet) {
        console.log('[captcha] refresh via CDSC network len=', net.length);
        return net;
      }
    }
    const dom = await readDomCaptchaBase64(page);
    const full = await readDomCaptchaFullSrc(page);
    if (dom && dom.length > 500 && full !== prevDom) {
      console.log('[captcha] refresh via DOM len=', dom.length);
      return dom;
    }
    await delay(POLL_MS);
  }
  return grabCaptchaDom(page);
}

async function triggerCaptchaRefresh(page, session) {
  const prevDom = await readDomCaptchaFullSrc(page);
  const prevNet = session.listenCaptchaNetwork ? session.captchaSink?.networkBase64 : null;
  try {
    const selector = 'button[tooltip="Reload Captcha"], .bi-arrow-counterclockwise';
    const btn = await page.$(selector);
    if (btn) {
      // Use native Puppeteer click which fires trusted mouse events
      // Find the parent button if we matched the icon
      await page.evaluate((el) => {
        const pBtn = el.closest('button') || el;
        pBtn.scrollIntoView({ behavior: 'instant', block: 'center' });
      }, btn);
      await delay(100);
      try {
        await page.click('button[tooltip="Reload Captcha"]');
      } catch (e) {
        await btn.click();
      }
    } else {
      console.log('[triggerCaptchaRefresh] Reload button not found in DOM.');
    }
    return await captureCaptchaAfterRefresh(page, session, { prevDom, prevNet });
  } catch (e) {
    console.log('[triggerCaptchaRefresh]', e.message);
    return grabCaptchaDom(page);
  }
}

/** Poll DOM for CDSC result / captcha iframe (avoids waitForFunction teardown edge cases). */
async function waitForPostSubmitUi(page, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await page.evaluate(() => {
      const sEl = document.querySelector('.text-success b');
      const eEl = document.querySelector('.text-danger b');
      const iEl = document.querySelector('.validation-icons p.text-danger');
      const toast = document.querySelector('.toast-message');
      const iFrame = document.querySelector('iframe[id^="TSBr"]');
      return Boolean(
        (sEl && sEl.innerText.trim()) ||
          (eEl && eEl.innerText.trim()) ||
          (toast && toast.innerText.trim()) ||
          iFrame ||
          (iEl && iEl.innerText.trim() && iEl.closest('div[hidden]') === null)
      );
    });
    if (ready) return;
    await delay(RESULT_POLL_MS);
  }
}

function resolveCompanyLabel(session, companyShareId, companyName) {
  if (companyShareId != null && String(companyShareId).length > 0 && session.companies?.length) {
    const found = session.companies.find((c) => String(c.id) === String(companyShareId));
    if (found?.name) return found.name;
  }
  return companyName ? String(companyName) : '';
}

async function reloadPage(page, session) {
  if (session.captchaSink) session.captchaSink.networkBase64 = null;
  await page.goto('https://iporesult.cdsc.com.np/', {
    waitUntil: 'domcontentloaded',
    timeout: 25000,
  });
  await page.waitForSelector('img[alt="captcha"]', { timeout: 10000 });
  return captureInitialCaptcha(page, session);
}

/** GET /api/init?listenCaptcha=1 — optional CDSC network image sniffing (same bytes the site loads). */
async function initSession(req, res) {
  let browser = null;
  try {
    const q = req.query.listenCaptcha;
    const listenCaptchaNetwork =
      q === '1' ||
      q === 'true' ||
      q === true ||
      (typeof q === 'string' && ['yes', 'on'].includes(q.toLowerCase()));

    browser = await launchBrowser();
    const page = await browser.newPage();
    patchPageEventEmitterAliases(page);

    const sessionPre = {
      listenCaptchaNetwork,
      captchaSink: { networkBase64: null },
    };
    attachCdscCaptchaNetworkListener(page, sessionPre);

    await page.goto('https://iporesult.cdsc.com.np/', {
      waitUntil: 'domcontentloaded',
      timeout: 25000,
    });
    await page.waitForSelector('img[alt="captcha"]', { timeout: 10000 });

    const captchaBase64 = await captureInitialCaptcha(page, sessionPre);

    const inputSelector = 'ng-select[name="companyShare"] input';
    await page.waitForSelector(inputSelector, { timeout: 10000 });
    await page.click(inputSelector);
    await page.keyboard.press('ArrowDown');

    await page.waitForSelector('ng-dropdown-panel .ng-option', { timeout: 5000 }).catch(() => {});

    const companies = await page.$$eval('ng-dropdown-panel .ng-option', (opts) =>
      opts.map((opt) => ({
        id: opt.querySelector('.ng-option-label')?.textContent?.trim() || opt.textContent?.trim(),
        name: opt.textContent?.trim(),
      }))
    );

    await page.keyboard.press('Escape');

    const sessionId = uuidv4();
    activeSessions.set(sessionId, {
      browser,
      page,
      lastActive: Date.now(),
      companies,
      listenCaptchaNetwork: sessionPre.listenCaptchaNetwork,
      captchaSink: sessionPre.captchaSink,
    });
    browser = null;

    console.log(
      `[initSession] Session ${sessionId} created. ${companies.length} companies. listenNetwork=${listenCaptchaNetwork}`
    );

    res.json({
      success: true,
      sessionId,
      captchaBase64,
      companies,
      listenCaptchaNetwork: sessionPre.listenCaptchaNetwork,
    });
  } catch (error) {
    console.error('[initSession] Error:', error.message);
    if (browser) await browser.close().catch(() => {});
    const hint =
      /WS endpoint|timeout|30000/i.test(String(error.message))
        ? ' Install Google Chrome or set PUPPETEER_EXECUTABLE_PATH to chrome.exe. First Chromium download can also be slow—retry.'
        : '';
    res.status(502).json({
      success: false,
      error: 'Failed to start session. Upstream may be blocking or overloaded.',
      message: error.message + hint,
    });
  }
}

/** POST /api/check-single */
async function checkSingle(req, res) {
  const { sessionId, companyShareId, companyName, boid, captcha } = req.body || {};

  if (!sessionId || !activeSessions.has(sessionId)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid or expired session. Call GET /api/init again.',
    });
  }

  if (!boid || captcha == null || String(captcha).trim() === '') {
    return res.status(400).json({
      success: false,
      error: 'boid and captcha are required.',
    });
  }

  const session = activeSessions.get(sessionId);
  session.lastActive = Date.now();
  const { page } = session;
  patchPageEventEmitterAliases(page);

  const labelForSelect = resolveCompanyLabel(session, companyShareId, companyName);
  if (!labelForSelect) {
    return res.status(400).json({
      success: false,
      error: 'companyShareId or companyName is required to select IPO.',
    });
  }

  try {
    console.log(`[checkSingle] BOID=${boid}, label=${labelForSelect.slice(0, 30)}…`);

    // Clear all form fields before filling
    // The ng-select needs special handling: clear via the 'x' button or keyboard
    await page.evaluate(() => {
      const boidEl = document.querySelector('#boid');
      const captchaEl = document.querySelector('#userCaptcha');
      if (boidEl) { boidEl.value = ''; boidEl.dispatchEvent(new Event('input', { bubbles: true })); }
      if (captchaEl) { captchaEl.value = ''; captchaEl.dispatchEvent(new Event('input', { bubbles: true })); }
      // Clear ng-select by clicking the clear button if present
      const clearBtn = document.querySelector('ng-select[name="companyShare"] .ng-clear-wrapper');
      if (clearBtn) clearBtn.click();
    });
    await delay(200);

    const inputSelector = 'ng-select[name="companyShare"] input';
    await page.waitForSelector(inputSelector, { timeout: 5000 });

    await page.click(inputSelector);
    await page.type(inputSelector, labelForSelect.substring(0, 40), { delay: 10 });

    try {
      await page.waitForSelector('ng-dropdown-panel .ng-option', { timeout: 3000 });
    } catch (e) {
      console.log('[checkSingle] Dropdown wait, trying ArrowDown...');
      await page.keyboard.press('ArrowDown');
      await page.waitForSelector('ng-dropdown-panel .ng-option', { timeout: 3000 }).catch(() => {});
    }

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await delay(100);

    // Triple-click to select all text, then replace with new value
    await page.click('#boid', { clickCount: 3 });
    await page.keyboard.press('Backspace');
    await page.type('#boid', String(boid), { delay: 10 });

    await page.click('#userCaptcha', { clickCount: 3 });
    await page.keyboard.press('Backspace');
    await page.type('#userCaptcha', String(captcha), { delay: 10 });

    console.log('[checkSingle] Submitting form...');
    await page.click('button[type="submit"]');

    let resultText = '';
    let isCaptchaError = false;

    const alertListener = async (dialog) => {
      console.log(`[checkSingle] Dialog: "${dialog.message()}"`);
      const msg = dialog.message().toLowerCase();
      if (msg.includes('captcha') || msg.includes('invalid') || msg.includes('wrong')) {
        isCaptchaError = true;
        resultText = dialog.message();
      }
      await dialog.dismiss();
    };
    page.on('dialog', alertListener);

    try {
      try {
        await waitForPostSubmitUi(page, 8000);
      } catch (e) {
        console.log('[checkSingle] wait for result UI:', e.message);
      }

      await delay(100);
    } finally {
      try {
        page.off('dialog', alertListener);
      } catch (e) {
        console.warn('[checkSingle] dialog listener cleanup:', e.message);
      }
    }

    if (isCaptchaError) {
      console.log('[checkSingle] Captcha error (dialog)');
      const newCaptcha = await triggerCaptchaRefresh(page, session);
      return res.json({
        success: false,
        message: resultText || 'Invalid captcha',
        isCaptchaError: true,
        boid,
        captchaBase64: newCaptcha,
      });
    }

    const domData = await page.evaluate(() => {
      const successEl = document.querySelector('.text-success b');
      const errorEl = document.querySelector('.text-danger b');
      const invalidBoidEl = document.querySelector('.validation-icons p.text-danger');
      const toast = document.querySelector('.toast-message');
      const iFrame = document.querySelector('iframe[id^="TSBr"]');

      let text = '';
      let captchaErr = false;

      if (iFrame) {
        text = 'Invalid Captcha / Request Blocked';
        captchaErr = true;
      } else if (toast && toast.innerText.trim()) {
        text = toast.innerText.trim();
        if (text.toLowerCase().includes('captcha')) captchaErr = true;
      } else if (successEl && successEl.innerText.trim()) {
        text = successEl.innerText.trim();
      } else if (errorEl && errorEl.innerText.trim()) {
        text = errorEl.innerText.trim();
        if (text.toLowerCase().includes('captcha')) captchaErr = true;
      } else if (
        invalidBoidEl &&
        invalidBoidEl.innerText.trim() &&
        invalidBoidEl.closest('div[hidden]') === null
      ) {
        text = invalidBoidEl.innerText.trim();
      }
      return { text, captchaErr };
    });

    if (domData.text) {
      resultText = domData.text;
      if (domData.captchaErr) isCaptchaError = true;
    }

    if (!resultText) {
      resultText = 'No result text found. Might be invalid BOID or unknown error.';
    }

    console.log(`[checkSingle] Result: "${resultText}", isCaptchaError=${isCaptchaError}`);

    let newCaptcha = null;
    if (isCaptchaError) {
      newCaptcha = await reloadPage(page, session);
    }

    const lower = resultText.toLowerCase();
    const success =
      !isCaptchaError && !lower.includes('sorry') && !lower.includes('invalid');

    res.json({
      success,
      message: resultText,
      isCaptchaError,
      boid,
      ...(newCaptcha && { captchaBase64: newCaptcha }),
    });
  } catch (error) {
    console.error('[checkSingle] Error:', error.message);
    try {
      const newCaptcha = await reloadPage(page, session);
      res.status(500).json({
        success: false,
        error: 'Check failed; page was reloaded.',
        message: error.message,
        captchaBase64: newCaptcha,
      });
    } catch (e2) {
      res.status(500).json({
        success: false,
        error: 'Check failed. Session may be broken; start a new session.',
        message: error.message,
      });
    }
  }
}

async function refreshCaptcha(req, res) {
  const { sessionId } = req.body || {};

  if (!sessionId || !activeSessions.has(sessionId)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid or expired session.',
    });
  }

  const session = activeSessions.get(sessionId);
  session.lastActive = Date.now();
  const { page } = session;
  patchPageEventEmitterAliases(page);
  if (!session.captchaSink) session.captchaSink = { networkBase64: null };

  try {
    // Full page reload guarantees a fresh captcha from the CDSC server.
    // The Angular reload button is unreliable with synthetic clicks.
    const newBase64 = await reloadPage(page, session);
    if (!newBase64) {
      throw new Error('Could not grab new captcha after page reload');
    }
    res.json({ success: true, captchaBase64: newBase64 });
  } catch (error) {
    console.error('[refreshCaptcha] Error:', error.message);
    res.status(500).json({ success: false, error: 'Failed to refresh captcha.' });
  }
}

/** GET /api/companies?sessionId= */
async function getCompanies(req, res) {
  try {
    const sessionId = req.query.sessionId;
    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(400).json({
        success: false,
        error: 'Query parameter sessionId is required.',
      });
    }
    if (!activeSessions.has(sessionId)) {
      return res.status(404).json({
        success: false,
        error: 'Invalid or expired session.',
      });
    }
    const session = activeSessions.get(sessionId);
    session.lastActive = Date.now();
    res.json({ success: true, companies: session.companies || [] });
  } catch (e) {
    res.status(500).json({ success: false, error: 'Failed to load companies.' });
  }
}

async function endSession(req, res) {
  const sessionId = req.query.sessionId || req.body?.sessionId;
  if (sessionId && activeSessions.has(sessionId)) {
    const { browser } = activeSessions.get(sessionId);
    await browser.close().catch(console.error);
    activeSessions.delete(sessionId);
  }
  res.json({ success: true });
}

setInterval(() => {
  const now = Date.now();
  for (const [id, session] of activeSessions.entries()) {
    if (now - session.lastActive > SESSION_TTL_MS) {
      console.log(`[session] TTL expired: ${id}`);
      session.browser.close().catch(console.error);
      activeSessions.delete(id);
    }
  }
}, 2 * 60 * 1000);

module.exports = {
  initSession,
  checkSingle,
  refreshCaptcha,
  getCompanies,
  endSession,
};
