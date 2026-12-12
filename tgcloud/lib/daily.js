// lib/daily.js — logika pengingat harian yang dipakai endpoint dan task.

import { db, EndpointError } from 'sdk';
import { eq, and, asc } from 'sdk/db';
import { userSettings, dailyReminders } from '../schema.js';
import { ZONES } from './zones.js';

export const DEFAULT_SETTINGS = { tzName: 'Asia/Makassar', tzOffset: 480 }; // WITA
export const MAX_REMINDERS = 10;
export const MAX_TEXT = 500;
const DAY = 86400;
const ALL_ZONES = new Set(Object.values(ZONES).flat());

export function nowSec() {
  return Math.floor(Date.now() / 1000);
}

export function isValidZone(name) {
  return typeof name === 'string' && ALL_ZONES.has(name);
}

// Selisih zona dari UTC (menit) pada saat `sec`, memperhitungkan musim panas.
// null bila runtime tidak bisa menghitungnya.
export function zoneOffset(zone, sec) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(sec * 1000));
    const get = (type) => Number(parts.find((p) => p.type === type).value);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second')) / 1000;
    const offset = Math.round((asUtc - sec) / 60);
    return Number.isFinite(offset) ? offset : null;
  } catch {
    return null;
  }
}

function offsetFor(settings, sec) {
  return (settings.tzName && zoneOffset(settings.tzName, sec)) ?? settings.tzOffset;
}

// Waktu kirim berikutnya (detik unix) untuk jam:menit lokal pengguna, setelah `now`.
export function nextRunAt(hour, minute, settings, now = nowSec()) {
  const off = offsetFor(settings, now);
  const localNow = now + off * 60;
  let local = Math.floor(localNow / DAY) * DAY + hour * 3600 + minute * 60;
  if (local <= localNow) local += DAY;
  for (let i = 0; i < 3; i++) {
    let utc = local - offsetFor(settings, local - off * 60) * 60;
    utc = local - offsetFor(settings, utc) * 60;
    if (utc > now) return utc;
    local += DAY;
  }
  return local - off * 60 + DAY;
}

function intInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function validateReminder(input) {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text) throw new EndpointError('Isi pengingat tidak boleh kosong.', { code: 'NO_TEXT' });
  if (text.length > MAX_TEXT) {
    throw new EndpointError(`Isi pengingat paling panjang ${MAX_TEXT} karakter.`, { code: 'TEXT_TOO_LONG' });
  }
  if (!intInRange(input.hour, 0, 23) || !intInRange(input.minute, 0, 59)) {
    throw new EndpointError('Jam tidak valid.', { code: 'BAD_TIME' });
  }
  return { text, hour: input.hour, minute: input.minute, enabled: input.enabled !== false };
}

// Zona waktu dari Mini App: { tzName, tzOffset } — tzOffset dari perangkat, dipakai
// hanya bila server tidak bisa menghitung zona itu sendiri.
export function validateZone(input) {
  if (!isValidZone(input.tzName)) {
    throw new EndpointError('Zona waktu tidak dikenal.', { code: 'BAD_TZ' });
  }
  const tzOffset = zoneOffset(input.tzName, nowSec())
    ?? (intInRange(input.tzOffset, -720, 840) ? input.tzOffset : null);
  if (tzOffset === null) throw new EndpointError('Zona waktu tidak dikenal.', { code: 'BAD_TZ' });
  return { tzName: input.tzName, tzOffset };
}

export function requireUser(ctx) {
  const id = ctx?.initData?.user?.id;
  if (!Number.isInteger(id)) throw new EndpointError('Pengguna tidak dikenali.', { code: 'NO_USER' });
  return id;
}

export async function getSettings(userId) {
  const row = await db.select().from(userSettings).where(eq(userSettings.userId, userId)).get();
  return row ? { tzName: row.tzName, tzOffset: row.tzOffset } : null;
}

export async function saveSettings(userId, settings) {
  await db.insert(userSettings).values({ userId, ...settings })
    .onConflictDoUpdate({ target: userSettings.userId, set: settings }).run();
}

// Semua yang ditampilkan Mini App.
export async function stateFor(userId) {
  const settings = await getSettings(userId);
  const rows = await db.select().from(dailyReminders)
    .where(eq(dailyReminders.userId, userId))
    .orderBy(asc(dailyReminders.hour), asc(dailyReminders.minute), asc(dailyReminders.id))
    .all();
  return {
    tzName: settings?.tzName ?? null,
    tzOffset: settings?.tzOffset ?? null,
    defaultTzName: DEFAULT_SETTINGS.tzName,
    maxReminders: MAX_REMINDERS,
    reminders: rows.map((r) => ({
      id: r.id, text: r.text, hour: r.hour, minute: r.minute, enabled: r.enabled,
    })),
  };
}

export async function findOwned(userId, id) {
  if (!Number.isInteger(id)) throw new EndpointError('Pengingat tidak ditemukan.', { code: 'NOT_FOUND' });
  const row = await db.select().from(dailyReminders)
    .where(and(eq(dailyReminders.id, id), eq(dailyReminders.userId, userId))).get();
  if (!row) throw new EndpointError('Pengingat tidak ditemukan.', { code: 'NOT_FOUND' });
  return row;
}
