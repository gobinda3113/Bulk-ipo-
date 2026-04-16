const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    const page = await browser.newPage();
    try {
        await page.goto('https://iporesult.cdsc.com.np/', { waitUntil: 'networkidle2' });
        
        const inputSelector = 'ng-select[name="companyShare"] input';
        await page.waitForSelector(inputSelector, { timeout: 10000 });
        await page.click(inputSelector);
        await page.keyboard.press('ArrowDown');
        
        await page.waitForSelector('ng-dropdown-panel .ng-option', { timeout: 5000 });
        
        // Select first company
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        
        await page.type('#boid', '1301234567891234', { delay: 10 });
        // Type clearly wrong captcha
        await page.type('#userCaptcha', '00000', { delay: 10 });
        
        let dialogMsg = "";
        page.on('dialog', d => {
            dialogMsg = d.message();
            console.log('Dialog:', dialogMsg);
            d.accept();
        });

        await page.click('button[type="submit"]');
        
        console.log("Waiting for result...");
        
        console.log("Waiting 3s for any error to show up...");
        await new Promise(r => setTimeout(r, 3000));
        
        const html = await page.evaluate(() => document.body.innerHTML);
        const fs = require('fs');
        fs.writeFileSync('error_dom.html', html);
        console.log("Error DOM saved!");
        
    } catch(e) {
        console.log("Error:", e.message);
    } finally {
        await browser.close();
    }
})();
