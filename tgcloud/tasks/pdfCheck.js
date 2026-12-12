// tasks/pdfCheck.js — uji singkat pdf-lib di cloud (dijalankan workflow deploy):
//   npx tgcloud run tasks/pdfCheck
import { PDFDocument, StandardFonts, rgb, degrees } from '../lib/pdf.js';

export default async function () {
  const t0 = Date.now();
  const a = await PDFDocument.create();
  const font = await a.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) {
    a.addPage([595, 842]).drawText(`Halaman ${i}`, { x: 50, y: 790, size: 24, font, color: rgb(0, 0, 0) });
  }
  const bytes = await a.save();
  const b = await PDFDocument.load(bytes);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(b, [2, 0, 1]);
  for (const p of pages) out.addPage(p).setRotation(degrees(90));
  const merged = await out.save();
  if (out.getPageCount() !== 3) throw new Error('pdfCheck gagal: jumlah halaman');
  console.log(`pdf-lib OK: ${bytes.length} → ${merged.length} byte, ${Date.now() - t0} ms`);
}
