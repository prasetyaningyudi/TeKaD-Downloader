import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';

function resolvePlaceholders(text) {
  if (typeof text !== 'string') return text;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return text
    .replaceAll('{today}', today)
    .replaceAll('{year}', String(now.getFullYear()))
    .replaceAll('{month}', pad(now.getMonth() + 1))
    .replaceAll('{day}', pad(now.getDate()));
}

function validateEmailConfig(emailCfg) {
  const problems = [];
  if (!emailCfg.to || emailCfg.to.length === 0) problems.push('to (penerima) kosong');
  if (!emailCfg.smtp?.host) problems.push('smtp.host kosong');
  if (!emailCfg.smtp?.user) problems.push('smtp.user kosong');
  if (!emailCfg.smtp?.pass) problems.push('smtp.pass (App Password) kosong');
  return problems;
}

/**
 * Kirim email berisi lampiran file Excel.
 * @param {object} emailCfg config.email dari config.json
 * @param {string[]} files path file yang dilampirkan
 * @param {{log?:Function, warn?:Function}} opts
 */
export async function sendEmail(emailCfg, files, opts = {}) {
  const log = opts.log || console.log;
  const warn = opts.warn || console.warn;

  if (!emailCfg?.enabled) return false;

  const problems = validateEmailConfig(emailCfg);
  if (problems.length > 0) {
    warn(`Email dikirimkan TIDAK — config belum lengkap: ${problems.join('; ')}`);
    return false;
  }

  const existing = (files || []).filter((f) => fs.existsSync(f));
  if (existing.length === 0) {
    warn('Email tidak dikirim — tidak ada file untuk dilampirkan.');
    return false;
  }

  const subject = resolvePlaceholders(emailCfg.subject || 'Rekap TKD {today}');
  const body = resolvePlaceholders(
    emailCfg.body ||
      'Berikut lampiran hasil download OMSPAN-TKD.\n\nDikirim otomatis oleh TKD Excel Downloader.'
  );

  const { host, port, secure, user, pass } = emailCfg.smtp;
  const transporter = nodemailer.createTransport({
    host,
    port: Number(port) || 465,
    secure: secure !== false,
    auth: { user, pass },
  });

  const attachments = existing.map((f) => ({ filename: path.basename(f), path: f }));

  log(`Mengirim email ke ${emailCfg.to.join(', ')} (${attachments.length} lampiran)...`);

  await transporter.sendMail({
    from: emailCfg.from || user,
    to: emailCfg.to,
    cc: emailCfg.cc,
    bcc: emailCfg.bcc,
    subject,
    text: body,
    attachments,
  });

  log(`Email terkirim: "${subject}" → ${emailCfg.to.join(', ')}`);
  return true;
}
