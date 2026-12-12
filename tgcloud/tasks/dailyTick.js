// tasks/dailyTick.js — dijalankan jadwal setiap menit (lihat tgcloud.jsonc).
// Mengirim pengingat harian yang sudah waktunya, lalu menjadwalkan besok.

import { db, api, BotApiError } from 'sdk';
import { eq, and, lte, asc } from 'sdk/db';
import { dailyReminders } from '../schema.js';
import { nowSec, nextRunAt, offsetFor, getSettings, DEFAULT_SETTINGS } from '../lib/daily.js';
import { renderMessage } from '../lib/message.js';

const BATCH = 50;
// Pengingat yang terlambat lebih dari ini (mis. layanan sempat berhenti) dilewati sampai besok.
const MAX_LATE = 30 * 60;

export default async function () {
  const now = nowSec();
  const due = await db.select().from(dailyReminders)
    .where(and(eq(dailyReminders.enabled, true), lte(dailyReminders.nextRun, now)))
    .orderBy(asc(dailyReminders.nextRun))
    .limit(BATCH)
    .all();

  const settingsCache = new Map();
  for (const r of due) {
    if (!settingsCache.has(r.userId)) {
      settingsCache.set(r.userId, (await getSettings(r.userId)) ?? DEFAULT_SETTINGS);
    }
    // Majukan dulu jadwalnya ke hari berikutnya (ikut musim panas bila ada),
    // supaya pengingat tidak terkirim dua kali.
    const next = nextRunAt(r.hour, r.minute, settingsCache.get(r.userId), now);
    await db.update(dailyReminders).set({ nextRun: next }).where(eq(dailyReminders.id, r.id)).run();

    if (now - r.nextRun > MAX_LATE) continue;

    const settings = settingsCache.get(r.userId);
    const text = renderMessage(r.text, {
      name: settings.firstName, hour: r.hour, minute: r.minute,
      localSec: now + offsetFor(settings, now) * 60,
    });
    try {
      await api.sendMessage({ chat_id: r.userId, text });
    } catch (e) {
      if (e instanceof BotApiError && e.code === 403) {
        // Pengguna memblokir bot atau belum pernah memulai chat: matikan pengingatnya.
        await db.update(dailyReminders).set({ enabled: false }).where(eq(dailyReminders.id, r.id)).run();
      } else {
        console.error('gagal kirim pengingat harian', r.id, e);
      }
    }
  }
}
