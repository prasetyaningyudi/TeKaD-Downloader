import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto('https://spanint.kemenkeu.go.id/tkd/#/home/login', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(3000);

console.log('URL:', page.url());
console.log('--- HTML ---');
console.log(await page.content());

await browser.close();
