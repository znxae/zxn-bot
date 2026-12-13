// tasks/quakeTick.js — dijalankan jadwal setiap menit (lihat tgcloud.jsonc).
// Membaca data gempa BMKG dan mengirim gempa baru ke pelanggan notifikasi gempa.

import { db, api, kv, BotApiError } from 'sdk';
import { eq } from 'sdk/db';
import { quakeSubs } from '../schema.js';
import { fetchQuakes, matches, quakeText, mapsUrl } from '../lib/quake.js';

const SEEN_KEY = 'quake:seen';   // gempa yang sudah diproses
const FELT_KEY = 'quake:felt';   // gempa yang sudah dikirim ke pelanggan "semua yang dirasakan"
const KEEP_SEEN = 100;
// Gempa yang lebih lama dari ini tidak dikirim lagi (mis. setelah layanan berhenti).
const MAX_AGE = 3 * 3600;

export default async function () {
  const { quakes, errors } = await fetchQuakes();
  if (errors.length) console.warn('umpan BMKG gagal:', errors.join('; '));
  if (!quakes.length) return;

  const seen = await kv.get(SEEN_KEY);
  const keys = quakes.map((q) => q.key);
  if (!Array.isArray(seen)) {
    // Pertama kali jalan: catat yang sudah ada tanpa mengirim apa pun.
    await kv.set(SEEN_KEY, keys.slice(0, KEEP_SEEN));
    await kv.set(FELT_KEY, keys.slice(0, KEEP_SEEN));
    console.log('quakeTick: mulai mencatat', keys.length, 'gempa');
    return;
  }
  const felt = (await kv.get(FELT_KEY)) ?? [];
  const seenSet = new Set(seen);
  const feltSet = new Set(felt);
  const now = Math.floor(Date.now() / 1000);

  // Gempa baru, atau gempa lama yang baru kemudian dilaporkan dirasakan
  // (BMKG sering menambahkan daerah yang merasakan beberapa menit setelahnya).
  const jobs = [];
  for (const q of [...quakes].reverse()) { // terlama dulu
    const isNew = !seenSet.has(q.key);
    const newlyFelt = !feltSet.has(q.key) && matches(q, 0);
    if (!isNew && !newlyFelt) continue;
    if (now - q.time <= MAX_AGE) jobs.push({ q, isNew });
  }
  // Catat dulu supaya tidak terkirim dua kali bila pengiriman terputus.
  const merge = (list, add) => [...new Set([...add, ...list])].slice(0, KEEP_SEEN);
  await kv.set(SEEN_KEY, merge(seen, keys));
  await kv.set(FELT_KEY, merge(felt, quakes.filter((q) => matches(q, 0)).map((q) => q.key)));
  if (!jobs.length) return;

  const subs = await db.select().from(quakeSubs).where(eq(quakeSubs.enabled, true)).all();
  let sent = 0;
  for (const { q, isNew } of jobs) {
    for (const s of subs) {
      if (!matches(q, s.minMag)) continue;
      // Gempa lama yang baru dilaporkan dirasakan: hanya untuk "semua yang dirasakan",
      // pelanggan dengan batas magnitudo sudah diputuskan saat gempa pertama muncul.
      if (!isNew && s.minMag > 0) continue;
      if (await sendQuake(s.userId, q)) sent++;
    }
  }
  console.log(`quakeTick: ${jobs.length} gempa, ${sent} pesan terkirim`);
}

export async function sendQuake(chatId, q) {
  const url = mapsUrl(q);
  const reply_markup = url ? { inline_keyboard: [[{ text: '🗺️ Lihat di peta', url }]] } : undefined;
  const text = quakeText(q);
  try {
    if (q.shakemap) {
      try {
        await api.sendPhoto({ chat_id: chatId, photo: q.shakemap, caption: text, reply_markup });
        return true;
      } catch (e) {
        if (!(e instanceof BotApiError) || e.code === 403) throw e;
        // Peta guncangan gagal dimuat Telegram: kirim teks saja.
      }
    }
    await api.sendMessage({ chat_id: chatId, text, reply_markup, link_preview_options: { is_disabled: true } });
    return true;
  } catch (e) {
    if (e instanceof BotApiError && e.code === 403) {
      // Pengguna memblokir bot: hentikan langganannya.
      await db.update(quakeSubs).set({ enabled: false }).where(eq(quakeSubs.userId, chatId)).run();
      return false;
    }
    console.error('gagal kirim gempa', chatId, e);
    return false;
  }
}
