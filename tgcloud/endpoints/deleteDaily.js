// POST /api/deleteDaily — hapus pengingat harian ({ id }).
import { db } from 'sdk';
import { eq } from 'sdk/db';
import { dailyReminders } from '../schema.js';
import { requireUser, stateFor, findOwned } from '../lib/daily.js';

export default async function (input, ctx) {
  const userId = requireUser(ctx);
  await findOwned(userId, input.id);
  await db.delete(dailyReminders).where(eq(dailyReminders.id, input.id)).run();
  return stateFor(userId, ctx);
}
