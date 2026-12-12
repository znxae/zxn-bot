// lib/message.js — isi pesan pengingat harian yang ditulis pengguna sendiri.
// Pesan dikirim persis seperti ditulis, dengan kata pengganti berikut:
//   {nama}    nama depan pengguna di Telegram
//   {jam}     jam pengingat, mis. 07:30
//   {hari}    nama hari, mis. Senin
//   {tanggal} mis. 12 Desember 2026
// Webapp/app.js punya salinan fungsi ini untuk pratinjau; ubah keduanya bersamaan.

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const MAX_LENGTH = 4096; // batas panjang pesan Telegram

const pad = (n) => String(n).padStart(2, '0');

// localSec = waktu lokal pengguna dalam detik (unix + selisih zona).
export function renderMessage(template, { name, hour, minute, localSec }) {
  const d = new Date(localSec * 1000);
  const values = {
    nama: name || 'kamu',
    jam: `${pad(hour)}:${pad(minute)}`,
    hari: DAYS[d.getUTCDay()],
    tanggal: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
  };
  const out = template.replace(/\{(nama|jam|hari|tanggal)\}/gi, (_, k) => values[k.toLowerCase()]);
  return out.slice(0, MAX_LENGTH);
}
