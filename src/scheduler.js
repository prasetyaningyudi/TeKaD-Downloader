import cron from 'node-cron';

let currentTask = null;

function parseTime(time) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time || ''));
  if (!m) return { h: 7, min: 0 };
  const h = Math.min(23, Number(m[1]));
  const min = Math.min(59, Number(m[2]));
  return { h, min };
}

function daysInMonth(y, m) {
  return new Date(y, m + 1, 0).getDate();
}

/**
 * Apakah jadwal harus jalan pada tanggal `date`?
 * monthly + tanggal tak ada → jalan di akhir bulan (monthEndFallback).
 */
export function shouldRun(schedule, date) {
  const frequency = schedule.frequency || 'daily';
  if (frequency === 'daily') return true;

  if (frequency === 'weekly') {
    const days = Array.isArray(schedule.days) && schedule.days.length
      ? schedule.days
      : [3];
    return days.includes(date.getDay());
  }

  if (frequency === 'monthly') {
    const dom = Number(schedule.dayOfMonth) || 1;
    const last = daysInMonth(date.getFullYear(), date.getMonth());
    if (dom <= last) return date.getDate() === dom;
    return schedule.monthEndFallback !== false && date.getDate() === last;
  }

  return false;
}

/** Hitung waktu run berikutnya (max cari 370 hari ke depan). */
export function getNextRun(schedule) {
  if (!schedule?.enabled) return null;
  const { h, min } = parseTime(schedule.time);
  const now = new Date();
  for (let i = 0; i < 370; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, min, 0, 0);
    if (d.getTime() <= now.getTime()) continue;
    if (shouldRun(schedule, d)) return d;
  }
  return null;
}

/**
 * (Re)mulai scheduler.
 * @param {object} schedule config.schedule
 * @param {() => Promise<void>} runner dijalankan saat waktunya (yang harus cek state.running sendiri)
 * @param {{log?:Function, warn?:Function}} opts
 */
export function startScheduler(schedule, runner, opts = {}) {
  const log = opts.log || console.log;
  const warn = opts.warn || console.warn;
  stopScheduler();

  if (!schedule?.enabled) {
    log('Jadwal: nonaktif.');
    return null;
  }

  const { h, min } = parseTime(schedule.time);
  // Tick tiap menit pada jam yang sama; filter harian oleh shouldRun
  currentTask = cron.schedule(`${min} ${h} * * *`, async () => {
    if (!shouldRun(schedule, new Date())) return;
    const next = getNextRun(schedule);
    log(`Jadwal: waktunya! (${schedule.frequency}${schedule.frequency === 'daily' ? `, ${schedule.time}` : ''})`);
    try {
      await runner();
    } catch (err) {
      warn(`Jadwal gagal: ${err.message} (scheduler tetap jalan)`);
    }
    const nn = getNextRun(schedule);
    log(`Jadwal berikutnya: ${nn ? nn.toLocaleString() : '-'}`);
  });

  const next = getNextRun(schedule);
  log(`Jadwal AKTIF (${describe(schedule)}) → berikutnya: ${next ? next.toLocaleString() : '-'}`);
  return currentTask;
}

export function stopScheduler() {
  if (currentTask) {
    currentTask.stop();
    currentTask = null;
  }
}

export function restartScheduler(schedule, runner, opts = {}) {
  return startScheduler(schedule, runner, opts);
}

/** Deskripsi manusiawi jadwal. */
export function describe(schedule) {
  const { h, min } = parseTime(schedule.time);
  const jam = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  const hari = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  switch (schedule.frequency) {
    case 'weekly': {
      const d = (schedule.days || []).map((n) => hari[n] ?? n).join(',');
      return `tiap ${d || '-'} jam ${jam}`;
    }
    case 'monthly': {
      const dom = Number(schedule.dayOfMonth) || 1;
      const fb = schedule.monthEndFallback !== false ? ', akhir bulan jika tak ada' : '';
      return `tanggal ${dom} tiap bulan jam ${jam}${fb}`;
    }
    default:
      return `tiap hari jam ${jam}`;
  }
}
