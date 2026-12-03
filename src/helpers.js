import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

export function log(msg) {
  console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);
}

export function warn(msg) {
  console.warn(`[${new Date().toLocaleTimeString()}] WARN: ${msg}`);
}

export async function ask(question) {
  const rl = readline.createInterface({ input, output });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

export async function waitForEnter(message = 'Tekan Enter untuk melanjutkan...') {
  await ask(message);
}

export function timestamp() {
  return new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
}

export async function withRetry(fn, { retries = 3, label = 'operation', sleepMs = 800 } = {}) {
  let lastErr;
  for (let i = 1; i <= retries; i++) {
    try {
      return await fn(i);
    } catch (err) {
      lastErr = err;
      warn(`${label} gagal (attempt ${i}/${retries}): ${err.message}`);
      if (i < retries) await new Promise((r) => setTimeout(r, sleepMs));
    }
  }
  throw lastErr;
}
