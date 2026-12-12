// tasks/sendReminder.js — dijalankan saat waktu pengingat tiba.
// input: { chatId, text, replyTo }

import { api } from 'sdk';

export default async function (input) {
  await api.sendMessage({
    chat_id: input.chatId,
    text: `⏰ Pengingat: ${input.text}`,
    ...(input.replyTo
      ? { reply_parameters: { message_id: input.replyTo, allow_sending_without_reply: true } }
      : {}),
  });
}
