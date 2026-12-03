const logEl = document.getElementById('log');
const filesEl = document.getElementById('files');
const statusEl = document.getElementById('statusBadge');
const btnStart = document.getElementById('btnStart');
const captchaBox = document.getElementById('captchaBox');
const captchaImg = document.getElementById('captchaImg');
const manualCaptcha = document.getElementById('manualCaptcha');
const btnCaptchaSubmit = document.getElementById('btnCaptchaSubmit');

function appendLog(message, level = 'info') {
  const line = document.createElement('div');
  if (level === 'warn') line.className = 'warn';
  if (level === 'ok') line.className = 'ok';
  line.textContent = message;
  logEl.appendChild(line);
  logEl.scrollTop = logEl.scrollHeight;
}

function setStatus(status) {
  statusEl.textContent = status;
  statusEl.className = `status ${status}`;
  btnStart.disabled = status === 'running';
}

function renderFiles(files) {
  if (!files || files.length === 0) {
    filesEl.innerHTML = '<li class="empty">Belum ada file.</li>';
    return;
  }
  filesEl.innerHTML = '';
  for (const f of files) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = f.split(/[\\/]/).pop();
    const full = document.createElement('span');
    full.textContent = f;
    full.style.color = '#98a6ad';
    full.style.fontSize = '.72rem';
    li.append(name, full);
    filesEl.appendChild(li);
  }
}

// SSE
const es = new EventSource('/api/events');
es.addEventListener('hello', (e) => {
  const d = JSON.parse(e.data);
  setStatus(d.status || 'idle');
  renderFiles(d.files);
});
es.addEventListener('log', (e) => {
  const d = JSON.parse(e.data);
  appendLog(d.message, d.level);
});
es.addEventListener('status', (e) => {
  const d = JSON.parse(e.data);
  setStatus(d.status);
  if (d.files) renderFiles(d.files);
  if (d.error) appendLog(`ERROR: ${d.error}`, 'warn');
  if (d.status === 'done') appendLog('Selesai.', 'ok');
});
es.addEventListener('captcha-required', (e) => {
  const d = JSON.parse(e.data);
  captchaImg.src = `/api/captcha-image?path=${encodeURIComponent(d.path)}&t=${Date.now()}`;
  captchaBox.classList.add('show');
  manualCaptcha.focus();
  appendLog('Butuh captcha manual — isi kolom di panel Login.', 'warn');
});

// Serve captcha image dari server (file sementara)
// (endpoint ditambahkan di server.js)

// Load info akun dari config.json (tanpa password)
fetch('/api/account')
  .then((r) => r.json())
  .then((d) => {
    if (d.username) document.getElementById('accUser').textContent = d.username;
    if (!d.passwordSet) document.getElementById('accPass').textContent = '(belum diisi)';
  })
  .catch(() => {});

btnStart.addEventListener('click', async () => {
  captchaBox.classList.remove('show');
  logEl.innerHTML = '';
  setStatus('running');
  appendLog('Memulai proses...');
  try {
    const res = await fetch('/api/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok) {
      appendLog(data.error || 'Gagal memulai.', 'warn');
      setStatus('error');
    }
  } catch (err) {
    appendLog(`Error: ${err.message}`, 'warn');
    setStatus('error');
  }
});

btnCaptchaSubmit.addEventListener('click', async () => {
  const code = manualCaptcha.value.trim();
  if (!code) return;
  try {
    await fetch('/api/captcha-answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    appendLog(`Captcha manual terkirim: ${code}`);
    captchaBox.classList.remove('show');
    manualCaptcha.value = '';
  } catch (err) {
    appendLog(`Gagal kirim captcha: ${err.message}`, 'warn');
  }
});

manualCaptcha.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') btnCaptchaSubmit.click();
});

// --- Jadwal ---
const schEnabled = document.getElementById('schEnabled');
const schFreq = document.getElementById('schFreq');
const schTime = document.getElementById('schTime');
const schDom = document.getElementById('schDom');
const schFallback = document.getElementById('schFallback');
const schNext = document.getElementById('schNext');
const schDesc = document.getElementById('schDesc');
const btnSaveSchedule = document.getElementById('btnSaveSchedule');
const dayBoxes = Array.from(document.querySelectorAll('#schDays input[type="checkbox"]'));

function toggleScheduleFields() {
  const f = schFreq.value;
  document.getElementById('rowDays').style.display = f === 'weekly' ? '' : 'none';
  document.getElementById('rowDom').style.display = f === 'monthly' ? '' : 'none';
  document.getElementById('rowFallback').style.display = f === 'monthly' ? '' : 'none';
}
schFreq.addEventListener('change', toggleScheduleFields);

function renderSchedule(d) {
  const s = d.schedule || {};
  schEnabled.checked = !!s.enabled;
  schFreq.value = s.frequency || 'daily';
  schTime.value = s.time || '07:00';
  schDom.value = s.dayOfMonth || 31;
  schFallback.checked = s.monthEndFallback !== false;
  for (const box of dayBoxes) {
    box.checked = (s.days || []).map(Number).includes(Number(box.value));
  }
  toggleScheduleFields();
  schNext.textContent = d.nextRun ? new Date(d.nextRun).toLocaleString() : '—';
  schDesc.textContent = d.description ? `Jadwal: ${d.description}` : 'Jadwal nonaktif.';
}

async function loadSchedule() {
  try {
    const res = await fetch('/api/schedule');
    renderSchedule(await res.json());
  } catch {
    /* diamkan */
  }
}
loadSchedule();

btnSaveSchedule.addEventListener('click', async () => {
  const body = {
    enabled: schEnabled.checked,
    frequency: schFreq.value,
    time: schTime.value,
    days: dayBoxes.filter((b) => b.checked).map((b) => Number(b.value)),
    dayOfMonth: Number(schDom.value),
    monthEndFallback: schFallback.checked,
  };
  try {
    const res = await fetch('/api/schedule', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      appendLog(data.error || 'Gagal simpan jadwal.', 'warn');
      return;
    }
    renderSchedule(data);
    appendLog(`Jadwal disimpan: ${data.description || 'nonaktif'}`, 'ok');
  } catch (err) {
    appendLog(`Gagal simpan jadwal: ${err.message}`, 'warn');
  }
});
