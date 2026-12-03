import fs from 'node:fs';
import path from 'node:path';
import { attachCaptchaInterceptor } from './captcha-auto.js';
import { log as defaultLog, warn as defaultWarn, ask as defaultAsk } from './helpers.js';

const SELECTORS = {
  username: '#emailaddress',
  password: '#password',
  captchaCanvas: 'canvas#captcha',
  captchaInput: 'input[formcontrolname="captcha"]',
  loginButton: 'button:has-text("Log In")',
  refreshCaptcha: '.fe-refresh-cw',
};

async function fillCredentials(page, config) {
  await page.waitForSelector(SELECTORS.username, { timeout: 30000 });
  await page.fill(SELECTORS.username, config.username);
  await page.fill(SELECTORS.password, config.password);
}

async function captureCaptcha(page, outPath) {
  const canvas = page.locator(SELECTORS.captchaCanvas).first();
  await canvas.waitFor({ state: 'visible', timeout: 10000 });
  await canvas.screenshot({ path: outPath });
}

async function isLoggedIn(page) {
  try {
    await page.waitForFunction(
      () => !document.querySelector('form[name="login-form"]'),
      { timeout: 8000 }
    );
    return true;
  } catch {
    return false;
  }
}

async function getToastMessage(page) {
  const toast = page.locator('.p-toast-message').first();
  if ((await toast.count()) === 0) return null;
  if (!(await toast.isVisible().catch(() => false))) return null;
  return (await toast.innerText().catch(() => '')).trim();
}

async function refreshCaptcha(page) {
  const refresh = page.locator(SELECTORS.refreshCaptcha).first();
  if ((await refresh.count()) > 0 && (await refresh.isVisible().catch(() => false))) {
    await refresh.click();
    await page.waitForTimeout(400);
  }
}

/**
 * @param {import('playwright').Page} page
 * @param {object} config
 * @param {object} [opts]
 * @param {(msg:string)=>void} [opts.log]
 * @param {(warn:string)=>void} [opts.warn]
 * @param {(captchaPath:string)=>Promise<string>} [opts.askCaptcha] fallback manual
 * @param {boolean} [opts.autoCaptcha=true]
 */
export async function login(page, config, opts = {}) {
  const log = opts.log || defaultLog;
  const warn = opts.warn || defaultWarn;
  const askCaptcha = opts.askCaptcha || defaultAsk;
  const autoCaptcha = opts.autoCaptcha !== false;
  const maxRetries = config.captchaMaxRetries ?? 3;
  const captchaPath = path.resolve('captcha.png');

  const interceptor = autoCaptcha ? attachCaptchaInterceptor(page) : null;

  await page.goto(config.baseUrl, { waitUntil: 'networkidle', timeout: 60000 });
  await fillCredentials(page, config);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    log(`Attempt login ${attempt}/${maxRetries}...`);

    let code = null;

    if (interceptor) {
      try {
        // Kode dari response captcha saat page load / refresh sebelumnya
        code = await interceptor.waitForCode(3000);
        log('Captcha otomatis ter-decrypt.');
      } catch {
        // Belum ada response → paksa refresh agar request baru terjadi
        try {
          const wait = interceptor.waitForCode(10000);
          await refreshCaptcha(page);
          code = await wait;
          log('Captcha otomatis ter-decrypt (refresh).');
        } catch (err) {
          warn(`Auto-captcha gagal: ${err.message}`);
        }
      }
    }

    if (!code) {
      // Fallback manual: user lihat gambar, ketik di terminal/UI
      await captureCaptcha(page, captchaPath);
      try {
        const { exec } = await import('node:child_process');
        exec(`start "" "${captchaPath}"`);
      } catch {}
      code = await askCaptcha(captchaPath);
      if (!code) {
        warn('Captcha kosong.');
        continue;
      }
      log('Captcha manual diterima.');
    }

    await page.fill(SELECTORS.captchaInput, code);
    await page.click(SELECTORS.loginButton);

    if (await isLoggedIn(page)) {
      log('Login berhasil!');
      try { fs.unlinkSync(captchaPath); } catch {}
      return true;
    }

    const toast = await getToastMessage(page);
    if (toast) warn(`Server: ${toast.replace(/\s+/g, ' ')}`);
    else warn('Login gagal (masih di halaman login).');

    if (interceptor) interceptor.clear();
    await refreshCaptcha(page);
    await page.fill(SELECTORS.captchaInput, '');
    await page.waitForTimeout(300);
  }

  throw new Error(`Login gagal setelah ${maxRetries} percobaan captcha.`);
}
