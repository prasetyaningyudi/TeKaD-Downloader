import fs from 'node:fs';
import path from 'node:path';
import { log as defaultLog, warn as defaultWarn, ask as defaultAsk, timestamp } from './helpers.js';

function resolveValue(value) {
  if (typeof value !== 'string') return value;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return value
    .replaceAll('{today}', today)
    .replaceAll('{year}', String(now.getFullYear()))
    .replaceAll('{month}', pad(now.getMonth() + 1))
    .replaceAll('{day}', pad(now.getDate()));
}

async function runStep(page, step, ctx) {
  const timeout = step.timeoutMs ?? 30000;
  const log = ctx.log;
  const warn = ctx.warn;

  switch (step.type) {
    case 'click': {
      log(`Click: ${step.selector}`);
      await page.locator(step.selector).first().click({ timeout });
      break;
    }
    case 'fill': {
      const value = resolveValue(step.value ?? '');
      log(`Fill: ${step.selector} = ${value}`);
      await page.locator(step.selector).first().fill(value, { timeout });
      break;
    }
    case 'select': {
      log(`Select: ${step.selector} = ${step.value}`);
      await page.locator(step.selector).first().selectOption(step.value, { timeout });
      break;
    }
    case 'goto': {
      log(`Goto: ${step.url}`);
      await page.goto(step.url, { waitUntil: 'domcontentloaded', timeout });
      break;
    }
    case 'wait': {
      log(`Wait: ${step.selector}`);
      await page.locator(step.selector).first().waitFor({ state: 'visible', timeout });
      break;
    }
    case 'waitHidden': {
      log(`Wait hidden: ${step.selector}`);
      await page.locator(step.selector).first().waitFor({ state: 'hidden', timeout });
      break;
    }
    case 'waitDownload': {
      log('Menunggu file download...');
      let download = ctx.pendingDownloads.shift();
      if (!download) {
        download = await page.waitForEvent('download', { timeout });
      }
      const original = download.suggestedFilename() || `file-${timestamp()}`;
      const safe = original.replace(/[<>:"/\\|?*]/g, '_');
      const prefix = step.fileNamePrefix || ctx.fileNamePrefix || 'download';
      const ext = path.extname(safe) || '';
      const base = ext ? path.basename(safe, ext) : safe;
      const name = `${prefix}_${base}_${timestamp()}${ext}`;
      const dest = path.join(ctx.outputDir, name);
      await download.saveAs(dest);
      log(`Tersimpan: ${dest}`);
      ctx.savedFiles.push(dest);
      break;
    }
    case 'pause': {
      await ctx.ask(step.message || 'Dijeda. Tekan Enter untuk lanjut...');
      break;
    }
    default:
      warn(`Step type tidak dikenal: ${step.type}`);
  }

  if (step.settleMs) await page.waitForTimeout(step.settleMs);
  else if (step.type !== 'waitDownload') await page.waitForTimeout(300);
}

/**
 * @param {import('playwright').Page} page
 * @param {object} downloadCfg
 * @param {object} ctx { outputDir, savedFiles, fileNamePrefix, log, warn, ask }
 */
export async function runDownloadSteps(page, downloadCfg, ctx) {
  const log = ctx.log || defaultLog;
  const warn = ctx.warn || defaultWarn;
  ctx.log = log;
  ctx.warn = warn;
  ctx.ask = ctx.ask || defaultAsk;
  if (!ctx.pendingDownloads) {
    ctx.pendingDownloads = [];
    page.on('download', (d) => {
      ctx.pendingDownloads.push(d);
      log(`Download terdeteksi: ${d.suggestedFilename()}`);
    });
  }

  if (!downloadCfg?.enabled) {
    log('Download dinonfigurasi nonaktif — selesai setelah login.');
    return ctx.savedFiles;
  }

  const steps = downloadCfg.steps || [];
  if (steps.length === 0) {
    warn('download.steps kosong. Isi langkah navigasi di config.json (lihat README).');
    return ctx.savedFiles;
  }

  log(`Menjalankan ${steps.length} step download...`);
  for (let i = 0; i < steps.length; i++) {
    log(`Step ${i + 1}/${steps.length} (${steps[i].type})`);
    await runStep(page, steps[i], ctx);
  }

  if (ctx.savedFiles.length === 0) {
    warn('Tidak ada file tersimpan. Pastikan ada step waitDownload di config.');
  } else {
    log(`Selesai. ${ctx.savedFiles.length} file di ${ctx.outputDir}`);
    for (const f of ctx.savedFiles) log(`  - ${f}`);
  }

  return ctx.savedFiles;
}

export function ensureOutputDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
