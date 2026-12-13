// lib/docx.js — ubah dokumen Word (.docx) jadi PDF, tanpa layanan luar.
//
// File .docx adalah zip berisi XML. Modul ini membaca teks, gaya (tebal, miring,
// garis bawah, coret, ukuran, warna, jenis huruf), paragraf (rata, indentasi,
// spasi), judul, daftar bernomor dan berpoin, tabel (lebar kolom, gabung sel,
// garis, warna sel), gambar JPG/PNG, pemisah halaman, dan ukuran kertas serta
// margin dokumen. Tata letaknya dihitung sendiri, jadi hasilnya mirip tetapi
// tidak selalu sama persis dengan Word.
//
// Belum didukung: header/footer, catatan kaki, kotak teks dan bentuk, gambar
// selain JPG/PNG, kolom koran, dan huruf non-Latin (PDF memakai huruf standar
// Helvetica, Times dan Courier).

import { unzipSync, strFromU8 } from './vendor/fflate.js';
import { PDFDocument, StandardFonts, rgb } from './pdf.js';

export class DocxError extends Error {}

const PAGE_SIZES = { A4: [595.28, 841.89], Letter: [612, 792], F4: [609.45, 935.43] };
const MAX_UNZIPPED = 150 * 1024 * 1024;
const MAX_PAGES = 1000;

/* ---------- XML ---------- */

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
function decode(s) {
  return s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[e] ?? m;
  });
}

// Pengurai XML kecil: node = { n: nama, a: atribut, c: anak (node atau teks) }.
export function parseXml(xml) {
  const root = { n: '#root', a: {}, c: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s>/]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.c.push(m[1]);
    else if (m[2] !== undefined) {
      if (stack.length > 1) stack.pop();
    } else if (m[3] !== undefined) {
      const a = {};
      const ar = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let am;
      while ((am = ar.exec(m[4]))) a[am[1]] = decode(am[2] ?? am[3]);
      const node = { n: m[3], a, c: [] };
      top.c.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined) {
      top.c.push(decode(m[6]));
    }
  }
  return root;
}

const kids = (node, name) => (node ? node.c.filter((k) => typeof k !== 'string' && (!name || k.n === name)) : []);
const kid = (node, name) => (node ? node.c.find((k) => typeof k !== 'string' && k.n === name) : undefined);
function find(node, name) {
  if (!node || typeof node === 'string') return undefined;
  for (const k of node.c) {
    if (typeof k === 'string') continue;
    if (k.n === name) return k;
    const f = find(k, name);
    if (f) return f;
  }
  return undefined;
}
const val = (node, name = 'w:val') => node?.a[name];
const num = (v, def = 0) => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : def;
};
// <w:b/>, <w:b w:val="true"/> → true; <w:b w:val="0"/> → false.
const onOff = (node) => !['0', 'false', 'off', 'none'].includes(String(val(node) ?? 'true').toLowerCase());
const twip = (v) => num(v) / 20;

/* ---------- Gaya ---------- */

function applyRPr(t, rPr) {
  if (!rPr) return t;
  for (const k of kids(rPr)) {
    switch (k.n) {
      case 'w:b': t.bold = onOff(k); break;
      case 'w:i': t.italic = onOff(k); break;
      case 'w:strike': case 'w:dstrike': t.strike = onOff(k); break;
      case 'w:caps': t.caps = onOff(k); break;
      case 'w:vanish': t.hidden = onOff(k); break;
      case 'w:u': t.underline = val(k) !== 'none' && val(k) !== undefined ? true : val(k) === undefined; break;
      case 'w:sz': t.size = num(val(k), 22) / 2; break;
      case 'w:color': if (val(k) && val(k) !== 'auto') t.color = val(k); break;
      case 'w:highlight': t.highlight = val(k) && val(k) !== 'none' ? val(k) : undefined; break;
      case 'w:shd': if (val(k, 'w:fill') && val(k, 'w:fill') !== 'auto') t.highlight = val(k, 'w:fill'); break;
      case 'w:vertAlign': t.vert = val(k); break;
      case 'w:rFonts': {
        const f = k.a['w:ascii'] || k.a['w:hAnsi'];
        if (f) t.font = f;
        else if (k.a['w:asciiTheme']) t.font = '';
        break;
      }
      default:
    }
  }
  return t;
}

function applyPPr(t, pPr) {
  if (!pPr) return t;
  for (const k of kids(pPr)) {
    switch (k.n) {
      case 'w:jc': t.align = val(k); break;
      case 'w:spacing':
        if (k.a['w:before'] !== undefined) t.before = twip(k.a['w:before']);
        if (k.a['w:after'] !== undefined) t.after = twip(k.a['w:after']);
        if (k.a['w:beforeAutospacing'] && onOff({ a: { 'w:val': k.a['w:beforeAutospacing'] } })) t.before = 14;
        if (k.a['w:afterAutospacing'] && onOff({ a: { 'w:val': k.a['w:afterAutospacing'] } })) t.after = 14;
        if (k.a['w:line'] !== undefined) {
          const rule = k.a['w:lineRule'] || 'auto';
          t.line = rule === 'auto' ? { mult: num(k.a['w:line'], 240) / 240 } : { [rule === 'exact' ? 'exact' : 'atLeast']: twip(k.a['w:line']) };
        }
        break;
      case 'w:ind': {
        const left = k.a['w:left'] ?? k.a['w:start'];
        const right = k.a['w:right'] ?? k.a['w:end'];
        if (left !== undefined) t.left = twip(left);
        if (right !== undefined) t.right = twip(right);
        if (k.a['w:hanging'] !== undefined) t.first = -twip(k.a['w:hanging']);
        else if (k.a['w:firstLine'] !== undefined) t.first = twip(k.a['w:firstLine']);
        break;
      }
      case 'w:numPr': {
        const id = val(kid(k, 'w:numId'));
        const lvl = val(kid(k, 'w:ilvl'));
        if (id !== undefined) t.numId = id;
        if (lvl !== undefined) t.ilvl = num(lvl);
        break;
      }
      case 'w:pageBreakBefore': t.pageBreakBefore = onOff(k); break;
      case 'w:tabs': {
        const tabs = new Map((t.tabs || []).map((x) => [x.pos, x]));
        for (const tab of kids(k, 'w:tab')) {
          const pos = twip(tab.a['w:pos']);
          if (val(tab) === 'clear') tabs.delete(pos);
          else tabs.set(pos, { pos, type: val(tab) || 'left', leader: tab.a['w:leader'] });
        }
        t.tabs = [...tabs.values()].sort((a, b) => a.pos - b.pos);
        break;
      }
      case 'w:shd': if (val(k, 'w:fill') && val(k, 'w:fill') !== 'auto') t.shade = val(k, 'w:fill'); break;
      default:
    }
  }
  return t;
}

class Styles {
  constructor(root) {
    this.byId = new Map();
    this.rDef = { size: 10 }; // bawaan Word bila dokumen tidak menyebut ukuran
    this.pDef = {};
    this.defaultPara = null;
    this.defaultTable = null;
    const styles = kid(root, 'w:styles');
    const defaults = kid(styles, 'w:docDefaults');
    applyRPr(this.rDef, kid(kid(defaults, 'w:rPrDefault'), 'w:rPr'));
    applyPPr(this.pDef, kid(kid(defaults, 'w:pPrDefault'), 'w:pPr'));
    for (const s of kids(styles, 'w:style')) {
      const id = s.a['w:styleId'];
      const type = s.a['w:type'];
      this.byId.set(id, {
        type, basedOn: val(kid(s, 'w:basedOn')), pPr: kid(s, 'w:pPr'), rPr: kid(s, 'w:rPr'), tblPr: kid(s, 'w:tblPr'),
      });
      if (onOff({ a: { 'w:val': s.a['w:default'] ?? '0' } })) {
        if (type === 'paragraph') this.defaultPara = id;
        if (type === 'table') this.defaultTable = id;
      }
    }
  }

  chain(id) {
    const out = [];
    const seen = new Set();
    while (id && this.byId.has(id) && !seen.has(id)) {
      seen.add(id);
      const s = this.byId.get(id);
      out.unshift(s);
      id = s.basedOn;
    }
    return out;
  }

  para(styleId) {
    const p = { ...this.pDef };
    const r = { ...this.rDef };
    for (const s of this.chain(styleId || this.defaultPara)) {
      applyPPr(p, s.pPr);
      applyRPr(r, s.rPr);
    }
    return { p, r };
  }

  charStyle(t, styleId) {
    for (const s of this.chain(styleId)) applyRPr(t, s.rPr);
    return t;
  }

  tableBorders(styleId) {
    for (const s of this.chain(styleId || this.defaultTable).reverse()) {
      const b = kid(s.tblPr, 'w:tblBorders');
      if (b) return b;
    }
    return undefined;
  }
}

/* ---------- Penomoran ---------- */

function roman(n) {
  const map = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let s = '';
  for (const [v, r] of map) while (n >= v) { s += r; n -= v; }
  return s;
}
function letters(n) {
  let s = '';
  while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); }
  return s;
}
function formatNumber(n, fmt) {
  switch (fmt) {
    case 'lowerLetter': return letters(n);
    case 'upperLetter': return letters(n).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'decimalZero': return n < 10 ? `0${n}` : String(n);
    case 'none': return '';
    default: return String(n);
  }
}

class Numbering {
  constructor(root) {
    this.abstract = new Map();
    this.nums = new Map();
    this.counters = new Map();
    const numbering = kid(root, 'w:numbering');
    for (const a of kids(numbering, 'w:abstractNum')) {
      const levels = [];
      for (const l of kids(a, 'w:lvl')) {
        levels[num(l.a['w:ilvl'])] = {
          fmt: val(kid(l, 'w:numFmt')) || 'decimal',
          text: val(kid(l, 'w:lvlText')) ?? '',
          start: num(val(kid(l, 'w:start')), 1),
          pPr: kid(l, 'w:pPr'),
          rPr: kid(l, 'w:rPr'),
        };
      }
      this.abstract.set(a.a['w:abstractNumId'], levels);
    }
    for (const n of kids(numbering, 'w:num')) {
      const overrides = new Map();
      for (const o of kids(n, 'w:lvlOverride')) {
        const so = kid(o, 'w:startOverride');
        if (so) overrides.set(num(o.a['w:ilvl']), num(val(so), 1));
      }
      this.nums.set(n.a['w:numId'], { abs: val(kid(n, 'w:abstractNumId')), overrides });
    }
  }

  level(numId, ilvl) {
    const n = this.nums.get(numId);
    if (!n) return null;
    const levels = this.abstract.get(n.abs);
    return levels?.[ilvl] ?? null;
  }

  // Label berikutnya untuk paragraf daftar, mis. "1.", "a)", "•".
  next(numId, ilvl) {
    const n = this.nums.get(numId);
    const levels = n && this.abstract.get(n.abs);
    if (!levels || !levels[ilvl]) return null;
    const key = `${numId}`;
    let c = this.counters.get(key);
    if (!c) { c = []; this.counters.set(key, c); }
    const startOf = (l) => n.overrides.get(l) ?? levels[l]?.start ?? 1;
    c[ilvl] = c[ilvl] === undefined ? startOf(ilvl) : c[ilvl] + 1;
    for (let l = ilvl + 1; l < c.length; l++) c[l] = undefined;
    const lv = levels[ilvl];
    if (lv.fmt === 'bullet') return bulletChar(lv.text);
    return lv.text.replace(/%(\d)/g, (m, d) => {
      const l = Number(d) - 1;
      const v = c[l] ?? startOf(l);
      return formatNumber(v, levels[l]?.fmt ?? 'decimal');
    });
  }
}

function bulletChar(text) {
  const ch = [...(text || '')][0] || '•';
  if (ch === 'o' || ch === '◦') return 'o';
  if (ch === '-' || ch === '–' || ch === '—') return '–';
  if ('•●▪■'.includes(ch)) return '•';
  return '•'; // simbol Wingdings/Symbol dan lainnya
}

/* ---------- Huruf ---------- */

const SERIF = /times|georgia|garamond|cambria|book antiqua|palatino|serif|bookman|century|constantia|minion|baskerville/i;
const MONO = /courier|consolas|mono|lucida console|menlo/i;

class Fonts {
  constructor(doc) {
    this.doc = doc;
    this.cache = new Map();
    this.ok = new Map();
    this.bad = 0;
    this.total = 0;
  }

  async get(name, bold, italic) {
    const fam = MONO.test(name || '') ? 'Courier' : SERIF.test(name || '') ? 'Times' : 'Helvetica';
    const key = `${fam}${bold ? 'B' : ''}${italic ? 'I' : ''}`;
    if (!this.cache.has(key)) {
      const names = {
        Helvetica: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
        Times: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
        Courier: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
      }[fam];
      this.cache.set(key, await this.doc.embedFont(StandardFonts[names[(bold ? 1 : 0) + (italic ? 2 : 0)]]));
    }
    return this.cache.get(key);
  }

  // Ganti huruf yang tidak ada di huruf standar PDF (WinAnsi).
  clean(text, font) {
    let out = '';
    for (const ch of text) {
      let ok = this.ok.get(ch);
      if (ok === undefined) {
        try { font.widthOfTextAtSize(ch, 10); ok = true; } catch { ok = false; }
        this.ok.set(ch, ok);
      }
      if (/\p{L}/u.test(ch)) this.total++;
      if (ok) { out += ch; continue; }
      const sub = SUBST[ch];
      if (sub !== undefined) { out += sub; continue; }
      if (/[​-‏︀-️⁠﻿­]/.test(ch)) continue;
      if (/\p{L}/u.test(ch)) this.bad++;
      out += '?';
    }
    return out;
  }
}

const SUBST = {
  '‐': '-', '‑': '-', '‒': '-', '―': '—', '−': '-', '⁃': '-',
  '′': "'", '″': '"', '→': '->', '←': '<-', '↔': '<->', '⇒': '=>',
  '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '√': 'V', '∞': 'oo',
  '●': '•', '▪': '•', '■': '•', '◦': 'o', '○': 'o', '‣': '•', '⁃ ': '-',
  '✓': 'v', '✔': 'v', '✗': 'x', '✘': 'x', '☐': '[ ]', '☑': '[v]', '☒': '[x]',
  ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ',
  '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '№': 'No.',
};

function hexColor(hex) {
  const m = /^([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return rgb(0, 0, 0);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
const HIGHLIGHT = {
  yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000',
  darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000',
  darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0', black: '000000', white: 'FFFFFF',
};

/* ---------- Pengubah ---------- */

class Converter {
  constructor(zip, options) {
    this.zip = zip;
    this.options = options;
    const xml = (path) => (zip[path] ? parseXml(strFromU8(zip[path])) : null);
    this.document = xml('word/document.xml');
    this.styles = new Styles(xml('word/styles.xml') || { c: [] });
    this.numbering = new Numbering(xml('word/numbering.xml') || { c: [] });
    this.rels = new Map();
    const rels = xml('word/_rels/document.xml.rels');
    for (const r of kids(kid(rels, 'Relationships'), 'Relationship')) {
      if (r.a.TargetMode === 'External') continue;
      let target = r.a.Target || '';
      target = target.startsWith('/') ? target.slice(1) : `word/${target}`;
      this.rels.set(r.a.Id, target.replace(/\/\.\//g, '/'));
    }
    this.images = new Map();
  }

  async convert() {
    this.doc = await PDFDocument.create();
    this.fonts = new Fonts(this.doc);
    const body = kid(kid(this.document, 'w:document'), 'w:body');
    if (!body) throw new DocxError('Isi dokumen Word tidak ditemukan.');
    this.setupPage(kid(body, 'w:sectPr'));
    const units = await this.blocks(kids(body), this.contentW);
    this.newPage();
    for (const u of units) await this.place(u);
    if (this.fonts.total > 20 && this.fonts.bad / this.fonts.total > 0.3) {
      throw new DocxError('Dokumen ini banyak memakai huruf non-Latin (mis. Arab, Cina, Jepang), yang belum bisa ditampilkan di PDF hasil bot ini.');
    }
    this.doc.setTitle(this.options.fileName || 'dokumen');
    this.doc.setProducer('zxn-bot');
    return this.doc.save({ objectsPerTick: Infinity });
  }

  setupPage(sectPr) {
    const sz = kid(sectPr, 'w:pgSz');
    const mar = kid(sectPr, 'w:pgMar');
    let w = sz ? twip(sz.a['w:w']) : 595.28;
    let h = sz ? twip(sz.a['w:h']) : 841.89;
    if (!(w > 100 && h > 100)) [w, h] = [595.28, 841.89];
    const landscape = sz?.a['w:orient'] === 'landscape' || w > h;
    const forced = PAGE_SIZES[this.options.pageSize];
    if (forced) [w, h] = landscape ? [forced[1], forced[0]] : forced;
    this.pageW = w;
    this.pageH = h;
    const m = (k, d) => Math.max(0, Math.min(mar ? twip(mar.a[k] ?? d * 20) : d, (k === 'w:top' || k === 'w:bottom' ? h : w) / 3));
    this.mTop = Math.max(m('w:top', 72), 18);
    this.mBottom = Math.max(m('w:bottom', 72), 18);
    this.mLeft = m('w:left', 72);
    this.mRight = m('w:right', 72);
    this.contentW = Math.max(100, w - this.mLeft - this.mRight);
    this.contentH = h - this.mTop - this.mBottom;
  }

  newPage() {
    if (this.doc.getPageCount() >= MAX_PAGES) throw new DocxError(`Dokumen ini lebih dari ${MAX_PAGES} halaman.`);
    this.page = this.doc.addPage([this.pageW, this.pageH]);
    this.y = this.mTop;
    this.fresh = true;
  }

  async place(u) {
    if (u.pageBreak) {
      if (!this.fresh) this.newPage();
      return;
    }
    if (u.space !== undefined) {
      if (!this.fresh) this.y += u.space;
      return;
    }
    if (!u.draw) return;
    const room = this.pageH - this.mBottom - this.y;
    if (u.h > room + 0.5) {
      // Baris tabel yang tidak muat dipotong ke halaman berikutnya, seperti di Word.
      const parts = u.split && room > 24 ? u.split(room) : null;
      if (parts) {
        await parts[0].draw(this.page, this.mLeft, this.y);
        this.newPage();
        await this.place(parts[1]);
        return;
      }
      if (!this.fresh) {
        this.newPage();
        await this.place(u);
        return;
      }
    }
    await u.draw(this.page, this.mLeft, this.y);
    this.y += u.h;
    this.fresh = false;
  }

  /* ----- Blok: paragraf dan tabel ----- */

  async blocks(nodes, width) {
    const out = [];
    for (const n of nodes) {
      if (n.n === 'w:p') out.push(...await this.paragraph(n, width));
      else if (n.n === 'w:tbl') out.push(...await this.table(n, width));
      else if (n.n === 'w:sdt') out.push(...await this.blocks(kids(kid(n, 'w:sdtContent')), width));
      else if (n.n === 'w:customXml' || n.n === 'w:ins') out.push(...await this.blocks(kids(n), width));
    }
    return out;
  }

  async paragraph(p, width) {
    const pPr = kid(p, 'w:pPr');
    const { p: props, r: baseR } = this.styles.para(val(kid(pPr, 'w:pStyle')));
    // Penomoran dari gaya atau langsung di paragraf.
    const direct = applyPPr({}, pPr);
    const numId = direct.numId ?? props.numId;
    const ilvl = direct.ilvl ?? props.ilvl ?? 0;
    let label = null;
    let labelR = null;
    if (numId && numId !== '0') {
      const lv = this.numbering.level(numId, ilvl);
      if (lv) {
        applyPPr(props, lv.pPr);
        label = this.numbering.next(numId, ilvl);
        labelR = applyRPr({ ...baseR }, lv.rPr);
        applyRPr(labelR, kid(pPr, 'w:rPr'));
      }
    }
    applyPPr(props, pPr);
    delete props.numId;

    const atoms = [];
    const out = [];
    if (props.pageBreakBefore) out.push({ pageBreak: true });
    await this.inline(kids(p), baseR, atoms, { field: 0 });

    const markR = applyRPr({ ...baseR }, kid(pPr, 'w:rPr'));
    const left = props.left ?? 0;
    const right = props.right ?? 0;
    const first = props.first ?? 0;
    if (label) {
      const lfont = await this.fonts.get(labelR.font, labelR.bold, labelR.italic);
      atoms.unshift(
        { t: 'text', text: this.fonts.clean(label, lfont), font: lfont, s: { ...labelR, underline: false } },
        { t: 'tab', to: 0 },
      );
    }

    const tabs = (props.tabs || []).map((x) => ({ ...x, pos: x.pos - left }));
    const lines = await this.lines(atoms, width - left - right, first, markR, tabs);
    // Bagi paragraf di pemisah halaman.
    const before = props.before ?? 0;
    const after = props.after ?? 0;
    if (before > 0) out.push({ space: before });
    for (const line of lines) {
      if (line.pageBreak) { out.push({ pageBreak: true }); continue; }
      const h = this.lineHeight(line, props.line);
      const asc = line.asc + (h - (line.asc + line.desc)) * (props.line?.exact ? 0.5 : 0);
      out.push({
        h,
        draw: async (page, x, yTop) => {
          if (props.shade) {
            page.drawRectangle({ x: x + left, y: this.pageH - yTop - h, width: width - left - right, height: h, color: hexColor(props.shade) });
          }
          await this.drawLine(page, line, x + left, yTop + asc, width - left - right, props.align);
        },
      });
    }
    if (after > 0) out.push({ space: after });
    if (kid(pPr, 'w:sectPr') && val(kid(kid(pPr, 'w:sectPr'), 'w:type')) !== 'continuous') out.push({ pageBreak: true });
    return out;
  }

  lineHeight(line, rule) {
    const natural = line.asc + line.desc;
    if (rule?.exact) return rule.exact;
    if (rule?.atLeast) return Math.max(rule.atLeast, natural);
    const mult = rule?.mult ?? 1;
    // Gambar tidak ikut diperbesar oleh spasi baris.
    const text = line.textH ?? natural;
    return Math.max(natural, text * mult);
  }

  // Kumpulkan teks, tab, baris baru, gambar dari isi paragraf.
  async inline(nodes, baseR, atoms, st) {
    for (const n of nodes) {
      switch (n.n) {
        case 'w:r': await this.runNode(n, baseR, atoms, st); break;
        case 'w:hyperlink': case 'w:ins': case 'w:smartTag': case 'w:customXml': case 'w:moveTo':
        case 'w:fldSimple': case 'w:dir': case 'w:bdo':
          await this.inline(kids(n), baseR, atoms, st); break;
        case 'w:sdt': await this.inline(kids(kid(n, 'w:sdtContent')), baseR, atoms, st); break;
        case 'm:oMath': case 'm:oMathPara': {
          const text = mathText(n);
          if (text) await this.text(text, { ...baseR, italic: true }, atoms);
          break;
        }
        default:
      }
    }
  }

  async runNode(r, baseR, atoms, st) {
    const rPr = kid(r, 'w:rPr');
    const s = { ...baseR };
    this.styles.charStyle(s, val(kid(rPr, 'w:rStyle')));
    applyRPr(s, rPr);
    for (const k of kids(r)) {
      if (k.n === 'w:fldChar') {
        const t = val(k, 'w:fldCharType');
        if (t === 'begin') st.field = 1;
        else if (t === 'separate') st.field = 2;
        else if (t === 'end') st.field = 0;
        continue;
      }
      if (st.field === 1 || s.hidden) continue;
      switch (k.n) {
        case 'w:t': await this.text(k.c.filter((x) => typeof x === 'string').join(''), s, atoms); break;
        case 'w:tab': case 'w:ptab': atoms.push({ t: 'tab' }); break;
        case 'w:br':
          if (val(k, 'w:type') === 'page') atoms.push({ t: 'page' });
          else atoms.push({ t: 'br' });
          break;
        case 'w:cr': atoms.push({ t: 'br' }); break;
        case 'w:noBreakHyphen': await this.text('-', s, atoms); break;
        case 'w:sym': await this.text('•', s, atoms); break;
        case 'w:drawing': case 'w:pict': case 'w:object': {
          const img = await this.picture(k);
          if (img) atoms.push(img);
          break;
        }
        default:
      }
    }
  }

  async text(text, s, atoms) {
    if (!text) return;
    if (s.caps) text = text.toUpperCase();
    const font = await this.fonts.get(s.font, s.bold, s.italic);
    for (const part of text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        for (const ch of part) atoms.push(ch === '\t' ? { t: 'tab' } : ch === '\n' ? { t: 'br' } : { t: 'space', font, s });
      } else {
        atoms.push({ t: 'text', text: this.fonts.clean(part, font), font, s });
      }
    }
  }

  async picture(node) {
    const blip = find(node, 'a:blip');
    const vml = find(node, 'v:imagedata');
    const rid = blip?.a['r:embed'] || vml?.a['r:id'];
    if (!rid) return null;
    const path = this.rels.get(rid);
    const bytes = path && this.zip[path];
    if (!bytes) return null;
    let img = this.images.get(path);
    if (img === undefined) {
      img = null;
      try {
        if (bytes[0] === 0x89 && bytes[1] === 0x50) img = await this.doc.embedPng(bytes);
        else if (bytes[0] === 0xff && bytes[1] === 0xd8) img = await this.doc.embedJpg(bytes);
      } catch {
        img = null;
      }
      this.images.set(path, img);
    }
    if (!img) return null;
    let w;
    let h;
    const ext = find(node, 'wp:extent');
    if (ext) {
      w = num(ext.a.cx) / 12700;
      h = num(ext.a.cy) / 12700;
    } else {
      const style = find(node, 'v:shape')?.a.style || '';
      const len = (k) => {
        const m = new RegExp(`${k}:\\s*([\\d.]+)(pt|in|px|cm|mm)?`).exec(style);
        if (!m) return 0;
        return num(m[1]) * ({ pt: 1, in: 72, px: 0.75, cm: 28.3465, mm: 2.83465 }[m[2] || 'pt']);
      };
      w = len('width');
      h = len('height');
    }
    if (!(w > 0 && h > 0)) {
      w = img.width * 0.75;
      h = img.height * 0.75;
    }
    return { t: 'img', img, w, h, block: !!find(node, 'wp:anchor') };
  }

  /* ----- Susun baris ----- */

  async lines(atoms, width, first, markR, tabs = []) {
    width = Math.max(width, 20);
    const lines = [];
    const newLine = (indent) => ({ items: [], x: indent, start: indent, asc: 0, desc: 0, textH: 0, spaces: 0 });
    let line = newLine(first);
    const metrics = (s) => {
      const size = s.vert === 'superscript' || s.vert === 'subscript' ? s.size * 0.65 : s.size;
      return { size, asc: s.size * 0.9, desc: s.size * 0.27, h: s.size * 1.17 };
    };
    const grow = (asc, desc, textH) => {
      line.asc = Math.max(line.asc, asc);
      line.desc = Math.max(line.desc, desc);
      line.textH = Math.max(line.textH, textH);
    };
    let pending = null; // tab rata kanan/tengah yang menunggu teks sesudahnya
    const settle = () => {
      if (!pending) return;
      const { stop, type, index, startX, gap } = pending;
      pending = null;
      if (gap.line !== line) return;
      const segW = line.x - startX;
      let target = type === 'center' ? stop - segW / 2 : stop - segW;
      target = Math.max(gap.x, Math.min(target, width - segW));
      const shift = target - startX;
      if (shift <= 0) return;
      for (let i = index; i < line.items.length; i++) line.items[i].x += shift;
      gap.w += shift;
      line.x += shift;
    };
    const finish = (forced) => {
      settle();
      while (line.items.length && line.items[line.items.length - 1].t === 'space') {
        const sp = line.items.pop();
        line.x -= sp.w;
        line.spaces--;
      }
      if (!line.asc) {
        const m = metrics(markR);
        grow(m.asc, m.desc, m.h);
      }
      line.forced = forced;
      lines.push(line);
      line = newLine(0);
    };

    for (const a of atoms) {
      if (a.t === 'br') { finish(true); continue; }
      if (a.t === 'page') { finish(true); lines.push({ pageBreak: true }); continue; }
      if (a.t === 'tab') {
        settle();
        const stop = a.to === undefined ? tabs.find((x) => x.pos > line.x + 1 && x.type !== 'bar') : null;
        let to = a.to !== undefined && a.to > line.x + 2 ? a.to
          : stop ? (stop.type === 'right' || stop.type === 'end' || stop.type === 'center' || stop.type === 'decimal' ? line.x : stop.pos)
          : Math.floor((line.x + 1) / 36 + 1) * 36;
        if (to > width) {
          if (line.items.length) finish(false);
          to = Math.max(line.x, Math.min(to, width));
        }
        const gap = { t: 'gap', x: line.x, w: to - line.x, leader: stop?.leader, line };
        line.items.push(gap);
        line.x = to;
        if (stop && to === gap.x && stop.type !== 'left' && stop.type !== 'start' && stop.type !== 'num') {
          pending = { stop: Math.min(stop.pos, width), type: stop.type === 'center' ? 'center' : 'right', index: line.items.length, startX: line.x, gap };
        }
        continue;
      }
      if (a.t === 'img') {
        let { w, h } = a;
        const maxH = this.contentH * 0.95;
        if (w > width) { h *= width / w; w = width; }
        if (h > maxH) { w *= maxH / h; h = maxH; }
        if (line.x + w > width + 0.5 && line.items.length) finish(false);
        if (a.block && line.items.length) finish(false);
        line.items.push({ t: 'img', img: a.img, x: line.x, w, h });
        line.x += w;
        grow(h, 0, 0);
        if (a.block) finish(false);
        continue;
      }
      const m = metrics(a.s);
      if (a.t === 'space') {
        if (!line.items.length && line.x === line.start && lines.length && !lines[lines.length - 1].forced) continue;
        const w = a.font.widthOfTextAtSize(' ', m.size);
        line.items.push({ t: 'space', x: line.x, w, s: a.s, font: a.font, size: m.size });
        line.x += w;
        line.spaces++;
        grow(m.asc, m.desc, m.h);
        continue;
      }
      let text = a.text;
      let w = a.font.widthOfTextAtSize(text, m.size);
      if (line.x + w > width + 0.01 && line.items.some((i) => i.t !== 'space')) finish(false);
      // Kata lebih panjang dari baris: potong per huruf.
      while (line.x + w > width + 0.01 && text.length > 1) {
        let cut = text.length - 1;
        while (cut > 1 && line.x + a.font.widthOfTextAtSize(text.slice(0, cut), m.size) > width) cut--;
        const head = text.slice(0, cut);
        const hw = a.font.widthOfTextAtSize(head, m.size);
        line.items.push({ t: 'text', text: head, x: line.x, w: hw, s: a.s, font: a.font, size: m.size });
        line.x += hw;
        grow(m.asc, m.desc, m.h);
        finish(false);
        text = text.slice(cut);
        w = a.font.widthOfTextAtSize(text, m.size);
      }
      line.items.push({ t: 'text', text, x: line.x, w, s: a.s, font: a.font, size: m.size });
      line.x += w;
      grow(m.asc, m.desc, m.h);
    }
    finish(true);
    return lines;
  }

  async drawLine(page, line, x0, baseline, width, align) {
    let shift = 0;
    let extra = 0;
    const free = width - line.x;
    if (align === 'center') shift = free / 2;
    else if (align === 'right' || align === 'end') shift = free;
    else if ((align === 'both' || align === 'distribute') && !line.forced && line.spaces > 0 && free > 0) {
      // Rata kiri-kanan: hanya spasi setelah tab terakhir yang dilebarkan.
      extra = free / line.spaces;
    }
    const y = this.pageH - baseline;
    let added = 0;
    for (const it of line.items) {
      const x = x0 + shift + it.x + added;
      if (it.t === 'space') {
        if (it.s.underline || it.s.strike || it.s.highlight) this.decorate(page, it, x, y, it.w + extra);
        added += extra;
        continue;
      }
      if (it.t === 'gap') {
        if (it.leader && it.leader !== 'none' && it.w > 8) {
          const ref = line.items.find((i) => i.font) || null;
          if (ref) {
            const ch = it.leader === 'hyphen' ? '-' : it.leader === 'underscore' ? '_' : '.';
            const cw = ref.font.widthOfTextAtSize(ch, ref.size);
            const n = Math.floor((it.w - 4) / cw);
            if (n > 0) page.drawText(ch.repeat(n), { x: x + it.w - n * cw - 2, y, size: ref.size, font: ref.font, color: rgb(0, 0, 0) });
          }
        }
        continue;
      }
      if (it.t === 'img') {
        page.drawImage(it.img, { x, y, width: it.w, height: it.h });
        continue;
      }
      let ty = y;
      if (it.s.vert === 'superscript') ty += it.s.size * 0.33;
      else if (it.s.vert === 'subscript') ty -= it.s.size * 0.12;
      if (it.s.highlight) this.decorate(page, { ...it, s: { highlight: it.s.highlight } }, x, y, it.w);
      page.drawText(it.text, { x, y: ty, size: it.size, font: it.font, color: hexColor(it.s.color) });
      if (it.s.underline || it.s.strike) this.decorate(page, { ...it, s: { ...it.s, highlight: undefined } }, x, y, it.w);
    }
  }

  decorate(page, it, x, y, w) {
    const size = it.size ?? it.s.size ?? 11;
    const color = hexColor(it.s.color);
    if (it.s.highlight) {
      page.drawRectangle({ x, y: y - size * 0.25, width: w, height: size * 1.15, color: hexColor(HIGHLIGHT[it.s.highlight] || it.s.highlight) });
    }
    const thick = Math.max(0.5, size * 0.06);
    if (it.s.underline) page.drawLine({ start: { x, y: y - size * 0.13 }, end: { x: x + w, y: y - size * 0.13 }, thickness: thick, color });
    if (it.s.strike) page.drawLine({ start: { x, y: y + size * 0.28 }, end: { x: x + w, y: y + size * 0.28 }, thickness: thick, color });
  }

  /* ----- Tabel ----- */

  async table(tbl, width) {
    const tblPr = kid(tbl, 'w:tblPr');
    let cols = kids(kid(tbl, 'w:tblGrid'), 'w:gridCol').map((g) => twip(g.a['w:w']));
    const rows = kids(tbl, 'w:tr');
    const maxCells = Math.max(1, ...rows.map((r) => kids(r, 'w:tc').reduce((n, c) => n + num(val(kid(kid(c, 'w:tcPr'), 'w:gridSpan')), 1), 0)));
    if (!cols.length || cols.some((c) => !(c > 0))) cols = Array(maxCells).fill(width / maxCells);
    while (cols.length < maxCells) cols.push(cols[cols.length - 1]);
    const indent = Math.max(0, twip(kid(tblPr, 'w:tblInd')?.a['w:w']));
    const avail = Math.max(50, width - indent);
    const tblW = kid(tblPr, 'w:tblW');
    let total = cols.reduce((a, b) => a + b, 0);
    let target = total;
    if (tblW?.a['w:type'] === 'pct') target = avail * (num(tblW.a['w:w']) / 5000);
    if (target > avail || !(target > 0)) target = avail;
    if (Math.abs(target - total) > 0.5) cols = cols.map((c) => (c * target) / total);
    total = cols.reduce((a, b) => a + b, 0);
    const jc = val(kid(tblPr, 'w:jc'));
    const offset = indent + (jc === 'center' ? (avail - total) / 2 : jc === 'right' || jc === 'end' ? avail - total : 0);

    const borderNode = kid(tblPr, 'w:tblBorders') || this.styles.tableBorders(val(kid(tblPr, 'w:tblStyle')));
    const hasBorder = (side) => {
      const b = kid(borderNode, side);
      return !!b && !['none', 'nil'].includes(val(b));
    };
    const borders = { top: hasBorder('w:top'), bottom: hasBorder('w:bottom'), left: hasBorder('w:left') || hasBorder('w:start'),
      right: hasBorder('w:right') || hasBorder('w:end'), insideH: hasBorder('w:insideH'), insideV: hasBorder('w:insideV') };
    const pad = 5.4;

    const units = [];
    const merged = new Map(); // kolom → sel vMerge yang sedang dibuka
    for (const [ri, tr] of rows.entries()) {
      const trPr = kid(tr, 'w:trPr');
      const minH = twip(kid(trPr, 'w:trHeight')?.a['w:val']);
      const exactH = kid(trPr, 'w:trHeight')?.a['w:hRule'] === 'exact';
      let col = num(val(kid(trPr, 'w:gridBefore')));
      const cells = [];
      for (const tc of kids(tr, 'w:tc')) {
        const tcPr = kid(tc, 'w:tcPr');
        const span = Math.max(1, num(val(kid(tcPr, 'w:gridSpan')), 1));
        const w = cols.slice(col, col + span).reduce((a, b) => a + b, 0);
        const x = cols.slice(0, col).reduce((a, b) => a + b, 0);
        const vm = kid(tcPr, 'w:vMerge');
        const cont = vm && val(vm) !== 'restart';
        const shd = val(kid(tcPr, 'w:shd'), 'w:fill');
        const units2 = cont ? [] : await this.blocks(kids(tc), Math.max(10, w - pad * 2));
        const cell = { x, w, units: units2, h: 0, shade: shd && shd !== 'auto' ? shd : null, cont, vAlign: val(kid(tcPr, 'w:vAlign')) };
        cells.push(cell);
        for (let c = col; c < col + span; c++) {
          if (vm && !cont) merged.set(c, cell);
          else if (!vm) merged.delete(c);
        }
        col += span;
      }
      units.push(this.rowUnit(cells, { minH, exactH, first: ri === 0, last: ri === rows.length - 1, offset, total, borders, pad }));
    }
    return [...units, { space: 4 }];
  }
}

// Satu baris tabel sebagai unit tata letak; bisa dipotong bila lebih tinggi dari sisa halaman.
Converter.prototype.rowUnit = function rowUnit(cells, o) {
  const heightOf = (units) => {
    let h = 0;
    let firstUnit = true;
    for (const u of units) {
      if (u.space) { if (!firstUnit) h += u.space; continue; }
      if (u.h) { h += u.h; firstUnit = false; }
    }
    return h;
  };
  for (const c of cells) c.h = heightOf(c.units);
  let h = Math.max(o.minH || 0, ...cells.map((c) => c.h + 2));
  if (o.exactH && o.minH > 0) h = o.minH;
  const { borders, total, offset, pad } = o;
  return {
    h,
    split: (avail) => {
      if (o.exactH) return null;
      const head = [];
      const tail = [];
      let any = false;
      for (const c of cells) {
        let used = 1;
        let i = 0;
        let firstUnit = true;
        for (; i < c.units.length; i++) {
          const u = c.units[i];
          const uh = u.space ? (firstUnit ? 0 : u.space) : (u.h || 0);
          if (u.h && used + uh > avail - 1) break;
          used += uh;
          if (u.h) firstUnit = false;
        }
        if (i > 0 && c.units.slice(0, i).some((u) => u.h)) any = true;
        head.push({ ...c, units: c.units.slice(0, i) });
        tail.push({ ...c, units: c.units.slice(i), shade: c.shade });
      }
      if (!any) return null;
      return [
        this.rowUnit(head, { ...o, minH: 0, last: false, splitHead: true }),
        this.rowUnit(tail, { ...o, minH: 0, first: false, splitTail: true }),
      ];
    },
    draw: async (page, x0, yTop) => {
      const left = x0 + offset;
      const top = this.pageH - yTop;
      for (const c of cells) {
        if (c.shade) page.drawRectangle({ x: left + c.x, y: top - h, width: c.w, height: h, color: hexColor(c.shade) });
      }
      for (const c of cells) {
        let y = yTop + 1;
        if (c.vAlign === 'center') y += (h - c.h - 2) / 2;
        else if (c.vAlign === 'bottom') y += h - c.h - 2;
        let firstUnit = true;
        for (const u of c.units) {
          if (u.space) { if (!firstUnit) y += u.space; continue; }
          if (u.pageBreak) continue;
          await u.draw(page, left + c.x + pad, y);
          y += u.h;
          firstUnit = false;
        }
      }
      const line = (x1, y1, x2, y2) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.5, color: rgb(0, 0, 0) });
      const outer = borders.top || borders.bottom;
      if (o.first ? borders.top : o.splitTail ? outer : borders.insideH) line(left, top, left + total, top);
      if (o.last ? borders.bottom : o.splitHead ? outer : borders.insideH) line(left, top - h, left + total, top - h);
      for (const [i, c] of cells.entries()) {
        if (i === 0 ? borders.left : borders.insideV) line(left + c.x, top, left + c.x, top - h);
        if (i === cells.length - 1 && borders.right) line(left + c.x + c.w, top, left + c.x + c.w, top - h);
      }
    },
  };
};

function mathText(node) {
  let s = '';
  const walk = (n) => {
    for (const k of n.c) {
      if (typeof k === 'string') continue;
      if (k.n === 'm:t') s += k.c.filter((x) => typeof x === 'string').join('');
      else walk(k);
    }
  };
  walk(node);
  return s;
}

/* ---------- Pintu masuk ---------- */

export function isOleFile(bytes) {
  return bytes.length > 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
}

export async function docxToPdf(bytes, options = {}) {
  if (isOleFile(bytes)) {
    throw new DocxError('File ini dokumen Word lama (.doc) atau dikunci kata sandi. Buka di Word, simpan sebagai .docx tanpa kata sandi, lalu kirim lagi.');
  }
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new DocxError('File ini bukan dokumen Word .docx.');
  let zip;
  let total = 0;
  try {
    zip = unzipSync(bytes, {
      filter: (f) => {
        if (!/^word\/(document\.xml|styles\.xml|numbering\.xml|_rels\/document\.xml\.rels|media\/.+)$/.test(f.name)) return false;
        total += f.originalSize;
        if (total > MAX_UNZIPPED) throw new DocxError('Isi dokumen ini terlalu besar untuk diproses.');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof DocxError) throw e;
    throw new DocxError('File .docx ini rusak atau tidak bisa dibuka.');
  }
  if (!zip['word/document.xml']) throw new DocxError('File ini bukan dokumen Word .docx.');
  return new Converter(zip, options).convert();
}
