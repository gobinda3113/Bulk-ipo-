const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

(async () => {
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    try {
        await page.goto('https://iporesult.cdsc.com.np/', { waitUntil: 'networkidle2' });
        await page.waitForSelector('img[alt="captcha"]', { timeout: 10000 });
        await new Promise(r => setTimeout(r, 2000));
        
        // Get full prefix
        const prefix = await page.evaluate(() => {
            const img = document.querySelector('img[alt="captcha"]');
            if (!img) return 'NO IMG';
            // Get just the prefix portion before actual base64 data
            const commaIdx = img.src.indexOf(',');
            return commaIdx > 0 ? img.src.substring(0, commaIdx + 1) : img.src.substring(0, 50);
        });
        
        console.log("EXACT PREFIX:", JSON.stringify(prefix));
        
    } catch(e) {
        console.log("Error:", e.message);
    } finally {
        await browser.close();
    }
})();
