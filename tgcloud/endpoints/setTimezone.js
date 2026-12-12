// POST /api/setTimezone — ganti zona waktu ({ tzOffset } dalam menit dari UTC).
// Semua pengingat dihitung ulang supaya tetap berbunyi di jam lokal yang sama.
import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { dailyReminders } from '../schema.js';
import { requireUser, isValidTz, setTz, nextRunAt, stateFor } from '../lib/daily.js';

export default async function (input, ctx) {
  const userId = requireUser(ctx);
  if (!isValidTz(input.tzOffset)) {
    throw new EndpointError('Zona waktu tidak dikenal.', { code: 'BAD_TZ' });
  }
  await setTz(userId, input.tzOffset);

  const rows = await db.select().from(dailyReminders).where(eq(dailyReminders.userId, userId)).all();
  for (const r of rows) {
    await db.update(dailyReminders)
      .set({ nextRun: nextRunAt(r.hour, r.minute, input.tzOffset) })
      .where(eq(dailyReminders.id, r.id)).run();
  }
  return stateFor(userId);
}
