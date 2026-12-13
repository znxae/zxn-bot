// lib/replies.js — teks balasan bot dan pengurai perintah.

export const UNKNOWN_COMMAND_REPLY = 'Perintah tidak dikenal. Ketik /help untuk melihat daftar perintah.';

export const DAILY_TEXT =
  'Atur pengingat harian Anda di sini. Bot akan mengirim pesan setiap hari pada jam yang Anda pilih.';
export const MENU_TEXT = 'Buka menu untuk pengingat harian, alat PDF, notifikasi gempa, serta negara dan zona waktu.';
export const DAILY_PRIVATE_ONLY = 'Menu hanya bisa dibuka di chat pribadi dengan bot.';
export const PDF_TEXT =
  'Pilih alat PDF dan pengaturannya di sini, lalu kirim file Anda di chat ini.';
export const QUAKE_ON = '🔔 Notifikasi gempa Anda: aktif.';
export const QUAKE_OFF = '🔕 Notifikasi gempa Anda belum aktif. Ketuk tombol di bawah untuk menyalakannya.';
export const QUAKE_UNAVAILABLE = 'Data gempa BMKG sedang tidak bisa dibaca. Coba lagi sebentar lagi.';
export const DAILY_NOT_READY = 'Menu belum siap. Coba lagi sebentar lagi.';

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
    'Saya bisa mengingatkan Anda setiap hari pada jam yang Anda pilih. ' +
    'Ketuk tombol Menu di bawah untuk mengaturnya.\n\n' +
    'Ada juga Alat PDF: foto ke PDF, Word ke PDF, gabung, pisah, putar, hapus dan urutkan halaman, nomor halaman, dan tanda air. Ketik /pdf.\n\n' +
    'Mau dikabari saat ada gempa di Indonesia? Ketik /gempa.\n\n' +
    'Ketik /help untuk melihat daftar perintah.'
  );
}

export function helpText() {
  return (
    'Perintah yang tersedia:\n' +
    '/start - Mulai dan sapaan\n' +
    '/help - Tampilkan bantuan ini\n' +
    '/menu - Buka menu (Mini App)\n' +
    '/harian - Langsung ke pengingat harian\n' +
    '/pdf - Alat PDF (foto ke PDF, Word ke PDF, gabung, pisah, dan lainnya)\n' +
    '/gempa - Gempa terbaru dan notifikasi gempa (data BMKG)'
  );
}
