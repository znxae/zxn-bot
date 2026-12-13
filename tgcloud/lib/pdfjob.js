// lib/pdfjob.js — pekerjaan Alat PDF: mulai, terima file dari chat, proses, batal.
// Alurnya: pengguna memilih alat dan pengaturan di Mini App (endpoints/pdfStart),
// lalu mengirim file di chat (handlers/message → acceptFile), lalu menekan
// tombol Proses (handlers/callback_query) atau, untuk alat satu file, langsung
// diproses. Pekerjaan berat dijalankan di tasks/runPdfJob.

import { db, api, tasks, BotApiError } from 'sdk';
import { eq, and, asc, isNull } from 'sdk/db';
import { pdfJobs, pdfFiles } from '../schema.js';
import { TOOLS, MAX_FILE_BYTES } from './pdftools.js';

export const JOB_TTL = 24 * 3600;
const now = () => Math.floor(Date.now() / 1000);

const NEEDS = {
  images: 'foto, atau file JPG/PNG',
  pdf: 'satu file PDF',
  pdfs: 'file PDF',
  docx: 'satu file Word (.docx)',
};
const KINDS = { images: 'image', pdf: 'pdf', pdfs: 'pdf', docx: 'docx' };

export function instructionText(tool, options) {
  const def = TOOLS[tool];
  const lines = [`🧰 ${def.title}`, ''];
  if (def.accepts === 'images') {
    lines.push('Kirim foto sekarang. Boleh sekaligus banyak, atau kirim sebagai file JPG/PNG supaya tidak dikompres Telegram.');
    lines.push(`Urutan halaman mengikuti urutan kirim${options.order === 'reverse' ? ', lalu dibalik' : ''}. Paling banyak ${def.max} foto.`);
  } else if (def.accepts === 'pdfs') {
    lines.push(`Kirim ${def.min} sampai ${def.max} file PDF sesuai urutan gabungannya.`);
  } else if (def.accepts === 'docx') {
    lines.push('Kirim satu file Word (.docx). Langsung saya proses begitu file masuk.');
    lines.push('Header, footer, catatan kaki, kotak teks, dan huruf non-Latin belum ikut. Tata letak bisa sedikit berbeda dari Word.');
  } else {
    lines.push('Kirim satu file PDF. Langsung saya proses begitu file masuk.');
  }
  lines.push('', `Nama hasil: ${options.fileName}.pdf`);
  return lines.join('\n');
}

export const CANCEL_KEYBOARD = {
  inline_keyboard: [[{ text: '✖️ Batal', callback_data: 'pdf:cancel' }]],
};

function progressKeyboard(n, def) {
  const row = [];
  if (n >= def.min) row.push({ text: `✅ Proses ${n} file`, callback_data: 'pdf:go' });
  row.push({ text: '✖️ Batal', callback_data: 'pdf:cancel' });
  return { inline_keyboard: [row] };
}

function progressText(n, def) {
  const what = def.accepts === 'images' ? 'foto' : 'PDF';
  const more = n < def.min ? `Kirim lagi, paling sedikit ${def.min} file.` : 'Kirim lagi, atau ketuk Proses bila sudah semua.';
  return `📎 ${n} ${what} diterima untuk ${def.title}.\n${more}`;
}

export async function getJob(userId) {
  const job = await db.select().from(pdfJobs).where(eq(pdfJobs.userId, userId)).get();
  if (job && now() - job.createdAt > JOB_TTL) {
    await clearJob(userId);
    return null;
  }
  return job ?? null;
}

export async function clearJob(userId) {
  await db.delete(pdfFiles).where(eq(pdfFiles.userId, userId)).run();
  await db.delete(pdfJobs).where(eq(pdfJobs.userId, userId)).run();
}

export async function startJob(userId, tool, options) {
  await clearJob(userId);
  await db.insert(pdfJobs).values({ userId, tool, options, state: 'collecting', createdAt: now() }).run();
  await api.sendMessage({ chat_id: userId, text: instructionText(tool, options), reply_markup: CANCEL_KEYBOARD });
}

export function listFiles(userId) {
  return db.select().from(pdfFiles).where(eq(pdfFiles.userId, userId))
    .orderBy(asc(pdfFiles.messageId), asc(pdfFiles.id)).all();
}

// Pilih ukuran foto: 'high' = terbesar, 'medium' = sisi terpanjang ≤ 1280 px.
function photoFileId(sizes, quality) {
  const sorted = [...sizes].sort((a, b) => a.width * a.height - b.width * b.height);
  if (quality === 'medium') {
    const fit = sorted.filter((s) => Math.max(s.width, s.height) <= 1280);
    if (fit.length) return fit[fit.length - 1].file_id;
  }
  return sorted[sorted.length - 1].file_id;
}

// Jenis file dari pesan: { kind, fileId, size } atau null bila tidak ada file.
function fileOf(message, options) {
  if (Array.isArray(message.photo) && message.photo.length) {
    return { kind: 'image', fileId: photoFileId(message.photo, options.quality), size: 0 };
  }
  const d = message.document;
  if (!d) return null;
  const mime = (d.mime_type || '').toLowerCase();
  const name = (d.file_name || '').toLowerCase();
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return { kind: 'pdf', fileId: d.file_id, size: d.file_size || 0 };
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || name.endsWith('.docx')) {
    return { kind: 'docx', fileId: d.file_id, size: d.file_size || 0 };
  }
  if (mime === 'application/msword' || name.endsWith('.doc')) return { kind: 'doc', fileId: d.file_id, size: d.file_size || 0 };
  if (/^image\/(jpe?g|png)$/.test(mime) || /\.(jpe?g|png)$/.test(name)) {
    return { kind: 'image', fileId: d.file_id, size: d.file_size || 0 };
  }
  return { kind: 'other', fileId: d.file_id, size: d.file_size || 0 };
}

const reply = (message, text, extra = {}) => api.sendMessage({
  chat_id: message.chat.id, text, reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true }, ...extra,
});

// Dipanggil untuk pesan bukan perintah di chat pribadi. true bila pesan ditangani.
export async function acceptFile(message) {
  const userId = message.from?.id;
  if (!userId) return false;
  const job = await getJob(userId);
  if (!job) return false;
  const def = TOOLS[job.tool];

  const file = fileOf(message, job.options);
  if (!file) return false; // teks biasa: tetap tidak dibalas
  if (job.state !== 'collecting') {
    await reply(message, '⏳ File sebelumnya masih diproses. Tunggu sebentar, lalu mulai lagi dari Menu.');
    return true;
  }
  if (def.accepts === 'docx' && file.kind === 'doc') {
    await reply(message, 'File .doc (Word lama) belum bisa. Buka di Word, simpan sebagai .docx, lalu kirim lagi.');
    return true;
  }
  if (file.kind !== KINDS[def.accepts]) {
    await reply(message, `${def.title} butuh ${NEEDS[def.accepts]}. File ini tidak saya pakai.`);
    return true;
  }
  if (file.size > MAX_FILE_BYTES) {
    await reply(message, 'File ini lebih dari 20 MB, jadi tidak bisa diunduh bot. Kirim file yang lebih kecil.');
    return true;
  }
  const count = await db.$count(pdfFiles, eq(pdfFiles.userId, userId));
  if (count >= def.max) {
    await reply(message, `Sudah ${def.max} file, itu batasnya. Ketuk Proses untuk lanjut.`);
    return true;
  }
  await db.insert(pdfFiles).values({ userId, fileId: file.fileId, kind: file.kind, messageId: message.message_id }).run();

  // Alat satu file langsung diproses.
  if (def.max === 1) {
    const error = await runJob(userId, message.chat.id);
    if (error) await reply(message, error);
    return true;
  }
  await showProgress(userId, def);
  return true;
}

// Satu pesan "n file diterima" yang diperbarui; yang pertama mengklaim pengirimannya.
async function showProgress(userId, def) {
  const claimed = await db.update(pdfJobs).set({ progressMsgId: 0 })
    .where(and(eq(pdfJobs.userId, userId), isNull(pdfJobs.progressMsgId))).run();
  if (claimed.rowsAffected === 1) {
    let n = await db.$count(pdfFiles, eq(pdfFiles.userId, userId));
    const sent = await api.sendMessage({ chat_id: userId, text: progressText(n, def), reply_markup: progressKeyboard(n, def) });
    await db.update(pdfJobs).set({ progressMsgId: sent.message_id }).where(eq(pdfJobs.userId, userId)).run();
    // File yang masuk selama pesan dikirim (mis. album).
    const after = await db.$count(pdfFiles, eq(pdfFiles.userId, userId));
    if (after !== n) await editProgress(userId, sent.message_id, after, def);
    return;
  }
  const job = await getJob(userId);
  if (job?.progressMsgId > 0) {
    const n = await db.$count(pdfFiles, eq(pdfFiles.userId, userId));
    await editProgress(userId, job.progressMsgId, n, def);
  }
}

async function editProgress(userId, messageId, n, def) {
  try {
    await api.editMessageText({
      chat_id: userId, message_id: messageId, text: progressText(n, def), reply_markup: progressKeyboard(n, def),
    });
  } catch (e) {
    if (!(e instanceof BotApiError)) throw e; // "message is not modified" dan sejenisnya diabaikan
  }
}

// Kunci pekerjaan lalu jadwalkan pemrosesan. Mengembalikan pesan kesalahan atau null.
export async function runJob(userId, chatId) {
  const job = await getJob(userId);
  if (!job) return 'Tidak ada pekerjaan PDF yang aktif. Mulai dari Menu > Alat PDF.';
  const def = TOOLS[job.tool];
  const n = await db.$count(pdfFiles, eq(pdfFiles.userId, userId));
  if (n < def.min) return `Perlu paling sedikit ${def.min} file.`;
  const locked = await db.update(pdfJobs).set({ state: 'running' })
    .where(and(eq(pdfJobs.userId, userId), eq(pdfJobs.state, 'collecting'))).run();
  if (locked.rowsAffected !== 1) return 'Sedang diproses.';
  if (job.progressMsgId > 0) {
    try {
      await api.editMessageText({ chat_id: userId, message_id: job.progressMsgId, text: `⏳ Memproses ${n} file…` });
    } catch (e) {
      if (!(e instanceof BotApiError)) throw e;
    }
  } else {
    await api.sendMessage({ chat_id: chatId, text: '⏳ Sedang diproses…' });
  }
  try {
    await tasks.enqueue('runPdfJob', { userId });
  } catch (e) {
    console.error('enqueue runPdfJob gagal', e);
    await db.update(pdfJobs).set({ state: 'collecting' }).where(eq(pdfJobs.userId, userId)).run();
    return 'Gagal memulai. Coba ketuk Proses lagi sebentar lagi.';
  }
  return null;
}
