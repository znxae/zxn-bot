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
} from '../lib/replies.js';

export default async function (message, ctx) {
  const chatId = message.chat.id;
  const text = message.text;

  // Bot hanya menanggapi perintah. Pesan lain (teks biasa, foto, stiker) tidak dibalas.
  if (typeof text !== 'string') return;

  const command = parseCommand(text);
  if (command === null) return;

  if (command === 'start') {
    await api.sendMessage({
      chat_id: chatId,
      text: startText(message.from),
      ...(await miniAppKeyboard(message.chat)),
    });
    return;
  }

  if (command === 'menu' || command === 'harian') {
    const daily = command === 'harian';
    const keyboard = await miniAppKeyboard(message.chat, daily ? 'reminders' : '');
    let reply = daily ? DAILY_TEXT : MENU_TEXT;
    if (message.chat.type !== 'private') reply = DAILY_PRIVATE_ONLY;
    else if (!keyboard.reply_markup) reply = DAILY_NOT_READY;
    await api.sendMessage({ chat_id: chatId, text: reply, ...keyboard });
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
  const text = page === 'reminders' ? '⏰ Atur pengingat harian' : '📱 Buka menu';
  return {
    reply_markup: {
      inline_keyboard: [[{ text, web_app: { url: page ? `${url}#${page}` : url } }]],
    },
  };
}
