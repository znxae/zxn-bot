// tasks/runPdfJob.js — unduh file pengguna, jalankan alat PDF, kirim hasilnya.
// Dijadwalkan oleh lib/pdfjob.js (runJob) dengan input { userId }.

import { api, InputFile, BotApiError } from 'sdk';
import { getJob, clearJob, listFiles } from '../lib/pdfjob.js';
import { runTool, TOOLS, ToolError } from '../lib/pdftools.js';

const MAX_UPLOAD = 50 * 1024 * 1024;
const RETRY_HINT = '\n\nMulai lagi dari Menu > Alat PDF.';

export default async function ({ userId }) {
  const job = await getJob(userId);
  if (!job || job.state !== 'running') return;
  const def = TOOLS[job.tool];
  const started = Date.now();

  try {
    const rows = await listFiles(userId);
    const files = [];
    for (const [i, row] of rows.entries()) {
      try {
        files.push({ bytes: await api.getFileContent(row.fileId), kind: row.kind });
      } catch (e) {
        if (e instanceof BotApiError) throw new ToolError(`File ke-${i + 1} tidak bisa diunduh (mungkin lebih dari 20 MB).`);
        throw e;
      }
    }

    const results = await runTool(job.tool, files, job.options);
    for (const r of results) {
      if (r.bytes.length > MAX_UPLOAD) throw new ToolError('Hasilnya lebih dari 50 MB, terlalu besar untuk dikirim Telegram.');
    }
    for (const [i, r] of results.entries()) {
      await api.sendDocument({
        chat_id: userId,
        document: new InputFile(r.bytes, r.name, { type: 'application/pdf' }),
        ...(i === 0 ? { caption: results.length > 1 ? `✅ ${def.title}: ${results.length} file` : `✅ ${def.title} selesai` } : {}),
      });
    }
    console.log(`runPdfJob ${job.tool}: ${files.length} masuk, ${results.length} keluar, ${Date.now() - started} ms`);
    await finish(userId, job, '✅ Selesai.');
  } catch (e) {
    const text = e instanceof ToolError ? e.message : 'Maaf, terjadi kesalahan saat memproses file.';
    if (!(e instanceof ToolError)) console.error('runPdfJob gagal', job.tool, e);
    await finish(userId, job, '❌ Gagal.');
    await api.sendMessage({ chat_id: userId, text: `❌ ${text}${RETRY_HINT}` });
  }
}

async function finish(userId, job, status) {
  await clearJob(userId);
  if (job.progressMsgId > 0) {
    try {
      await api.editMessageText({ chat_id: userId, message_id: job.progressMsgId, text: status });
    } catch (e) {
      if (!(e instanceof BotApiError)) throw e;
    }
  }
}
