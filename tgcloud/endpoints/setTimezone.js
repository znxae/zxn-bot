// POST /api/setTimezone — ganti zona waktu ({ tzName, tzOffset }).
// Semua pengingat dihitung ulang supaya tetap berbunyi di jam lokal yang sama.
import { db } from 'sdk';
import { eq } from 'sdk/db';
import { dailyReminders } from '../schema.js';
import { requireUser, validateZone, saveSettings, nextRunAt, stateFor } from '../lib/daily.js';

export default async function (input, ctx) {
  const userId = requireUser(ctx);
  const settings = validateZone(input);
  await saveSettings(userId, settings);

  const rows = await db.select().from(dailyReminders).where(eq(dailyReminders.userId, userId)).all();
  for (const r of rows) {
    await db.update(dailyReminders)
      .set({ nextRun: nextRunAt(r.hour, r.minute, settings) })
      .where(eq(dailyReminders.id, r.id)).run();
  }
  return stateFor(userId, ctx);
}
