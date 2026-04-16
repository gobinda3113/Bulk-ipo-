const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    const page = await browser.newPage();
    try {
        await page.goto('https://iporesult.cdsc.com.np/', { waitUntil: 'networkidle2' });
        const html = await page.content();
        const fs = require('fs');
        fs.writeFileSync('dom.html', html);
        console.log("DOM saved");
    } catch(e) {
        console.log(e);
    } finally {
        await browser.close();
    }
})();
