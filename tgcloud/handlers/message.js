// handlers/message.js — dijalankan untuk setiap update `message`.
// Platform memanggil default export dengan objek Message (update.message).
// Update lengkap tersedia di `ctx.update`.

import { api } from 'sdk';
import {
  parseCommand,
  startText,
  helpText,
  echoText,
  NON_TEXT_REPLY,
  UNKNOWN_COMMAND_REPLY,
} from '../lib/replies.js';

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
    await api.sendMessage({ chat_id: chatId, text: startText(message.from) });
    return;
  }

  if (command === 'help') {
    await api.sendMessage({ chat_id: chatId, text: helpText() });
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
