# TKD Excel Downloader

Login ke OMSPAN-TKD (spanint.kemenkeu.go.id) lalu download data Excel — ada **Web UI** + **captcha otomatis**.

## Cara Pakai

1. Install dependencies (sekali saja):
   ```
   npm run setup
   ```

2. Isi credentials di `config.json` (opsional — juga bisa dari UI):
   ```json
   {
     "username": "user_anda",
     "password": "pass_anda"
   }
   ```

3. Jalankan server UI:
   ```
   npm start
   ```

4. Buka **http://localhost:3500** (port bisa diubah via env `PORT`)
   - Klik **Jalankan** → captcha **diisi otomatis** → login → filter → download → email otomatis
   - Log tampil live; file ada di `output/`
   - Panel **Jadwal** di kiri untuk atur jalan otomatis (lihat di bawah)
   - Server berhenti dengan `Ctrl+C`

### Mode CLI (tanpa UI)
```
npm run cli
```
Captcha otomatis; kalau gagal, gambar captcha dibuka lalu ketik di terminal.

## Deploy di Docker

```bash
docker compose up -d --build
```

- Buka **http://localhost:3500** (UI hanya untuk monitoring — jadwal jalan tanpa membuka browser)
- `config.json` di-**mount dari host** (tidak ikut ke image, aman dari rahasia bocor ke registry) — edit langsung di host, tanpa rebuild
- `output/` host juga di-mount, file download tetap terlihat di folder lokal
- Container `restart: unless-stopped` → otomatis nyala lagi kalau komputer reboot
- `TZ=Asia/Jakarta` agar jadwal sesuai WIB; `HEADLESS=true` wajib (container tanpa display)
- Stop: `docker compose down`

> Syarat: Docker Desktop / Docker Engine terpasang. Image base `mcr.microsoft.com/playwright:v1.65.2-noble` (~2 GB pertama kali).

## Penjadwalan

Jalankan otomatis tanpa klik tombol — atur dari **panel Jadwal** di UI, atau edit langsung `config.json`:

```json
"schedule": {
  "enabled": true,
  "frequency": "daily",      // daily | weekly | monthly
  "time": "07:00",
  "days": [3],               // weekly: 0=Minggu..6=Sabtu (boleh lebih dari satu)
  "dayOfMonth": 31,          // monthly: 1..31
  "monthEndFallback": true   // tanggal tak ada di bulan → jalan di akhir bulan
}
```

| Frekuensi | Contoh |
|-----------|--------|
| `daily` | Tiap hari jam 07:00 |
| `weekly` | Tiap Rabu (dan/atau hari lain) jam 07:00 |
| `monthly` | Tanggal 31 tiap bulan — jika bulan punya ≤30 hari, jalan di tanggal 30 (akhir bulan, jika `monthEndFallback`) |

- Perubahan dari UI langsung tersimpan ke `config.json` dan diterapkan **tanpa restart** server.
- Log penjadwalan muncul di panel Proses yang sama: `Jadwal: memulai otomatis...` → flow lengkap (login → download → email).
- Syarat: server (`npm start`) harus nyala saat jadwal tiba; jika mati, run dilewati ke jadwal berikutnya.
- Jika proses manual masih berjalan saat jadwal tiba → run jadwal dilewati.

## Email otomatis

Setelah download sukses, file dikirim via Gmail SMTP (`config.json` → `email`):

```json
"email": {
  "enabled": true,
  "from": "...", "to": ["alamat1@gmail.com", "alamat2@gmail.com"],
  "smtp": { "host": "smtp.gmail.com", "port": 465, "secure": true,
             "user": "...", "pass": "APP_PASSWORD_16_DIGIT" }
}
```

Gunakan **App Password** Google (2FA aktif), bukan password biasa. Gagal kirim hanya warning — download tetap dianggap selesai.

## Captcha otomatis

Captcha server dikirim terenkripsi (AES OpenSSL Salted__). Aplikasi:
1. Intercept response `POST data/auth/captcha`
2. Decrypt dengan passphrase yang sama dengan client (`src/captcha-auto.js`)
3. Isi otomatis → submit

Fallback: kalau decrypt gagal, tampilkan gambar + input manual di UI.

## Konfigurasi Menu Download

Isi `download.steps` di `config.json`:

```json
"download": {
  "enabled": true,
  "fileNamePrefix": "rekap",
  "steps": [
    { "type": "click", "selector": "text=Laporan" },
    { "type": "click", "selector": "text=Rekap" },
    { "type": "click", "selector": "text=Excel" },
    { "type": "waitDownload", "timeoutMs": 60000 }
  ]
}
```

| type | parameter | fungsi |
|------|-----------|--------|
| `click` | `selector` | Klik elemen |
| `fill` | `selector`, `value` | Isi input |
| `select` | `selector`, `value` | Pilih dropdown |
| `goto` | `url` | Buka URL |
| `wait` | `selector`, `timeoutMs` | Tunggu elemen muncul |
| `waitDownload` | `timeoutMs` | Tunggu & simpan file Excel |
| `pause` | `message` | Berhenti, tunggu Enter |

## Config lain

| key | default | keterangan |
|-----|---------|------------|
| `headless` | `false` | `false` = jendela Chrome terlihat (headed) |
| `captchaMaxRetries` | `3` | Percobaan captcha sebelum gagal |
| `outputDir` | `output` | Folder hasil download |

## Catatan

- Password di `config.json` jangan di-commit (atau pakai `config.local.json` yang di-gitignore).
- Test decrypt: `node src/test-captcha.js`
- Test selector: `node src/smoke-test.js`
