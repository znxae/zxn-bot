// lib/pdftools.js — alat PDF (mirip iLovePDF) dengan pdf-lib. Tidak memakai sdk,
// jadi bisa diuji lokal dengan Node. Setiap alat menerima daftar file
// ({ bytes, kind }) dan pengaturan yang sudah divalidasi, lalu mengembalikan
// daftar hasil [{ name, bytes }].

import { PDFDocument, StandardFonts, rgb, degrees, pushGraphicsState, popGraphicsState,
  rectangle, clip, endPath } from './pdf.js';
import { docxToPdf, DocxError } from './docx.js';

export const MAX_FILES = 30;      // file masuk per pekerjaan
export const MAX_OUTPUTS = 20;    // file hasil per pekerjaan (pisah PDF)
export const MAX_FILE_BYTES = 20 * 1024 * 1024;  // batas unduh getFile

// Ukuran kertas dalam poin (1/72 inci), posisi tegak.
const PAGE_SIZES = {
  A4: [595.28, 841.89], A5: [419.53, 595.28], A3: [841.89, 1190.55],
  Letter: [612, 792], Legal: [612, 1008], F4: [609.45, 935.43],
};
const MARGINS = { none: 0, small: 18, medium: 36, large: 72 };
const COLORS = {
  gray: rgb(0.45, 0.45, 0.45), red: rgb(0.85, 0.15, 0.15), blue: rgb(0.15, 0.35, 0.85), black: rgb(0, 0, 0),
};

// accepts: 'images' = foto/JPG/PNG, 'pdf' = satu PDF, 'pdfs' = beberapa PDF, 'docx' = satu dokumen Word.
export const TOOLS = {
  images2pdf: { title: 'Foto ke PDF', accepts: 'images', min: 1, max: MAX_FILES, file: 'foto' },
  merge: { title: 'Gabung PDF', accepts: 'pdfs', min: 2, max: 20, file: 'gabungan' },
  split: { title: 'Pisah PDF', accepts: 'pdf', min: 1, max: 1, file: 'pisah' },
  rotate: { title: 'Putar halaman', accepts: 'pdf', min: 1, max: 1, file: 'diputar' },
  remove: { title: 'Hapus halaman', accepts: 'pdf', min: 1, max: 1, file: 'tanpa-halaman' },
  reorder: { title: 'Urutkan halaman', accepts: 'pdf', min: 1, max: 1, file: 'diurutkan' },
  numbers: { title: 'Nomor halaman', accepts: 'pdf', min: 1, max: 1, file: 'bernomor' },
  watermark: { title: 'Tanda air', accepts: 'pdf', min: 1, max: 1, file: 'tanda-air' },
  word2pdf: { title: 'Word ke PDF', accepts: 'docx', min: 1, max: 1, file: 'dokumen' },
};

export class ToolError extends Error {}

/* ---------- Pengaturan ---------- */

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
const int = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

export function cleanFileName(value, fallback) {
  const name = String(value ?? '').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 60);
  return name || fallback;
}

// Teks yang bisa digambar dengan huruf standar PDF (Latin saja).
export function isLatin(text) {
  return /^[ -~ -ÿ]*$/.test(text);
}

// Daftar halaman "1-3, 5, 8-" → [[1,3],[5,5],[8,Infinity]]. Hanya cek bentuknya;
// batas halaman dicek setelah PDF dibuka.
export function parseRanges(text) {
  const parts = String(text ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new ToolError('Tulis nomor halamannya, misalnya 1-3, 5.');
  return parts.map((part) => {
    const m = /^(\d+)\s*(?:-\s*(\d*))?$/.exec(part);
    if (!m) throw new ToolError(`"${part}" bukan nomor halaman. Contoh: 1-3, 5, 8-10.`);
    const from = Number(m[1]);
    const to = m[2] === undefined ? from : m[2] === '' ? Infinity : Number(m[2]);
    if (from < 1 || to < from) throw new ToolError(`Rentang "${part}" tidak valid.`);
    return [from, to];
  });
}

export function validateOptions(tool, raw = {}) {
  const def = TOOLS[tool];
  if (!def) throw new ToolError('Alat tidak dikenal.');
  const o = { fileName: cleanFileName(raw.fileName, def.file) };
  switch (tool) {
    case 'images2pdf':
      o.pageSize = pick(raw.pageSize, ['A4', 'A5', 'A3', 'Letter', 'Legal', 'F4', 'fit'], 'A4');
      o.orientation = pick(raw.orientation, ['auto', 'portrait', 'landscape'], 'auto');
      o.margin = pick(raw.margin, Object.keys(MARGINS), 'small');
      o.fit = pick(raw.fit, ['contain', 'cover', 'original'], 'contain');
      o.quality = pick(raw.quality, ['high', 'medium'], 'high');
      o.order = pick(raw.order, ['sent', 'reverse'], 'sent');
      break;
    case 'merge':
      o.order = pick(raw.order, ['sent', 'reverse'], 'sent');
      break;
    case 'split':
      o.mode = pick(raw.mode, ['ranges', 'every', 'extract'], 'ranges');
      if (o.mode === 'every') o.every = int(raw.every, 1, 500, 1);
      else o.pages = parseRanges(raw.pages) && String(raw.pages).trim();
      break;
    case 'rotate':
      o.angle = pick(Number(raw.angle), [90, 180, 270], 90);
      o.scope = pick(raw.scope, ['all', 'odd', 'even', 'pages'], 'all');
      if (o.scope === 'pages') o.pages = parseRanges(raw.pages) && String(raw.pages).trim();
      break;
    case 'remove':
      o.pages = parseRanges(raw.pages) && String(raw.pages).trim();
      break;
    case 'reorder':
      o.mode = pick(raw.mode, ['custom', 'reverse', 'oddEven'], 'custom');
      if (o.mode === 'custom') o.pages = parseRanges(raw.pages) && String(raw.pages).trim();
      break;
    case 'numbers':
      o.position = pick(raw.position,
        ['bottom-center', 'bottom-right', 'bottom-left', 'top-center', 'top-right', 'top-left'], 'bottom-center');
      o.format = pick(raw.format, ['n', 'n/total', 'page-n', 'page-n-of-total'], 'n');
      o.start = int(raw.start, 0, 100000, 1);
      o.fontSize = int(raw.fontSize, 6, 36, 11);
      o.skipFirst = raw.skipFirst === true;
      o.color = pick(raw.color, Object.keys(COLORS), 'black');
      break;
    case 'watermark': {
      const text = String(raw.text ?? '').replace(/\s+/g, ' ').trim();
      if (!text) throw new ToolError('Tulis teks tanda airnya.');
      if (text.length > 60) throw new ToolError('Teks tanda air paling panjang 60 karakter.');
      if (!isLatin(text)) throw new ToolError('Tanda air hanya bisa memakai huruf Latin, angka dan tanda baca biasa (tanpa emoji).');
      o.text = text;
      o.fontSize = int(raw.fontSize, 12, 160, 56);
      o.opacity = int(raw.opacity, 5, 100, 25);
      o.angle = pick(Number(raw.angle), [0, 45, -45, 90], 45);
      o.color = pick(raw.color, Object.keys(COLORS), 'gray');
      o.layout = pick(raw.layout, ['center', 'tiled'], 'center');
      break;
    }
    case 'word2pdf':
      o.pageSize = pick(raw.pageSize, ['doc', 'A4', 'F4', 'Letter'], 'doc');
      break;
  }
  return o;
}

/* ---------- Pembantu ---------- */

// Ubah rentang ke indeks halaman (0-based) dan cek batasnya.
function pagesFromRanges(text, total) {
  const out = [];
  for (const [from, rawTo] of parseRanges(text)) {
    const to = rawTo === Infinity ? total : rawTo;
    if (from > total || to > total) {
      throw new ToolError(`PDF ini hanya punya ${total} halaman, jadi "${from}${rawTo !== from ? '-' + (rawTo === Infinity ? '' : rawTo) : ''}" tidak ada.`);
    }
    for (let p = from; p <= to; p++) out.push(p - 1);
  }
  return out;
}

export function detectImage(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  return null;
}

export function isPdf(bytes) {
  // "%PDF" boleh tidak tepat di awal; cukup cek 1 KB pertama.
  const head = String.fromCharCode(...bytes.subarray(0, 1024));
  return head.includes('%PDF');
}

async function openPdf(bytes, label = 'PDF') {
  if (!isPdf(bytes)) throw new ToolError(`${label} bukan file PDF.`);
  let doc;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if (e && e.name === 'EncryptedPDFError') {
      throw new ToolError(`${label} dikunci kata sandi, jadi tidak bisa diproses.`);
    }
    throw new ToolError(`${label} rusak atau tidak bisa dibaca.`);
  }
  if (!doc.getPageCount()) throw new ToolError(`${label} tidak punya halaman.`);
  return doc;
}

async function save(doc) {
  doc.setProducer('zxn-bot');
  doc.setCreator('zxn-bot');
  return doc.save({ objectsPerTick: Infinity });
}

async function copyInto(target, source, indices) {
  const pages = await target.copyPages(source, indices);
  for (const p of pages) target.addPage(p);
}

/* ---------- Alat ---------- */

async function images2pdf(files, o) {
  const list = o.order === 'reverse' ? [...files].reverse() : files;
  const doc = await PDFDocument.create();
  const margin = MARGINS[o.margin];
  for (const [i, f] of list.entries()) {
    const type = detectImage(f.bytes);
    if (!type) throw new ToolError(`File ke-${i + 1} bukan gambar JPG atau PNG.`);
    let img;
    try {
      img = type === 'jpg' ? await doc.embedJpg(f.bytes) : await doc.embedPng(f.bytes);
    } catch {
      throw new ToolError(`Gambar ke-${i + 1} rusak atau formatnya tidak didukung.`);
    }
    const iw = img.width, ih = img.height;
    const landscapeImg = iw > ih;

    let pw, ph;
    if (o.pageSize === 'fit') {
      // Halaman seukuran foto (96 dpi), ditambah margin.
      pw = iw * 0.75 + margin * 2;
      ph = ih * 0.75 + margin * 2;
    } else {
      [pw, ph] = PAGE_SIZES[o.pageSize];
      const landscape = o.orientation === 'landscape' || (o.orientation === 'auto' && landscapeImg);
      if (landscape) [pw, ph] = [ph, pw];
    }
    const page = doc.addPage([pw, ph]);
    const bw = pw - margin * 2, bh = ph - margin * 2;

    let w, h;
    if (o.pageSize === 'fit') {
      w = bw; h = bh;
    } else if (o.fit === 'original') {
      const s = Math.min(1, bw / (iw * 0.75), bh / (ih * 0.75));
      w = iw * 0.75 * s; h = ih * 0.75 * s;
    } else {
      const s = o.fit === 'cover' ? Math.max(bw / iw, bh / ih) : Math.min(bw / iw, bh / ih);
      w = iw * s; h = ih * s;
    }
    const x = margin + (bw - w) / 2, y = margin + (bh - h) / 2;
    if (o.fit === 'cover' && o.pageSize !== 'fit') {
      // Potong bagian yang keluar dari kotak.
      page.pushOperators(pushGraphicsState(), rectangle(margin, margin, bw, bh), clip(), endPath());
      page.drawImage(img, { x, y, width: w, height: h });
      page.pushOperators(popGraphicsState());
    } else {
      page.drawImage(img, { x, y, width: w, height: h });
    }
  }
  doc.setTitle(o.fileName);
  return [{ name: `${o.fileName}.pdf`, bytes: await save(doc) }];
}

async function merge(files, o) {
  const list = o.order === 'reverse' ? [...files].reverse() : files;
  const out = await PDFDocument.create();
  for (const [i, f] of list.entries()) {
    const src = await openPdf(f.bytes, `PDF ke-${i + 1}`);
    await copyInto(out, src, src.getPageIndices());
  }
  out.setTitle(o.fileName);
  return [{ name: `${o.fileName}.pdf`, bytes: await save(out) }];
}

async function split([f], o) {
  const src = await openPdf(f.bytes);
  const total = src.getPageCount();
  let groups;
  if (o.mode === 'every') {
    groups = [];
    for (let s = 0; s < total; s += o.every) {
      groups.push(Array.from({ length: Math.min(o.every, total - s) }, (_, k) => s + k));
    }
  } else if (o.mode === 'extract') {
    groups = [pagesFromRanges(o.pages, total)];
  } else {
    groups = parseRanges(o.pages).map(([from, to]) => pagesFromRanges(`${from}-${to === Infinity ? '' : to}`, total));
  }
  if (groups.length > MAX_OUTPUTS) {
    throw new ToolError(`Hasilnya jadi ${groups.length} file, paling banyak ${MAX_OUTPUTS}. Pakai kelompok halaman yang lebih besar.`);
  }
  const results = [];
  for (const g of groups) {
    const out = await PDFDocument.create();
    await copyInto(out, src, g);
    const first = g[0] + 1, last = g[g.length - 1] + 1;
    const suffix = o.mode === 'extract' ? '' : first === last ? `-hal-${first}` : `-hal-${first}-${last}`;
    results.push({ name: `${o.fileName}${suffix}.pdf`, bytes: await save(out) });
  }
  return results;
}

async function rotate([f], o) {
  const doc = await openPdf(f.bytes);
  const total = doc.getPageCount();
  let targets;
  if (o.scope === 'pages') targets = new Set(pagesFromRanges(o.pages, total));
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    const n = i + 1;
    const hit = o.scope === 'all' || (o.scope === 'odd' && n % 2 === 1) || (o.scope === 'even' && n % 2 === 0)
      || (o.scope === 'pages' && targets.has(i));
    if (hit) p.setRotation(degrees((p.getRotation().angle + o.angle) % 360));
  });
  return [{ name: `${o.fileName}.pdf`, bytes: await save(doc) }];
}

async function remove([f], o) {
  const src = await openPdf(f.bytes);
  const total = src.getPageCount();
  const drop = new Set(pagesFromRanges(o.pages, total));
  const keep = src.getPageIndices().filter((i) => !drop.has(i));
  if (!keep.length) throw new ToolError('Semua halaman akan terhapus. Sisakan paling sedikit satu halaman.');
  const out = await PDFDocument.create();
  await copyInto(out, src, keep);
  return [{ name: `${o.fileName}.pdf`, bytes: await save(out) }];
}

async function reorder([f], o) {
  const src = await openPdf(f.bytes);
  const total = src.getPageCount();
  const all = src.getPageIndices();
  let order;
  if (o.mode === 'reverse') order = [...all].reverse();
  else if (o.mode === 'oddEven') order = [...all.filter((i) => i % 2 === 0), ...all.filter((i) => i % 2 === 1)];
  else {
    order = pagesFromRanges(o.pages, total);
    // Halaman yang tidak disebut ditaruh di belakang, sesuai urutan aslinya.
    const seen = new Set(order);
    order = [...order, ...all.filter((i) => !seen.has(i))];
  }
  const out = await PDFDocument.create();
  await copyInto(out, src, order);
  return [{ name: `${o.fileName}.pdf`, bytes: await save(out) }];
}

function numberLabel(o, n, total) {
  const last = o.start + total - 1 - (o.skipFirst ? 1 : 0);
  switch (o.format) {
    case 'n/total': return `${n} / ${last}`;
    case 'page-n': return `Halaman ${n}`;
    case 'page-n-of-total': return `Halaman ${n} dari ${last}`;
    default: return String(n);
  }
}

// Kotak halaman yang terlihat, memperhitungkan rotasi halaman.
function viewBox(page) {
  const { x, y, width, height } = page.getCropBox ? page.getCropBox() : page.getMediaBox();
  return { x, y, width, height, rotation: ((page.getRotation().angle % 360) + 360) % 360 };
}

// Gambar teks pada posisi (vx, vy) dalam koordinat yang dilihat pembaca,
// lalu ubah ke koordinat halaman bila halaman diputar.
function drawUpright(page, text, { vx, vy, size, font, color, opacity = 1, angle = 0 }) {
  const b = viewBox(page);
  const r = b.rotation;
  let x, y;
  if (r === 90) { x = b.x + b.width - vy; y = b.y + vx; }
  else if (r === 180) { x = b.x + b.width - vx; y = b.y + b.height - vy; }
  else if (r === 270) { x = b.x + vy; y = b.y + b.height - vx; }
  else { x = b.x + vx; y = b.y + vy; }
  page.drawText(text, { x, y, size, font, color, opacity, rotate: degrees(angle + r) });
}

function viewSize(page) {
  const b = viewBox(page);
  return b.rotation % 180 ? { w: b.height, h: b.width } : { w: b.width, h: b.height };
}

async function numbers([f], o) {
  const doc = await openPdf(f.bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length;
  pages.forEach((page, i) => {
    if (o.skipFirst && i === 0) return;
    const n = o.start + i - (o.skipFirst ? 1 : 0);
    const label = numberLabel(o, n, total);
    const { w, h } = viewSize(page);
    const tw = font.widthOfTextAtSize(label, o.fontSize);
    const pad = Math.max(18, o.fontSize * 1.6);
    const [vert, horiz] = o.position.split('-');
    const vx = horiz === 'left' ? pad : horiz === 'right' ? w - pad - tw : (w - tw) / 2;
    const vy = vert === 'top' ? h - pad - o.fontSize * 0.7 : pad;
    drawUpright(page, label, { vx, vy, size: o.fontSize, font, color: COLORS[o.color] });
  });
  return [{ name: `${o.fileName}.pdf`, bytes: await save(doc) }];
}

async function watermark([f], o) {
  const doc = await openPdf(f.bytes);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const color = COLORS[o.color];
  const opacity = o.opacity / 100;
  const rad = (o.angle * Math.PI) / 180;
  for (const page of doc.getPages()) {
    const { w, h } = viewSize(page);
    // Ukuran huruf dikecilkan bila teksnya lebih lebar dari halaman.
    let size = o.fontSize;
    const fitWidth = o.layout === 'tiled' ? w * 0.45 : w * 0.85;
    const width = font.widthOfTextAtSize(o.text, size);
    if (width > fitWidth) size = Math.max(8, size * (fitWidth / width));
    const tw = font.widthOfTextAtSize(o.text, size);
    const th = size * 0.7;
    // Titik awal teks supaya pusatnya di (cx, cy) setelah diputar.
    const place = (cx, cy) => ({
      vx: cx - (tw / 2) * Math.cos(rad) + (th / 2) * Math.sin(rad),
      vy: cy - (tw / 2) * Math.sin(rad) - (th / 2) * Math.cos(rad),
    });
    const spots = [];
    if (o.layout === 'tiled') {
      const stepX = tw * Math.abs(Math.cos(rad)) + size * 3;
      const stepY = Math.max(size * 3, tw * Math.abs(Math.sin(rad)) + size * 2);
      for (let cy = stepY / 2; cy < h; cy += stepY) {
        for (let cx = stepX / 2; cx < w; cx += stepX) spots.push([cx, cy]);
      }
    } else {
      spots.push([w / 2, h / 2]);
    }
    for (const [cx, cy] of spots.slice(0, 200)) {
      drawUpright(page, o.text, { ...place(cx, cy), size, font, color, opacity, angle: o.angle });
    }
  }
  return [{ name: `${o.fileName}.pdf`, bytes: await save(doc) }];
}

async function word2pdf([file], o) {
  try {
    return [{ name: `${o.fileName}.pdf`, bytes: await docxToPdf(file.bytes, o) }];
  } catch (e) {
    if (e instanceof DocxError) throw new ToolError(e.message);
    throw e;
  }
}

const RUNNERS = { images2pdf, merge, split, rotate, remove, reorder, numbers, watermark, word2pdf };

export async function runTool(tool, files, options) {
  const def = TOOLS[tool];
  if (!def) throw new ToolError('Alat tidak dikenal.');
  if (files.length < def.min) {
    throw new ToolError(def.min === 1 ? 'Belum ada file.' : `Perlu paling sedikit ${def.min} file.`);
  }
  return RUNNERS[tool](files.slice(0, def.max), options);
}
