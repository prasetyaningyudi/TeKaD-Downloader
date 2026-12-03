import { decryptCaptcha } from './captcha-auto.js';

// Test format OpenSSL Salted__ roundtrip
import crypto from 'node:crypto';

function evpBytesToKey(password, salt, keyLen, ivLen) {
  let dt = Buffer.alloc(0);
  let d = Buffer.alloc(0);
  while (dt.length < keyLen + ivLen) {
    d = crypto.createHash('md5').update(Buffer.concat([d, password, salt])).digest();
    dt = Buffer.concat([dt, d]);
  }
  return { key: dt.subarray(0, keyLen), iv: dt.subarray(keyLen, keyLen + ivLen) };
}

function encryptCryptoJs(plaintext, passphrase) {
  const salt = crypto.randomBytes(8);
  const { key, iv } = evpBytesToKey(Buffer.from(passphrase, 'utf8'), salt, 32, 16);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const ct = Buffer.concat([cipher.update(Buffer.from(plaintext, 'utf8')), cipher.final()]);
  const raw = Buffer.concat([Buffer.from('Salted__'), salt, ct]);
  return raw.toString('base64');
}

const PASS = 'uDjnt82m7#YO@7';
const samples = ['bqd0', 'AB12', 'xyz9', 'QWER'];

let ok = true;
for (const s of samples) {
  const enc = encryptCryptoJs(s, PASS);
  try {
    const dec = decryptCaptcha(enc);
    const pass = dec === s;
    console.log(`${pass ? 'OK' : 'FAIL'} roundtrip "${s}" -> "${dec}"`);
    if (!pass) ok = false;
  } catch (e) {
    console.log(`FAIL roundtrip "${s}": ${e.message}`);
    ok = false;
  }
}

// Test terhadap API asli (tanpa login)
try {
  const res = await fetch('https://spanint.kemenkeu.go.id/wstkd/data/auth/captcha', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const body = await res.json();
  console.log('API status:', res.status, 'error:', body?.error);
  const enc = body?.data?.captcha ?? body?.captcha;
  if (enc) {
    console.log('Encrypted len:', enc.length, 'prefix:', enc.slice(0, 20));
    const dec = decryptCaptcha(enc);
    console.log('OK decrypt API captcha:', JSON.stringify(dec));
    if (!dec || dec.length < 3) ok = false;
  } else {
    console.log('FAIL: no captcha field. Body keys:', Object.keys(body || {}));
    console.log('Body:', JSON.stringify(body).slice(0, 300));
    ok = false;
  }
} catch (e) {
  console.log('API test error:', e.message);
  ok = false;
}

process.exit(ok ? 0 : 1);
