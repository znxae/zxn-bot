// POST /api/saveDaily — tambah ({ text, hour, minute, enabled })
// atau ubah ({ id, ... }) pengingat harian.
import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { dailyReminders } from '../schema.js';
import {
  requireUser, validateReminder, getTz, setTz, nextRunAt, stateFor, findOwned,
  DEFAULT_TZ, MAX_REMINDERS,
} from '../lib/daily.js';

export default async function (input, ctx) {
  const userId = requireUser(ctx);
  const data = validateReminder(input);

  let tz = await getTz(userId);
  if (tz === null) {
    tz = DEFAULT_TZ;
    await setTz(userId, tz);
  }
  const nextRun = nextRunAt(data.hour, data.minute, tz);

  if (input.id != null) {
    await findOwned(userId, input.id);
    await db.update(dailyReminders).set({ ...data, nextRun })
      .where(eq(dailyReminders.id, input.id)).run();
  } else {
    const count = await db.$count(dailyReminders, eq(dailyReminders.userId, userId));
    if (count >= MAX_REMINDERS) {
      throw new EndpointError(`Paling banyak ${MAX_REMINDERS} pengingat harian.`, { code: 'LIMIT' });
    }
    await db.insert(dailyReminders).values({ userId, ...data, nextRun }).run();
  }
  return stateFor(userId);
}
