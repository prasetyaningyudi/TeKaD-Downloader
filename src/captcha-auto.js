import crypto from 'node:crypto';

const CAPTCHA_PASSPHRASE = 'uDjnt82m7#YO@7';
const CAPTCHA_URL_PART = 'data/auth/captcha';

function evpBytesToKey(password, salt, keyLen, ivLen) {
  let dt = Buffer.alloc(0);
  let d = Buffer.alloc(0);
  while (dt.length < keyLen + ivLen) {
    d = crypto.createHash('md5').update(Buffer.concat([d, password, salt])).digest();
    dt = Buffer.concat([dt, d]);
  }
  return { key: dt.subarray(0, keyLen), iv: dt.subarray(keyLen, keyLen + ivLen) };
}

/**
 * Decrypt CryptoJS AES passphrase ciphertext (OpenSSL "Salted__" format).
 * Compatible dengan: R.AES.decrypt(cipherText, passphrase).toString(R.enc.Utf8)
 */
export function decryptCryptoJs(cipherText, passphrase) {
  const raw = Buffer.from(cipherText, 'base64');
  const magic = raw.subarray(0, 8).toString('utf8');
  if (magic !== 'Salted__') {
    throw new Error('Bukan format OpenSSL Salted__');
  }
  const salt = raw.subarray(8, 16);
  const ct = raw.subarray(16);
  const { key, iv } = evpBytesToKey(Buffer.from(passphrase, 'utf8'), salt, 32, 16);
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  const dec = Buffer.concat([decipher.update(ct), decipher.final()]);
  return dec.toString('utf8');
}

export function decryptCaptcha(encrypted) {
  return decryptCryptoJs(encrypted, CAPTCHA_PASSPHRASE);
}

/**
 * Pasang listener di page: intercept response captcha → resolve kode.
 * return { waitForCode, clear }
 */
export function attachCaptchaInterceptor(page) {
  let pending = null;
  let lastCode = null;

  page.on('response', async (response) => {
    try {
      const url = response.url();
      if (!url.includes(CAPTCHA_URL_PART)) return;
      if (response.request().method() !== 'POST') return;

      const body = await response.json();
      const encrypted = body?.data?.captcha ?? body?.captcha;
      if (!encrypted) return;

      const code = decryptCaptcha(encrypted);

      if (pending) {
        const p = pending;
        pending = null;
        p.resolve(code);
      } else {
        lastCode = code;
      }
    } catch (err) {
      if (pending) {
        const p = pending;
        pending = null;
        p.reject(err);
      }
    }
  });

  return {
    waitForCode(timeoutMs = 15000) {
      if (lastCode) {
        const c = lastCode;
        lastCode = null;
        return Promise.resolve(c);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (pending && pending.resolve === wrappedResolve) {
            pending = null;
            reject(new Error('Timeout menunggu response captcha'));
          }
        }, timeoutMs);
        const wrappedResolve = (v) => {
          clearTimeout(timer);
          resolve(v);
        };
        const wrappedReject = (e) => {
          clearTimeout(timer);
          reject(e);
        };
        pending = { resolve: wrappedResolve, reject: wrappedReject };
      });
    },
    clear() {
      lastCode = null;
    },
  };
}
