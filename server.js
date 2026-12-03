import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { runFlow, loadConfig } from './src/main.js';
import { startScheduler, restartScheduler, getNextRun, describe } from './src/scheduler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3500;
const CONFIG_PATH = path.resolve('config.json');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

/** @type {{clients: Set<import('http').ServerResponse>, running: boolean, files: string[], status: string}} */
const state = {
  clients: new Set(),
  running: false,
  files: [],
  status: 'idle',
};

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of state.clients) {
    res.write(payload);
  }
}

function log(msg) {
  const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
  console.log(line);
  broadcast('log', { message: line, level: 'info' });
}

function warn(msg) {
  const line = `[${new Date().toLocaleTimeString()}] WARN: ${msg}`;
  console.warn(line);
  broadcast('log', { message: line, level: 'warn' });
}

function currentSchedule() {
  try {
    return loadConfig().schedule || null;
  } catch {
    return null;
  }
}

/** Simpan schedule ke config.json (pertahankan field lain). */
function saveSchedule(schedule) {
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  cfg.schedule = schedule;
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
}

function scheduleResponse() {
  const schedule = currentSchedule();
  return {
    schedule: schedule || { enabled: false, frequency: 'daily', time: '07:00' },
    nextRun: getNextRun(schedule),
    description: schedule?.enabled ? describe(schedule) : null,
  };
}

/**
 * Jalankan flow lengkap (login → filter → download → email).
 * Dipakai tombol Jalankan & scheduler.
 */
async function executeFlow() {
  if (state.running) {
    throw new Error('Proses masih berjalan.');
  }

  let config;
  try {
    config = loadConfig();
  } catch (err) {
    throw new Error(err.message);
  }
  if (!config.username || !config.password) {
    throw new Error('Username & password belum diisi di config.json.');
  }

  state.running = true;
  state.status = 'running';
  state.files = [];
  broadcast('status', { status: 'running' });

  let pendingManual = null;
  const askCaptcha = (captchaPath) => {
    warn(`Auto-captcha gagal — menunggu input manual: ${captchaPath}`);
    broadcast('captcha-required', { path: captchaPath });
    return new Promise((resolve) => {
      pendingManual = resolve;
      setTimeout(() => {
        if (pendingManual === resolve) {
          pendingManual = null;
          resolve('');
        }
      }, 120000);
    });
  };

  app._captchaAnswer = (code) => {
    if (pendingManual) {
      const r = pendingManual;
      pendingManual = null;
      r(code);
      return true;
    }
    return false;
  };

  try {
    const files = await runFlow(config, { log, warn, askCaptcha });
    state.files = files || [];
    state.status = 'done';
    broadcast('status', { status: 'done', files: state.files });
    log('Semua proses selesai.');
    return state.files;
  } catch (err) {
    state.status = 'error';
    broadcast('status', { status: 'error', error: err.message });
    warn(`Gagal: ${err.message}`);
    throw err;
  } finally {
    state.running = false;
    pendingManual = null;
  }
}

// SSE log stream
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: hello\ndata: ${JSON.stringify({ status: state.status, files: state.files })}\n\n`);
  state.clients.add(res);
  req.on('close', () => state.clients.delete(res));
});

app.get('/api/status', (req, res) => {
  res.json({ status: state.status, running: state.running, files: state.files });
});

app.get('/api/account', (req, res) => {
  try {
    const config = loadConfig();
    res.json({ username: config.username || '', passwordSet: !!config.password });
  } catch {
    res.json({ username: '', passwordSet: false });
  }
});

// --- Schedule ---
app.get('/api/schedule', (req, res) => {
  res.json(scheduleResponse());
});

app.put('/api/schedule', (req, res) => {
  const body = req.body || {};
  const prev = currentSchedule() || {};
  const schedule = {
    enabled: body.enabled === true,
    frequency: ['daily', 'weekly', 'monthly'].includes(body.frequency) ? body.frequency : 'daily',
    time: /^\d{1,2}:\d{2}$/.test(body.time || '') ? body.time : (prev.time || '07:00'),
    days: Array.isArray(body.days)
      ? body.days.map(Number).filter((n) => n >= 0 && n <= 6)
      : (prev.days || [3]),
    dayOfMonth: Math.min(31, Math.max(1, Number(body.dayOfMonth) || prev.dayOfMonth || 31)),
    monthEndFallback: body.monthEndFallback !== false,
  };

  try {
    saveSchedule(schedule);
  } catch (err) {
    return res.status(500).json({ error: `Gagal simpan config: ${err.message}` });
  }

  restartScheduler(schedule, () => executeFlowSilent('Jadwal'), { log, warn });
  log(`Jadwal diperbarui: ${schedule.enabled ? describe(schedule) : 'nonaktif'}`);
  res.json(scheduleResponse());
});

/** Untuk scheduler: jangan lempar error ke cron, cukup log. */
async function executeFlowSilent(source) {
  if (state.running) {
    warn(`${source}: dilewati — proses masih berjalan.`);
    return;
  }
  log(`${source}: memulai otomatis...`);
  try {
    await executeFlow();
  } catch {
    /* sudah di-log oleh executeFlow */
  }
}

app.post('/api/start', async (req, res) => {
  if (state.running) {
    return res.status(409).json({ error: 'Proses masih berjalan.' });
  }
  res.json({ ok: true });
  try {
    await executeFlow();
  } catch {
    /* sudah di-log */
  }
});

app.post('/api/captcha-answer', (req, res) => {
  const { code } = req.body || {};
  const ok = app._captchaAnswer?.(code || '');
  res.json({ ok: !!ok });
});

app.get('/api/captcha-image', (req, res) => {
  const p = req.query.path;
  if (!p || typeof p !== 'string') return res.status(400).end();
  const abs = path.resolve(p);
  if (!abs.startsWith(path.resolve(__dirname))) return res.status(403).end();
  if (!fs.existsSync(abs)) return res.status(404).end();
  res.sendFile(abs);
});

app.listen(PORT, () => {
  console.log(`TKD Downloader UI → http://localhost:${PORT}`);
  startScheduler(currentSchedule(), () => executeFlowSilent('Jadwal'), { log, warn });
});
