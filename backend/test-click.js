const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteer.use(StealthPlugin());

(async () => {
    const browser = await puppeteer.launch({ 
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'] 
    });
    const page = await browser.newPage();
    try {
        await page.goto('https://iporesult.cdsc.com.np/', { waitUntil: 'networkidle2' });
        
        // Let's try to get to the dropdown
        const inputSelector = 'ng-select[name="companyShare"] input';
        await page.waitForSelector(inputSelector, { timeout: 10000 });
        
        // Try focusing and typing empty string, or ArrowDown
        console.log("Found ng-select input, interacting");
        await page.focus(inputSelector);
        await page.click(inputSelector);
        await page.keyboard.press('ArrowDown');
        
        await page.waitForSelector('ng-dropdown-panel .ng-option', { timeout: 5000 });
        const companies = await page.$$eval('ng-dropdown-panel .ng-option', opts => {
            return opts.map(opt => ({
                id: opt.querySelector('.ng-option-label')?.textContent?.trim() || opt.textContent?.trim(),
                name: opt.textContent?.trim()
            }));
        });
        
        console.log("Companies found: ", companies.length);
        console.log(companies.slice(0, 3));
    } catch(e) {
        console.log("Error:", e.message);
    } finally {
        await browser.close();
    }
})();
