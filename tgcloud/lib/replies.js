// lib/replies.js — teks balasan bot dan pengurai perintah.

export const NON_TEXT_REPLY = 'Maaf, untuk sekarang saya hanya bisa membalas pesan teks.';
export const UNKNOWN_COMMAND_REPLY = 'Perintah tidak dikenal. Ketik /help untuk melihat daftar perintah.';

// Batas panjang pesan Telegram.
const MAX_LENGTH = 4096;

// "/start", "/start@NamaBot" atau "/help argumen" → "start" / "help".
// Mengembalikan null bila teks bukan perintah.
export function parseCommand(text) {
  const match = /^\/([A-Za-z0-9_]+)(?:@[A-Za-z0-9_]+)?(?:\s|$)/.exec(text.trim());
  return match ? match[1].toLowerCase() : null;
}

export function startText(from) {
  const name = from?.first_name ? `, ${from.first_name}` : '';
  return (
    `Halo${name}! 👋\n\n` +
    'Saya bot sederhana. Saya bisa mengingatkan Anda, misalnya: /ingatkan 10m minum air\n' +
    'Pesan teks lain akan saya ulangi.\n' +
    'Ketik /help untuk melihat daftar perintah.'
  );
}

export function helpText() {
  return (
    'Perintah yang tersedia:\n' +
    '/start - Mulai dan sapaan\n' +
    '/help - Tampilkan bantuan ini\n' +
    '/ingatkan <waktu> <pesan> - Buat pengingat, misalnya /ingatkan 1j30m rapat\n\n' +
    'Pesan teks lain akan saya balas dengan teks yang sama.'
  );
}

export function echoText(text) {
  return `Anda menulis: ${text}`.slice(0, MAX_LENGTH);
}
