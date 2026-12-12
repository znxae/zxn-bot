// handlers/callback_query.js — tombol di bawah pesan bot (Alat PDF: Proses, Batal).
import { api, BotApiError } from 'sdk';
import { getJob, clearJob, runJob } from '../lib/pdfjob.js';

export default async function (query) {
  const userId = query.from.id;
  const msg = query.message;
  const answer = (text) => api.answerCallbackQuery({ callback_query_id: query.id, ...(text ? { text } : {}) });

  if (query.data === 'pdf:cancel') {
    const job = await getJob(userId);
    if (job?.state === 'running') return answer('Sudah diproses, tidak bisa dibatalkan.');
    await clearJob(userId);
    await answer('Dibatalkan');
    if (msg) await edit(msg, 'Dibatalkan. Mulai lagi kapan saja dari Menu > Alat PDF.');
    return;
  }

  if (query.data === 'pdf:go') {
    const error = await runJob(userId, msg?.chat.id ?? userId);
    await answer(error ?? 'Sedang diproses…');
    return;
  }

  await answer();
}

async function edit(msg, text) {
  try {
    await api.editMessageText({ chat_id: msg.chat.id, message_id: msg.message_id, text });
  } catch (e) {
    if (!(e instanceof BotApiError)) throw e;
  }
}
