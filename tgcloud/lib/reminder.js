// lib/reminder.js — pengurai perintah /ingatkan.

// Batas platform: tugas paling jauh 24 jam ke depan.
export const MAX_DELAY = 24 * 60 * 60;
const MAX_TEXT = 1000;

const UNITS = {
  detik: 1, dtk: 1, d: 1, s: 1,
  menit: 60, mnt: 60, m: 60,
  jam: 3600, j: 3600, h: 3600,
};

// Satu bagian waktu: "10m", "10 menit", "1j", "2 jam", "30d" ...
const PART = /^(\d+)\s*(detik|dtk|menit|mnt|jam|d|s|m|j|h)(?=\s|\d|$)\s*/i;

// Ambil argumen setelah perintah: "/ingatkan@Bot 10m minum air" → "10m minum air".
export function commandArgs(text) {
  return text.trim().replace(/^\/\S+\s*/, '');
}

// "1j30m minum air" → { seconds: 5400, text: "minum air" }.
// Mengembalikan { error } bila format salah.
export function parseReminder(args) {
  let rest = args.trim();
  let seconds = 0;
  let parts = 0;
  let match;
  while ((match = PART.exec(rest))) {
    seconds += Number(match[1]) * UNITS[match[2].toLowerCase()];
    rest = rest.slice(match[0].length);
    parts++;
  }
  if (parts === 0) return { error: 'format' };
  if (seconds < 1) return { error: 'zero' };
  if (seconds > MAX_DELAY) return { error: 'too_long' };
  const text = rest.trim();
  if (!text) return { error: 'no_text' };
  return { seconds, text: text.slice(0, MAX_TEXT) };
}

// 5400 → "1 jam 30 menit".
export function formatDuration(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const out = [];
  if (h) out.push(`${h} jam`);
  if (m) out.push(`${m} menit`);
  if (s) out.push(`${s} detik`);
  return out.join(' ');
}

export const REMINDER_USAGE =
  'Cara pakai: /ingatkan <waktu> <pesan>\n\n' +
  'Contoh:\n' +
  '/ingatkan 10m minum air\n' +
  '/ingatkan 1j30m rapat tim\n' +
  '/ingatkan 45 detik angkat jemuran\n\n' +
  'Satuan: d (detik), m (menit), j (jam). Paling lama 24 jam.';

export function reminderErrorText(error) {
  switch (error) {
    case 'too_long':
      return 'Maaf, pengingat paling lama 24 jam dari sekarang.';
    case 'zero':
      return 'Waktunya harus lebih dari 0.';
    case 'no_text':
      return 'Tulis juga apa yang perlu diingatkan, misalnya: /ingatkan 10m minum air';
    default:
      return REMINDER_USAGE;
  }
}
