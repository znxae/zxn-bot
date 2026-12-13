// handlers/message.js — dijalankan untuk setiap update `message`.
// Platform memanggil default export dengan objek Message (update.message).
// Update lengkap tersedia di `ctx.update`.

import { api, kv } from 'sdk';
import {
  parseCommand,
  startText,
  helpText,
  UNKNOWN_COMMAND_REPLY,
  DAILY_TEXT,
  MENU_TEXT,
  DAILY_PRIVATE_ONLY,
  DAILY_NOT_READY,
  PDF_TEXT,
  QUAKE_ON,
  QUAKE_OFF,
  QUAKE_UNAVAILABLE,
} from '../lib/replies.js';
import { acceptFile } from '../lib/pdfjob.js';
import { fetchQuakes, quakeText, mapsUrl } from '../lib/quake.js';
import { getQuakeSub } from '../lib/quakesub.js';

export default async function (message, ctx) {
  const chatId = message.chat.id;
  const text = message.text;

  // Bot hanya menanggapi perintah, dan file untuk Alat PDF yang sedang aktif.
  // Pesan lain (teks biasa, foto atau stiker tanpa pekerjaan PDF) tidak dibalas.
  const command = typeof text === 'string' ? parseCommand(text) : null;
  if (command === null) {
    if (message.chat.type === 'private') await acceptFile(message);
    return;
  }

  if (command === 'start') {
    await api.sendMessage({
      chat_id: chatId,
      text: startText(message.from),
      ...(await miniAppKeyboard(message.chat)),
    });
    return;
  }

  if (command === 'menu' || command === 'harian' || command === 'pdf') {
    const page = { menu: '', harian: 'reminders', pdf: 'pdf' }[command];
    const keyboard = await miniAppKeyboard(message.chat, page);
    let reply = { menu: MENU_TEXT, harian: DAILY_TEXT, pdf: PDF_TEXT }[command];
    if (message.chat.type !== 'private') reply = DAILY_PRIVATE_ONLY;
    else if (!keyboard.reply_markup) reply = DAILY_NOT_READY;
    await api.sendMessage({ chat_id: chatId, text: reply, ...keyboard });
    return;
  }

  if (command === 'gempa') {
    await sendLatestQuake(message);
    return;
  }

  if (command === 'help') {
    await api.sendMessage({ chat_id: chatId, text: helpText() });
    return;
  }

  await api.sendMessage({ chat_id: chatId, text: UNKNOWN_COMMAND_REPLY });
}


// Tombol untuk membuka Mini App. Hanya di chat pribadi, dan hanya bila alamatnya
// sudah disimpan oleh tasks/setupMiniApp saat deploy. `page` membuka halaman tertentu.
async function miniAppKeyboard(chat, page = '') {
  if (chat.type !== 'private') return {};
  const url = await kv.get('miniAppUrl');
  if (!url) return {};
  const text = {
    reminders: '⏰ Atur pengingat harian',
    pdf: '📄 Buka Alat PDF',
    gempa: '🌋 Atur notifikasi gempa',
  }[page] || '📱 Buka menu';
  return {
    reply_markup: {
      inline_keyboard: [[{ text, web_app: { url: page ? `${url}#${page}` : url } }]],
    },
  };
}

// /gempa: gempa terbaru dari BMKG, status notifikasi, dan tombol pengaturannya.
async function sendLatestQuake(message) {
  const chatId = message.chat.id;
  const { quakes } = await fetchQuakes();
  const q = quakes[0];
  let text = q ? `Gempa terbaru:\n\n${quakeText(q)}` : QUAKE_UNAVAILABLE;
  const rows = [];
  const map = q && mapsUrl(q);
  if (map) rows.push([{ text: '🗺️ Lihat di peta', url: map }]);
  if (message.chat.type === 'private') {
    const sub = await getQuakeSub(message.from.id);
    text += `\n\n${sub.enabled ? QUAKE_ON : QUAKE_OFF}`;
    const keyboard = await miniAppKeyboard(message.chat, 'gempa');
    if (keyboard.reply_markup) rows.push(...keyboard.reply_markup.inline_keyboard);
  }
  await api.sendMessage({
    chat_id: chatId,
    text,
    link_preview_options: { is_disabled: true },
    ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}),
  });
}
