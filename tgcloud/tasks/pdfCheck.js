// tasks/pdfCheck.js — uji singkat Alat PDF di cloud (dijalankan workflow deploy):
//   npx tgcloud run tasks/pdfCheck
import { PDFDocument } from '../lib/pdf.js';
import { runTool, validateOptions } from '../lib/pdftools.js';
import { zipSync, strToU8 } from '../lib/vendor/fflate.js';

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

  // Word ke PDF dengan dokumen .docx kecil buatan sendiri.
  const docx = makeDocx(hexBytes(JPEG_HEX));
  const [word] = await tool('word2pdf', [{ bytes: docx }], { pageSize: 'doc' });
  const wdoc = await PDFDocument.load(word.bytes);
  check(wdoc.getPageCount() === 2, `Word ke PDF: ${wdoc.getPageCount()} halaman`);
  check(Math.round(wdoc.getPage(0).getWidth()) === 609, 'Word ke PDF: ukuran kertas F4 dari dokumen');
  let badDoc = false;
  try { await tool('word2pdf', [{ bytes: hexBytes('d0cf11e0a1b11ae1') }], {}); } catch (e) { badDoc = /\.doc/.test(e.message); }
  check(badDoc, 'file .doc lama harus ditolak dengan pesan jelas');

  console.log(`Alat PDF OK: 9 alat diuji dalam ${Date.now() - t0} ms`);
}

// Dokumen Word kecil: judul, paragraf bergaya, daftar bernomor, tabel, gambar, pemisah halaman.
function makeDocx(jpeg) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  const p = (text, ppr = '', rpr = '') => `<w:p><w:pPr>${ppr}</w:pPr><w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const cell = (text) => `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${p(text)}</w:tc>`;
  const body = [
    p('Judul Uji', '<w:pStyle w:val="Heading1"/>'),
    `<w:p><w:r><w:t xml:space="preserve">Teks biasa, </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>tebal</w:t></w:r><w:r><w:rPr><w:i/><w:color w:val="C00000"/></w:rPr><w:t xml:space="preserve"> miring merah &amp; “kutip”</w:t></w:r></w:p>`,
    p('Butir satu', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
    p('Butir dua', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
    `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single"/><w:bottom w:val="single"/><w:insideH w:val="single"/><w:insideV w:val="single"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>${cell('A1')}${cell('B1')}</w:tr><w:tr>${cell('A2')}${cell('B2')}</w:tr></w:tbl>`,
    '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1270000" cy="952500"/><a:graphic><a:graphicData><a:blip r:embed="rId9"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>',
    '<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
    p('Halaman dua', '<w:jc w:val="center"/>'),
    '<w:sectPr><w:pgSz w:w="12189" w:h="18709"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>',
  ].join('');
  const styles = `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Heading1"><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style></w:styles>`;
  const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  const rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/foto.jpg"/></Relationships>';
  return zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'word/document.xml': strToU8(`<w:document ${W}><w:body>${body}</w:body></w:document>`),
    'word/styles.xml': strToU8(styles),
    'word/numbering.xml': strToU8(numbering),
    'word/_rels/document.xml.rels': strToU8(rels),
    'word/media/foto.jpg': jpeg,
  });
}
