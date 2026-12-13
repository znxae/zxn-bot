// Membuat tangkapan layar Mini App dengan data contoh (tanpa Telegram sungguhan).
// Pakai: node scripts/preview.mjs  → folder preview/
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join } from 'node:path';

const root = new URL('../webapp/', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  try {
    const path = join(root, req.url.split(/[?#]/)[0] === '/' ? 'index.html' : req.url.split(/[?#]/)[0]);
    res.writeHead(200, { 'content-type': types[extname(path)] || 'text/plain' });
    res.end(await readFile(path));
  } catch {
    res.writeHead(404).end();
  }
}).listen(0);
const base = `http://localhost:${server.address().port}/`;

const themes = {
  light: { bg_color: '#ffffff', secondary_bg_color: '#f1f2f6', text_color: '#15171a', hint_color: '#8b8f97', button_color: '#2b8be6', button_text_color: '#ffffff', link_color: '#2b8be6' },
  dark: { bg_color: '#1c1c1e', secondary_bg_color: '#000000', section_bg_color: '#1c1c1e', text_color: '#ffffff', hint_color: '#8e8e93', button_color: '#3e88f7', button_text_color: '#ffffff', link_color: '#3e88f7' },
};

function mock(theme) {
  const state = {
    tzName: 'Asia/Makassar', tzOffset: 480, defaultTzName: 'Asia/Makassar', maxReminders: 10,
    reminders: [
      { id: 1, text: '🙏 Waktunya Sholat Subuh, {nama}', hour: 4, minute: 45, enabled: true },
      { id: 2, text: '⏰ Hai {nama}, jangan lupa minum obat 💊', hour: 7, minute: 0, enabled: true },
      { id: 3, text: 'Olahraga sore 30 menit', hour: 16, minute: 30, enabled: false },
      { id: 4, text: '📚 {hari} malam, baca buku sebelum tidur', hour: 21, minute: 0, enabled: true },
    ],
  };
  const quake = {
    enabled: true, minMag: 0,
    latest: [
      { time: 0, date: '13 Des 2026', clock: '09:12:44 WIB', mag: 5.6, depth: '10 km', region: 'Pusat gempa berada di laut 82 km BaratDaya Kab. Sumba Barat Daya', potential: 'Tidak berpotensi tsunami', felt: 'II-III Waikabubak, II Waingapu', shakemap: '' },
      { time: 0, date: '13 Des 2026', clock: '04:30:02 WIB', mag: 3.4, depth: '7 km', region: 'Pusat gempa berada di darat 5 km TimurLaut Kab. Garut', potential: '', felt: 'II Garut', shakemap: '' },
      { time: 0, date: '12 Des 2026', clock: '22:05:51 WIB', mag: 6.2, depth: '30 km', region: '112 km BaratDaya KEP-SANGIHE-SULUT', potential: 'Berpotensi tsunami, masyarakat dihimbau tetap waspada', felt: '', shakemap: '' },
      { time: 0, date: '12 Des 2026', clock: '15:47:19 WIB', mag: 4.3, depth: '96 km', region: '37 km BaratLaut SERAM BAGIANBARAT-MALUKU', potential: '', felt: '', shakemap: '' },
    ],
  };
  const vars = Object.entries(theme).map(([k, v]) => `--tg-theme-${k.replace(/_/g, '-')}:${v}`).join(';');
  document.addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('style', vars));
  const noop = () => {};
  window.Telegram = { WebApp: {
    initData: 'x', initDataUnsafe: { user: { id: 1, first_name: 'Iyan' } },
    ready: noop, expand: noop, setHeaderColor: noop, setBackgroundColor: noop,
    BackButton: { show: noop, hide: noop, onClick: noop },
    HapticFeedback: { notificationOccurred: noop, selectionChanged: noop },
    showAlert: (t) => console.log('alert', t), showConfirm: (t, cb) => cb(true),
    Serverless: { call: (name, input, cb) => setTimeout(() => {
      if (name === 'getQuake') return cb(null, JSON.parse(JSON.stringify(quake)));
      if (name === 'setQuake') { Object.assign(quake, input); return cb(null, { enabled: quake.enabled, minMag: quake.minMag }); }
      cb(null, JSON.parse(JSON.stringify(state)));
    }, 50) },
  } };
}

await mkdir('preview', { recursive: true });
const browser = await chromium.launch();
for (const [name, theme] of Object.entries(themes)) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'id-ID', timezoneId: 'Asia/Makassar' });
  page.on('console', (m) => console.log(`[${name}]`, m.text()));
  page.on('pageerror', (e) => { console.error(`[${name}] ERROR`, e.message); process.exitCode = 1; });
  await page.route('https://telegram.org/**', (r) => r.fulfill({ body: '', contentType: 'text/javascript' }));
  await page.addInitScript(mock, theme);
  await page.goto(base);
  await page.waitForSelector('#view-home:not([hidden])');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `preview/${name}-1-menu.png` });
  if (name === 'dark') {
    await page.evaluate(() => go('pdf'));
    await page.waitForTimeout(300);
    await page.screenshot({ path: `preview/${name}-6-pdf.png` });
    await page.evaluate(() => go('gempa'));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `preview/${name}-8-gempa.png`, fullPage: true });
    continue;
  }
  await page.click('[data-go=reminders]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `preview/${name}-2-pengingat.png` });
  await page.click('#add');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `preview/${name}-3-tambah.png` });
  await page.evaluate(() => { closeSheet(); openSheet(state.reminders[1]); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `preview/${name}-3b-ubah.png` });
  await page.evaluate(() => closeSheet());
  await page.evaluate(() => go('home'));
  await page.click('[data-go=settings]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `preview/${name}-4-negara.png` });
  await page.fill('#search', 'indo');
  await page.click('#countries .option');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `preview/${name}-5-zona.png` });
  await page.evaluate(() => go('pdf'));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `preview/${name}-6-pdf.png` });
  for (const tool of ['images2pdf', 'numbers', 'watermark', 'word2pdf']) {
    await page.evaluate((t) => openPdfTool(t), tool);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `preview/${name}-7-${tool}.png`, fullPage: true });
  }
  await page.evaluate(() => go('gempa'));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `preview/${name}-8-gempa.png`, fullPage: true });
}
await browser.close();
server.close();
