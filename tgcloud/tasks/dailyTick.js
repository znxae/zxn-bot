// tasks/dailyTick.js — dijalankan jadwal setiap menit (lihat tgcloud.jsonc).
// Mengirim pengingat harian yang sudah waktunya, lalu menjadwalkan besok.

import { db, api, BotApiError } from 'sdk';
import { eq, and, lte, asc } from 'sdk/db';
import { dailyReminders } from '../schema.js';
import { nowSec } from '../lib/daily.js';

const BATCH = 50;
const DAY = 86400;
// Pengingat yang terlambat lebih dari ini (mis. layanan sempat berhenti) dilewati sampai besok.
const MAX_LATE = 30 * 60;

export default async function () {
  const now = nowSec();
  const due = await db.select().from(dailyReminders)
    .where(and(eq(dailyReminders.enabled, true), lte(dailyReminders.nextRun, now)))
    .orderBy(asc(dailyReminders.nextRun))
    .limit(BATCH)
    .all();

  for (const r of due) {
    // Majukan dulu jadwalnya, supaya pengingat tidak terkirim dua kali.
    let next = r.nextRun;
    while (next <= now) next += DAY;
    await db.update(dailyReminders).set({ nextRun: next }).where(eq(dailyReminders.id, r.id)).run();

    if (now - r.nextRun > MAX_LATE) continue;

    try {
      await api.sendMessage({ chat_id: r.userId, text: `⏰ Pengingat harian: ${r.text}` });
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
