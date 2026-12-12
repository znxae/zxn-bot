// POST /api/saveDaily — tambah ({ text, hour, minute, enabled })
// atau ubah ({ id, ... }) pengingat harian.
import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { dailyReminders } from '../schema.js';
import {
  requireUser, validateReminder, getSettings, saveSettings, nextRunAt, stateFor, findOwned,
  DEFAULT_SETTINGS, MAX_REMINDERS,
} from '../lib/daily.js';

export default async function (input, ctx) {
  const userId = requireUser(ctx);
  const data = validateReminder(input);

  let settings = await getSettings(userId);
  if (!settings) {
    settings = DEFAULT_SETTINGS;
    await saveSettings(userId, settings);
  }
  const nextRun = nextRunAt(data.hour, data.minute, settings);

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
  return stateFor(userId, ctx);
}
