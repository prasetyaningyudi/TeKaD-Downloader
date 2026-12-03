import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { login } from './login.js';
import { runDownloadSteps, ensureOutputDir } from './download.js';
import { sendEmail } from './email.js';
import { log as defaultLog, warn as defaultWarn, ask as defaultAsk, timestamp } from './helpers.js';

export function loadConfig() {
  const candidates = ['config.local.json', 'config.json'];
  for (const name of candidates) {
    const p = path.resolve(name);
    if (fs.existsSync(p)) {
      const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
      // Override via env: HEADLESS=true/false (dipakai Docker agar selalu headless)
      if (process.env.HEADLESS) cfg.headless = process.env.HEADLESS !== 'false';
      return cfg;
    }
  }
  throw new Error('config.json tidak ditemukan.');
}

export function validateConfig(cfg) {
  if (!cfg.username || !cfg.password) {
    throw new Error('Isi username & password di config.json (atau via UI).');
  }
}

/**
 * Jalankan full flow: launch browser (headed) → login → download.
 * @param {object} config
 * @param {object} [opts]
 * @param {(msg:string)=>void} [opts.log]
 * @param {(msg:string)=>void} [opts.warn]
 * @param {(captchaPath:string)=>Promise<string>} [opts.askCaptcha]
 * @param {string[]} [opts.savedFilesOut] array yang diisi file tersimpan
 */
export async function runFlow(config, opts = {}) {
  const log = opts.log || defaultLog;
  const warn = opts.warn || defaultWarn;
  const askCaptcha = opts.askCaptcha || defaultAsk;

  const outputDir = ensureOutputDir(path.resolve(config.outputDir || 'output'));
  const ctx = {
    outputDir,
    savedFiles: [],
    fileNamePrefix: config.download?.fileNamePrefix || 'data',
    log,
    warn,
    ask: askCaptcha,
  };

  const headless = config.headless === true;
  log(`Browser: ${headless ? 'headless' : 'headed'} | Output: ${outputDir}`);

  const browser = await chromium.launch({ headless });
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.setDefaultTimeout(30000);

  try {
    await login(page, config, { log, warn, askCaptcha });
    await runDownloadSteps(page, config.download, ctx);

    if (config.email?.enabled && ctx.savedFiles.length > 0) {
      try {
        await sendEmail(config.email, ctx.savedFiles, { log, warn });
      } catch (err) {
        warn(`Email gagal terkirim: ${err.message} (file tetap tersimpan).`);
      }
    }

    log(`Selesai pada ${timestamp()}.`);
    if (opts.savedFilesOut) opts.savedFilesOut.push(...ctx.savedFiles);
    return ctx.savedFiles;
  } catch (err) {
    warn(`Error: ${err.message}`);
    const shot = path.join(outputDir, `error-${timestamp()}.png`);
    try {
      await page.screenshot({ path: shot, fullPage: true });
      warn(`Screenshot error: ${shot}`);
    } catch {}
    throw err;
  } finally {
    await browser.close();
  }
}

async function main() {
  const config = loadConfig();
  validateConfig(config);
  try {
    await runFlow(config);
  } catch {
    process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main();
}
