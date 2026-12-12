const tg = window.Telegram && window.Telegram.WebApp;
const $ = (id) => document.getElementById(id);

let state = null;
let editingId = null;
let busy = false;

function call(name, input) {
  return new Promise((resolve, reject) => {
    tg.Serverless.call(name, input || {}, (err, result) => (err ? reject(err) : resolve(result)));
  });
}

function alertMsg(text) {
  if (tg && tg.showAlert) tg.showAlert(text);
  else alert(text);
}

function pad(n) {
  return String(n).padStart(2, '0');
}

async function run(name, input) {
  if (busy) return;
  busy = true;
  document.body.classList.add('busy');
  try {
    state = await call(name, input);
    render();
    return true;
  } catch (err) {
    const msg = err && err.type === 'ENDPOINT_ERROR' ? err.message : 'Terjadi kesalahan. Coba lagi.';
    alertMsg(msg);
    return false;
  } finally {
    busy = false;
    document.body.classList.remove('busy');
  }
}

function render() {
  $('status').hidden = true;

  const tz = $('tz');
  if (!tz.options.length) {
    for (const z of state.timezones) {
      const opt = document.createElement('option');
      opt.value = z.offset;
      opt.textContent = z.label;
      tz.appendChild(opt);
    }
  }
  tz.value = String(state.tzOffset ?? state.defaultTz);

  const list = $('list');
  list.textContent = '';
  for (const r of state.reminders) list.appendChild(renderItem(r));

  $('empty').hidden = state.reminders.length > 0;
  const full = state.reminders.length >= state.maxReminders;
  $('add').hidden = full || !$('form').hidden;
  $('limit').hidden = !full;
  $('limit').textContent = `Paling banyak ${state.maxReminders} pengingat.`;
}

function renderItem(r) {
  const card = document.createElement('div');
  card.className = 'card item' + (r.enabled ? '' : ' off');

  const time = document.createElement('div');
  time.className = 'time';
  time.textContent = `${pad(r.hour)}:${pad(r.minute)}`;

  const body = document.createElement('div');
  body.className = 'body';
  const p = document.createElement('p');
  p.textContent = r.text;
  const actions = document.createElement('div');
  actions.className = 'actions';
  const edit = document.createElement('button');
  edit.className = 'link';
  edit.textContent = 'Ubah';
  edit.onclick = () => openForm(r);
  const del = document.createElement('button');
  del.className = 'link danger';
  del.textContent = 'Hapus';
  del.onclick = () => confirmDelete(r);
  actions.append(edit, del);
  body.append(p, actions);

  const sw = document.createElement('label');
  sw.className = 'switch';
  sw.title = r.enabled ? 'Aktif' : 'Nonaktif';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = r.enabled;
  cb.onchange = async () => {
    const ok = await run('saveDaily', { id: r.id, text: r.text, hour: r.hour, minute: r.minute, enabled: cb.checked });
    if (!ok) cb.checked = !cb.checked;
  };
  sw.append(cb, document.createElement('span'));

  card.append(time, body, sw);
  return card;
}

function openForm(r) {
  editingId = r ? r.id : null;
  $('form-title').textContent = r ? 'Ubah pengingat' : 'Pengingat baru';
  $('time').value = r ? `${pad(r.hour)}:${pad(r.minute)}` : '07:00';
  $('text').value = r ? r.text : '';
  $('form').hidden = false;
  $('add').hidden = true;
  $('text').focus();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeForm() {
  editingId = null;
  $('form').hidden = true;
  render();
}

async function save() {
  const [h, m] = ($('time').value || '').split(':').map(Number);
  const text = $('text').value.trim();
  if (!Number.isInteger(h) || !Number.isInteger(m)) return alertMsg('Pilih jamnya dulu.');
  if (!text) return alertMsg('Isi pengingat tidak boleh kosong.');
  const current = editingId != null ? state.reminders.find((r) => r.id === editingId) : null;
  const input = { text, hour: h, minute: m, enabled: current ? current.enabled : true };
  if (editingId != null) input.id = editingId;
  if (await run('saveDaily', input)) {
    if (tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
    closeForm();
  }
}

function confirmDelete(r) {
  const go = () => run('deleteDaily', { id: r.id });
  const msg = `Hapus pengingat ${pad(r.hour)}:${pad(r.minute)}?`;
  if (tg.showConfirm) tg.showConfirm(msg, (ok) => ok && go());
  else if (confirm(msg)) go();
}

// Zona waktu perangkat, dalam menit dari UTC; null bila tidak ada di daftar.
function deviceTz(timezones) {
  const offset = -new Date().getTimezoneOffset();
  return timezones.some((z) => z.offset === offset) ? offset : null;
}

async function init() {
  if (!tg || !tg.initData) {
    $('status').textContent = 'Buka halaman ini dari bot di Telegram.';
    $('add').hidden = true;
    return;
  }
  tg.ready();
  tg.expand();

  $('add').onclick = () => openForm(null);
  $('cancel').onclick = closeForm;
  $('save').onclick = save;
  $('tz').onchange = () => run('setTimezone', { tzOffset: Number($('tz').value) });

  if (!(await run('getDaily'))) {
    $('status').hidden = false;
    $('status').textContent = 'Gagal memuat. Tutup dan buka lagi.';
    return;
  }
  // Pertama kali dibuka: pakai zona waktu perangkat, atau WITA bila tidak dikenali.
  if (state.tzOffset == null) {
    await run('setTimezone', { tzOffset: deviceTz(state.timezones) ?? state.defaultTz });
  }
}

init();
