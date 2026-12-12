// tasks/pdfCheck.js — uji singkat Alat PDF di cloud (dijalankan workflow deploy):
//   npx tgcloud run tasks/pdfCheck
import { PDFDocument } from '../lib/pdf.js';
import { runTool, validateOptions } from '../lib/pdftools.js';

// Gambar JPEG kecil 16×12 untuk uji Foto ke PDF.
const JPEG_HEX = 'ffd8ffe000104a46494600010100000100010000ffdb0043000a07070807060a0808080b0a0a0b0e18100e0d0d0e1d15161118231f2524221f2221262b372f26293429212230413134393b3e3e3e252e4449433c48373d3e3bffdb0043010a0b0b0e0d0e1c10101c3b2822283b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3b3bffc0001108000c001003012200021101031101ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffc4001f0100030101010101010101010000000000000102030405060708090a0bffc400b51100020102040403040705040400010277000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9faffda000c03010002110311003f00e928a28afcc4fae3ffd9';
const hexBytes = (hex) => Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));

function check(cond, msg) {
  if (!cond) throw new Error(`pdfCheck gagal: ${msg}`);
}

async function pages(bytes) {
  return (await PDFDocument.load(bytes)).getPageCount();
}

async function tool(name, files, raw) {
  return runTool(name, files, validateOptions(name, raw));
}

export default async function () {
  const t0 = Date.now();
  const jpg = { bytes: hexBytes(JPEG_HEX) };
  const [photos] = await tool('images2pdf', [jpg, jpg, jpg], { pageSize: 'A4', fit: 'cover' });
  check(await pages(photos.bytes) === 3, 'foto ke PDF');
  const pdf = { bytes: photos.bytes };

  const [merged] = await tool('merge', [pdf, pdf], {});
  check(await pages(merged.bytes) === 6, 'gabung');
  const six = { bytes: merged.bytes };

  const parts = await tool('split', [six], { mode: 'ranges', pages: '1-2, 3-' });
  check(parts.length === 2 && await pages(parts[1].bytes) === 4, 'pisah');
  check((await tool('split', [six], { mode: 'every', every: 1 })).length === 6, 'pisah per halaman');

  const [rotated] = await tool('rotate', [six], { angle: 90, scope: 'odd' });
  const doc = await PDFDocument.load(rotated.bytes);
  check(doc.getPage(0).getRotation().angle === 90 && doc.getPage(1).getRotation().angle === 0, 'putar');

  const [removed] = await tool('remove', [six], { pages: '2, 4-5' });
  check(await pages(removed.bytes) === 3, 'hapus halaman');

  const [ordered] = await tool('reorder', [six], { mode: 'reverse' });
  check(await pages(ordered.bytes) === 6, 'urutkan');

  const [numbered] = await tool('numbers', [{ bytes: rotated.bytes }], { format: 'page-n-of-total' });
  const [marked] = await tool('watermark', [six], { text: 'RAHASIA', layout: 'tiled' });
  check(numbered.bytes.length > rotated.bytes.length && marked.bytes.length > six.bytes.length, 'nomor dan tanda air');

  let refused = false;
  try { await tool('remove', [six], { pages: '7' }); } catch { refused = true; }
  check(refused, 'halaman di luar batas harus ditolak');

  console.log(`Alat PDF OK: 8 alat diuji dalam ${Date.now() - t0} ms`);
}
