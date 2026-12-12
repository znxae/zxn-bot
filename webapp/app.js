const tg = window.Telegram && window.Telegram.WebApp;
const $ = (id) => document.getElementById(id);
const ZONES = window.ZONES || {};

const regionNames = safe(() => new Intl.DisplayNames(['id'], { type: 'region' }));

// Nama untuk zona waktu Indonesia.
const ID_ZONE_LABELS = {
  'Asia/Jakarta': ['WIB', 'Jawa, Sumatra'],
  'Asia/Pontianak': ['WIB', 'Kalimantan Barat dan Tengah'],
  'Asia/Makassar': ['WITA', 'Bali, Nusa Tenggara, Sulawesi, Kalimantan Selatan, Timur, Utara'],
  'Asia/Jayapura': ['WIT', 'Maluku, Papua'],
};

let state = null;
let user = null;
let view = 'home';
let editing = null; // pengingat yang sedang diubah, atau null untuk yang baru
let settingsCountry = null; // negara yang sedang dipilih di halaman pengaturan
let busy = false;

function safe(fn) {
  try { return fn(); } catch { return null; }
}

/* ---------- Bantuan umum ---------- */

function call(name, input) {
  return new Promise((resolve, reject) => {
    tg.Serverless.call(name, input || {}, (err, result) => (err ? reject(err) : resolve(result)));
  });
}

async function run(name, input) {
  if (busy) return false;
  busy = true;
  document.body.classList.add('busy');
  try {
    state = await call(name, input);
    renderAll();
    return true;
  } catch (err) {
    const msg = err && err.type === 'ENDPOINT_ERROR' ? err.message : 'Terjadi kesalahan. Coba lagi.';
    showAlert(msg);
    return false;
  } finally {
    busy = false;
    document.body.classList.remove('busy');
  }
}

function showAlert(text) {
  if (tg && tg.showAlert) tg.showAlert(text);
  else alert(text);
}

let toastTimer;
function toast(text) {
  const box = $('toast');
  box.textContent = text;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 1800);
}

function haptic(kind) {
  safe(() => tg.HapticFeedback.notificationOccurred(kind));
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

/* ---------- Zona waktu ---------- */

function flag(cc) {
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

function countryName(cc) {
  return (regionNames && safe(() => regionNames.of(cc))) || cc;
}

function countryOfZone(zone) {
  return Object.keys(ZONES).find((cc) => ZONES[cc].includes(zone)) || null;
}

function currentZone() {
  return (state && (state.tzName || state.defaultTzName)) || 'Asia/Makassar';
}

// Selisih zona dari UTC dalam menit, saat ini.
function zoneOffset(zone) {
  return safe(() => {
    const now = Math.floor(Date.now() / 1000) * 1000;
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(now));
    const get = (t) => Number(parts.find((p) => p.type === t).value);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
    return Math.round((asUtc - now) / 60000);
  });
}

function gmtLabel(offset) {
  if (offset == null) return '';
  const sign = offset < 0 ? '−' : '+';
  const abs = Math.abs(offset);
  return `GMT${sign}${Math.floor(abs / 60)}${abs % 60 ? ':' + pad(abs % 60) : ''}`;
}

function zoneTime(zone) {
  return safe(() => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t).value;
    return `${pad(Number(get('hour')) % 24)}:${get('minute')}`;
  }) || '';
}

function zoneShortName(zone) {
  if (ID_ZONE_LABELS[zone]) return ID_ZONE_LABELS[zone][0];
  return gmtLabel(zoneOffset(zone));
}

function zoneCity(zone) {
  if (ID_ZONE_LABELS[zone]) return ID_ZONE_LABELS[zone][1];
  return zone.split('/').pop().replace(/_/g, ' ');
}

// "Indonesia · WITA", "Amerika Serikat · New York", "Singapura · GMT+8".
function zoneSummary(zone) {
  const cc = countryOfZone(zone);
  if (!cc) return zone;
  const multi = ZONES[cc].length > 1 && !ID_ZONE_LABELS[zone];
  return `${countryName(cc)} · ${multi ? zoneCity(zone) : zoneShortName(zone)}`;
}

function deviceZone() {
  const zone = safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  return zone && countryOfZone(zone) ? zone : null;
}

/* ---------- Navigasi ---------- */

function go(name) {
  view = name;
  for (const v of ['home', 'reminders', 'settings', 'help']) $(`view-${v}`).hidden = v !== name;
  if (name === 'settings') {
    settingsCountry = null;
    $('search').value = '';
  }
  renderAll();
  window.scrollTo(0, 0);
  if (tg && tg.BackButton) {
    if (name === 'home') tg.BackButton.hide();
    else tg.BackButton.show();
  }
}

function back() {
  if (!$('sheet').hidden) return closeSheet();
  if (view === 'settings' && settingsCountry) {
    settingsCountry = null;
    renderSettings();
    return;
  }
  go('home');
}

/* ---------- Tampilan ---------- */

function renderAll() {
  if (!state) return;
  renderHome();
  if (view === 'reminders') renderReminders();
  if (view === 'settings') renderSettings();
}

function nextReminder() {
  const now = zoneTime(currentZone()).split(':').map(Number);
  const nowMin = now.length === 2 ? now[0] * 60 + now[1] : 0;
  const active = state.reminders.filter((r) => r.enabled);
  if (!active.length) return null;
  const wait = (r) => (r.hour * 60 + r.minute - nowMin - 1 + 1440) % 1440;
  return active.slice().sort((a, b) => wait(a) - wait(b))[0];
}

function renderHome() {
  const first = (user && user.first_name) || '';
  $('avatar').textContent = first ? first[0].toUpperCase() : '🙂';
  $('hello').textContent = first ? `Halo, ${first}!` : 'Halo!';
  const zone = currentZone();
  $('clock').textContent = `${zoneTime(zone)} · ${zoneSummary(zone)}`;

  const next = nextReminder();
  $('next-text').textContent = next
    ? `${pad(next.hour)}:${pad(next.minute)} · ${renderMessage(next.text, next.hour, next.minute)}`
    : 'Belum ada pengingat aktif';

  const active = state.reminders.filter((r) => r.enabled).length;
  $('tile-reminders').textContent = state.reminders.length ? `${active} aktif` : 'Belum ada';
  $('tile-settings').textContent = zoneSummary(zone);
}

function renderReminders() {
  $('reminders-sub').textContent = `Waktu ${zoneSummary(currentZone())}`;

  const list = $('list');
  list.textContent = '';
  for (const r of state.reminders) list.appendChild(reminderItem(r));

  const n = state.reminders.length;
  $('empty').hidden = n > 0;
  const full = n >= state.maxReminders;
  $('add').disabled = full;
  $('limit').hidden = !full;
  $('limit').textContent = `Paling banyak ${state.maxReminders} pengingat.`;
}

function reminderItem(r) {
  const item = el('div', 'reminder' + (r.enabled ? '' : ' off'));
  item.setAttribute('role', 'button');
  item.onclick = (e) => {
    if (e.target.closest('.switch')) return;
    openSheet(r);
  };

  const time = el('div', 'time', `${pad(r.hour)}:${pad(r.minute)}`);
  const body = el('div', 'body');
  body.append(el('p', 'text', renderMessage(r.text, r.hour, r.minute)), el('p', 'meta', r.enabled ? 'Setiap hari' : 'Nonaktif'));

  const sw = el('label', 'switch');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = r.enabled;
  cb.setAttribute('aria-label', 'Aktif');
  cb.onchange = async () => {
    const ok = await run('saveDaily', { id: r.id, text: r.text, hour: r.hour, minute: r.minute, enabled: cb.checked });
    if (!ok) cb.checked = !cb.checked;
    else safe(() => tg.HapticFeedback.selectionChanged());
  };
  sw.append(cb, el('span'));

  item.append(time, body, sw);
  return item;
}

function renderSettings() {
  const zone = currentZone();
  const selectedCc = countryOfZone(zone);

  if (settingsCountry) {
    $('country-pane').hidden = true;
    $('zone-pane').hidden = false;
    $('settings-title').textContent = `${flag(settingsCountry)} ${countryName(settingsCountry)}`;
    $('settings-sub').textContent = 'Pilih zona waktu';
    const box = $('zones');
    box.textContent = '';
    for (const z of ZONES[settingsCountry]) {
      const opt = el('button', 'option' + (z === zone ? ' selected' : ''));
      const grow = el('div', 'grow');
      const head = ID_ZONE_LABELS[z] ? ID_ZONE_LABELS[z][0] : zoneCity(z);
      grow.append(el('div', 'name', `${head} (${gmtLabel(zoneOffset(z))})`));
      if (ID_ZONE_LABELS[z]) grow.append(el('div', 'sub', ID_ZONE_LABELS[z][1]));
      opt.append(grow, el('span', 'right', zoneTime(z)));
      if (z === zone) opt.append(el('span', 'check', '✓'));
      opt.onclick = () => pickZone(z);
      box.appendChild(opt);
    }
    return;
  }

  $('country-pane').hidden = false;
  $('zone-pane').hidden = true;
  $('settings-title').textContent = 'Negara & zona waktu';
  $('settings-sub').textContent = `Sekarang: ${zoneSummary(zone)}`;

  const dz = deviceZone();
  const det = $('detected');
  det.hidden = !dz || dz === zone;
  if (dz && dz !== zone) {
    det.textContent = '';
    const grow = el('div', 'grow');
    grow.append(el('div', 'name', `${flag(countryOfZone(dz))} Pakai zona perangkat`), el('div', 'sub', zoneSummary(dz)));
    det.append(grow, el('span', 'right', zoneTime(dz)));
    det.onclick = () => pickZone(dz);
  }

  renderCountries(selectedCc);
}

function renderCountries(selectedCc) {
  const q = $('search').value.trim().toLowerCase();
  const all = Object.keys(ZONES)
    .map((cc) => ({ cc, name: countryName(cc) }))
    .filter((c) => !q || c.name.toLowerCase().includes(q) || c.cc.toLowerCase() === q)
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  if (!q && selectedCc) {
    const i = all.findIndex((c) => c.cc === selectedCc);
    if (i > 0) all.unshift(all.splice(i, 1)[0]);
  }

  const box = $('countries');
  box.textContent = '';
  if (!all.length) {
    box.appendChild(el('div', 'option', 'Negara tidak ditemukan'));
    return;
  }
  for (const c of all) {
    const opt = el('button', 'option' + (c.cc === selectedCc ? ' selected' : ''));
    const zones = ZONES[c.cc];
    const grow = el('div', 'grow');
    grow.append(el('div', 'name', c.name));
    opt.append(el('span', 'flag', flag(c.cc)), grow);
    opt.append(el('span', 'right', zones.length > 1 ? `${zones.length} zona ›` : gmtLabel(zoneOffset(zones[0]))));
    if (c.cc === selectedCc) opt.append(el('span', 'check', '✓'));
    opt.onclick = () => {
      if (zones.length === 1) return pickZone(zones[0]);
      settingsCountry = c.cc;
      renderSettings();
      window.scrollTo(0, 0);
    };
    box.appendChild(opt);
  }
}

async function pickZone(zone) {
  if (await run('setTimezone', { tzName: zone, tzOffset: zoneOffset(zone) })) {
    haptic('success');
    toast(`Zona waktu: ${zoneSummary(zone)}`);
    go('home');
  }
}

/* ---------- Isi pesan ---------- */

// Salinan tgcloud/lib/message.js untuk pratinjau; ubah keduanya bersamaan.
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function renderMessage(template, hour, minute) {
  const offset = zoneOffset(currentZone()) ?? -new Date().getTimezoneOffset();
  const d = new Date(Date.now() + offset * 60000);
  const values = {
    nama: (user && user.first_name) || 'kamu',
    jam: `${pad(hour)}:${pad(minute)}`,
    hari: DAYS[d.getUTCDay()],
    tanggal: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
  };
  return template.replace(/\{(nama|jam|hari|tanggal)\}/gi, (_, k) => values[k.toLowerCase()]);
}

const TOKENS = [
  ['{nama}', 'Nama'], ['{jam}', 'Jam'], ['{hari}', 'Hari'], ['{tanggal}', 'Tanggal'],
];
const EMOJIS = ['⏰', '💊', '💧', '🙏', '📚', '🏃', '🍽️', '😴'];

function insertAtCursor(value) {
  const t = $('text');
  const start = t.selectionStart ?? t.value.length;
  const end = t.selectionEnd ?? t.value.length;
  t.value = t.value.slice(0, start) + value + t.value.slice(end);
  t.focus();
  t.selectionStart = t.selectionEnd = start + value.length;
  updatePreview();
  safe(() => tg.HapticFeedback.selectionChanged());
}

function sheetTime() {
  const [h, m] = ($('time').value || '').split(':').map(Number);
  return [Number.isInteger(h) ? h : 0, Number.isInteger(m) ? m : 0];
}

function updatePreview() {
  const [h, m] = sheetTime();
  const text = $('text').value.trim();
  $('preview-text').textContent = text ? renderMessage(text, h, m) : 'Tulis pesan di atas…';
  $('preview-time').textContent = `${pad(h)}:${pad(m)}`;
}

/* ---------- Lembar tambah/ubah ---------- */

const QUICK_TIMES = ['05:00', '07:00', '12:00', '15:00', '18:00', '21:00'];

function openSheet(r) {
  editing = r || null;
  $('sheet-title').textContent = r ? 'Ubah pengingat' : 'Pengingat baru';
  $('time').value = r ? `${pad(r.hour)}:${pad(r.minute)}` : '07:00';
  $('text').value = r ? r.text : '⏰ Hai {nama}, ';
  $('delete').hidden = !r;

  const chips = $('chips');
  chips.textContent = '';
  for (const t of QUICK_TIMES) {
    const b = el('button', null, t);
    b.onclick = () => {
      $('time').value = t;
      updatePreview();
      safe(() => tg.HapticFeedback.selectionChanged());
    };
    chips.appendChild(b);
  }

  const tokens = $('tokens');
  tokens.textContent = '';
  for (const [value, label] of TOKENS) {
    const b = el('button', null, `+ ${label}`);
    b.type = 'button';
    b.onclick = () => insertAtCursor(value);
    tokens.appendChild(b);
  }
  for (const e of EMOJIS) {
    const b = el('button', 'emoji', e);
    b.type = 'button';
    b.onclick = () => insertAtCursor(e);
    tokens.appendChild(b);
  }
  updatePreview();

  $('sheet').hidden = false;
  if (tg && tg.BackButton) tg.BackButton.show();
  if (!r) setTimeout(() => $('text').focus(), 250);
}

function closeSheet() {
  $('sheet').hidden = true;
  editing = null;
  if (tg && tg.BackButton && view === 'home') tg.BackButton.hide();
}

async function saveSheet() {
  const [h, m] = ($('time').value || '').split(':').map(Number);
  const text = $('text').value.trim();
  if (!Number.isInteger(h) || !Number.isInteger(m)) return showAlert('Pilih jamnya dulu.');
  if (!text) return showAlert('Pesan pengingat tidak boleh kosong.');
  const input = { text, hour: h, minute: m, enabled: editing ? editing.enabled : true };
  if (editing) input.id = editing.id;
  const wasEditing = !!editing;
  if (await run('saveDaily', input)) {
    haptic('success');
    closeSheet();
    toast(wasEditing ? 'Pengingat disimpan' : `Pengingat ${pad(h)}:${pad(m)} ditambahkan`);
  }
}

function deleteFromSheet() {
  const r = editing;
  if (!r) return;
  const doDelete = async () => {
    if (await run('deleteDaily', { id: r.id })) {
      haptic('warning');
      closeSheet();
      toast('Pengingat dihapus');
    }
  };
  const msg = `Hapus pengingat ${pad(r.hour)}:${pad(r.minute)}?`;
  if (tg && tg.showConfirm) tg.showConfirm(msg, (ok) => ok && doDelete());
  else if (confirm(msg)) doDelete();
}

/* ---------- Mulai ---------- */

async function init() {
  if (!tg || !tg.initData) {
    document.body.innerHTML = '<div class="empty"><div class="empty-icon">📱</div>' +
      '<p class="empty-title">Buka dari Telegram</p>' +
      '<p class="empty-sub">Halaman ini hanya bisa dibuka dari bot di Telegram.</p></div>';
    return;
  }
  document.documentElement.classList.add('tg');
  tg.ready();
  tg.expand();
  safe(() => tg.setHeaderColor('secondary_bg_color'));
  safe(() => tg.setBackgroundColor('secondary_bg_color'));
  user = tg.initDataUnsafe && tg.initDataUnsafe.user;

  tg.BackButton.onClick(back);
  for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => go(b.dataset.go);
  for (const b of document.querySelectorAll('[data-back]')) b.onclick = back;
  document.querySelector('[data-close]').onclick = closeSheet;
  $('add').onclick = () => openSheet(null);
  $('save').onclick = saveSheet;
  $('delete').onclick = deleteFromSheet;
  $('text').oninput = updatePreview;
  $('time').oninput = updatePreview;
  $('search').oninput = () => renderCountries(countryOfZone(currentZone()));

  try {
    state = await call('getDaily');
  } catch {
    $('loading').hidden = true;
    showAlert('Gagal memuat. Tutup dan buka lagi.');
    return;
  }

  // Pertama kali dibuka: pakai zona perangkat, atau WITA bila tidak dikenali.
  if (!state.tzName) {
    const zone = deviceZone() || state.defaultTzName;
    call('setTimezone', { tzName: zone, tzOffset: zoneOffset(zone) })
      .then((s) => { state = s; renderAll(); })
      .catch(() => {});
  }

  $('loading').hidden = true;
  const start = (location.hash || '').replace('#', '');
  go(['reminders', 'settings', 'help'].includes(start) ? start : 'home');
  setInterval(() => { if (view === 'home') renderHome(); }, 30000);
}

init();
