// handlers/message.js — dijalankan untuk setiap update `message`.
// Platform memanggil default export dengan objek Message (update.message).
// Update lengkap tersedia di `ctx.update`.

import { api, kv, tasks, TaskError } from 'sdk';
import {
  parseCommand,
  startText,
  helpText,
  echoText,
  NON_TEXT_REPLY,
  UNKNOWN_COMMAND_REPLY,
  DAILY_TEXT,
  MENU_TEXT,
  DAILY_PRIVATE_ONLY,
  DAILY_NOT_READY,
} from '../lib/replies.js';
import { commandArgs, parseReminder, formatDuration, reminderErrorText } from '../lib/reminder.js';

export default async function (message, ctx) {
  const chatId = message.chat.id;
  const text = message.text;

  // Pesan tanpa teks (foto, stiker, dll.).
  if (typeof text !== 'string') {
    await api.sendMessage({ chat_id: chatId, text: NON_TEXT_REPLY });
    return;
  }

  const command = parseCommand(text);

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

  if (command === 'ingatkan') {
    await handleReminder(message);
    return;
  }

  if (command !== null) {
    await api.sendMessage({ chat_id: chatId, text: UNKNOWN_COMMAND_REPLY });
    return;
  }

  await api.sendMessage({
    chat_id: chatId,
    text: echoText(text),
    reply_parameters: { message_id: message.message_id },
  });
}

async function handleReminder(message) {
  const chatId = message.chat.id;
  const parsed = parseReminder(commandArgs(message.text));

  if (parsed.error) {
    await api.sendMessage({ chat_id: chatId, text: reminderErrorText(parsed.error) });
    return;
  }

  try {
    await tasks.enqueue(
      'sendReminder',
      { chatId, text: parsed.text, replyTo: message.message_id },
      { delay: parsed.seconds },
    );
  } catch (e) {
    if (!(e instanceof TaskError)) throw e;
    console.error('enqueue gagal', e.type, e.description);
    await api.sendMessage({
      chat_id: chatId,
      text: 'Maaf, pengingat gagal dibuat. Coba lagi sebentar lagi.',
    });
    return;
  }

  await api.sendMessage({
    chat_id: chatId,
    text: `Oke, saya ingatkan dalam ${formatDuration(parsed.seconds)}: ${parsed.text}`,
    reply_parameters: { message_id: message.message_id },
  });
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
