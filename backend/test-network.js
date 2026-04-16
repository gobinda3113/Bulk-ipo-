const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

(async () => {
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    
    page.on('response', async (response) => {
        const url = response.url();
        if (url.includes('captcha') || response.headers()['content-type']?.includes('image') || response.headers()['content-type']?.includes('json')) {
             try {
                 if (url.includes('iporesult.cdsc.com.np/result')) {
                     console.log('API Response URL:', url);
                     const text = await response.text();
                     console.log('Snippet:', text.substring(0, 100));
                 }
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
