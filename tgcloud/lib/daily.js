// lib/daily.js — logika pengingat harian yang dipakai endpoint dan task.

import { db, EndpointError } from 'sdk';
import { eq, and, asc } from 'sdk/db';
import { userSettings, dailyReminders } from '../schema.js';

export const DEFAULT_TZ = 480; // WITA (UTC+8)
export const MAX_REMINDERS = 10;
export const MAX_TEXT = 500;
const DAY = 86400;

// Zona waktu yang bisa dipilih, dalam menit dari UTC.
export const TIMEZONES = [
  { offset: 420, label: 'WIB (UTC+7)' },
  { offset: 480, label: 'WITA (UTC+8)' },
  { offset: 540, label: 'WIT (UTC+9)' },
  ...[-720, -660, -600, -540, -480, -420, -360, -300, -240, -210, -180, -120, -60, 0,
    60, 120, 180, 210, 240, 270, 300, 330, 345, 360, 390, 600, 630, 660, 720, 780, 840]
    .map((offset) => ({ offset, label: `UTC${formatOffset(offset)}` })),
];

function formatOffset(offset) {
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${h}${m ? ':' + String(m).padStart(2, '0') : ''}`;
}

export function nowSec() {
  return Math.floor(Date.now() / 1000);
}

// Waktu kirim berikutnya (detik unix) untuk jam:menit lokal pada zona tzOffset.
export function nextRunAt(hour, minute, tzOffset, now = nowSec()) {
  const shift = tzOffset * 60;
  const localNow = now + shift;
  let local = Math.floor(localNow / DAY) * DAY + hour * 3600 + minute * 60;
  if (local <= localNow) local += DAY;
  return local - shift;
}

export function isValidTz(offset) {
  return TIMEZONES.some((tz) => tz.offset === offset);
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

export function requireUser(ctx) {
  const id = ctx?.initData?.user?.id;
  if (!Number.isInteger(id)) throw new EndpointError('Pengguna tidak dikenali.', { code: 'NO_USER' });
  return id;
}

export async function getTz(userId) {
  const row = await db.select().from(userSettings).where(eq(userSettings.userId, userId)).get();
  return row ? row.tzOffset : null;
}

export async function setTz(userId, tzOffset) {
  await db.insert(userSettings).values({ userId, tzOffset })
    .onConflictDoUpdate({ target: userSettings.userId, set: { tzOffset } }).run();
}

// Semua yang ditampilkan Mini App.
export async function stateFor(userId) {
  const tzOffset = await getTz(userId);
  const rows = await db.select().from(dailyReminders)
    .where(eq(dailyReminders.userId, userId))
    .orderBy(asc(dailyReminders.hour), asc(dailyReminders.minute), asc(dailyReminders.id))
    .all();
  return {
    tzOffset,
    defaultTz: DEFAULT_TZ,
    timezones: TIMEZONES,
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
