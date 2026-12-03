import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto('https://spanint.kemenkeu.go.id/tkd/#/home/login', { waitUntil: 'networkidle', timeout: 60000 });
await page.locator('#emailaddress').waitFor({ state: 'visible', timeout: 30000 });

const checks = [
  ['username', '#emailaddress'],
  ['password', '#password'],
  ['captcha canvas', 'canvas#captcha'],
  ['captcha input', 'input[formcontrolname="captcha"]'],
  ['login button', 'button:has-text("Log In")'],
  ['refresh captcha', '.fe-refresh-cw'],
];

let ok = true;
for (const [name, sel] of checks) {
  const count = await page.locator(sel).count();
  console.log(`${count > 0 ? 'OK' : 'FAIL'} ${name} (${sel})`);
  if (!count) ok = false;
}

const canvas = page.locator('canvas#captcha').first();
await canvas.screenshot({ path: 'captcha-test.png' });
console.log('OK captcha screenshot: captcha-test.png');

await browser.close();
process.exit(ok ? 0 : 1);
