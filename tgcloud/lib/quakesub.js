// lib/quakesub.js — langganan notifikasi gempa untuk Mini App dan /gempa.
import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { quakeSubs } from '../schema.js';
import { MAG_LEVELS } from './quake.js';

export async function getQuakeSub(userId) {
  const row = await db.select().from(quakeSubs).where(eq(quakeSubs.userId, userId)).get();
  return row ? { enabled: row.enabled, minMag: row.minMag } : { enabled: false, minMag: 0 };
}

export async function setQuakeSub(userId, input) {
  const enabled = input.enabled === true;
  const minMag = Number(input.minMag ?? 0);
  if (!MAG_LEVELS.includes(minMag)) throw new EndpointError('Batas magnitudo tidak dikenal.', { code: 'BAD_MAG' });
  await db.insert(quakeSubs).values({ userId, enabled, minMag })
    .onConflictDoUpdate({ target: quakeSubs.userId, set: { enabled, minMag } }).run();
  return { enabled, minMag };
}
