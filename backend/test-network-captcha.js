const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

(async () => {
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    
    // We want to intercept all requests and log them
    await page.setRequestInterception(true);
    page.on('request', interceptedRequest => {
        if (interceptedRequest.url().includes('captcha')) {
            console.log('Intercepted Captcha Request URL:', interceptedRequest.url());
        }
        interceptedRequest.continue();
    });

    page.on('response', async (response) => {
        const url = response.url();
        if (url.includes('captcha')) {
             try {
                console.log('Captcha Response URL:', url);
                const buffer = await response.buffer();
                console.log('Captcha buffer length:', buffer.length);
             } catch(e) {}
        }
    });

    try {
        await page.goto('https://iporesult.cdsc.com.np/', { waitUntil: 'networkidle2' });
        await new Promise(r => setTimeout(r, 5000));
    } catch(e) {
        console.log("Error:", e.message);
    } finally {
        await browser.close();
    }
})();
