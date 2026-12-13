// tasks/selfTest.js — uji singkat setelah deploy (dijalankan workflow):
//   npx tgcloud run tasks/selfTest
// Memakai pengguna palsu id 1, lalu menghapus semua datanya lagi.

import { db } from 'sdk';
import { eq } from 'sdk/db';
import { userSettings, dailyReminders, quakeSubs } from '../schema.js';
import getDaily from '../endpoints/getDaily.js';
import saveDaily from '../endpoints/saveDaily.js';
import setTimezone from '../endpoints/setTimezone.js';
import deleteDaily from '../endpoints/deleteDaily.js';
import { nextRunAt, zoneOffset, nowSec } from '../lib/daily.js';
import { renderMessage } from '../lib/message.js';
import setQuake from '../endpoints/setQuake.js';
import { getQuakeSub } from '../lib/quakesub.js';
import { matches } from '../lib/quake.js';

const USER = 1;
const ctx = { initData: { user: { id: USER, first_name: 'Tes' } } };

function check(cond, msg) {
  if (!cond) throw new Error(`selfTest gagal: ${msg}`);
}

async function cleanup() {
  await db.delete(dailyReminders).where(eq(dailyReminders.userId, USER)).run();
  await db.delete(userSettings).where(eq(userSettings.userId, USER)).run();
  await db.delete(quakeSubs).where(eq(quakeSubs.userId, USER)).run();
}

export default async function () {
  await cleanup();
  try {
    let s = await getDaily({}, ctx);
    check(s.tzOffset === null && s.reminders.length === 0, 'awal tidak kosong');

    s = await saveDaily({ text: 'tes', hour: 7, minute: 30 }, ctx);
    check(s.tzOffset === 480 && s.reminders.length === 1, 'tambah');
    const id = s.reminders[0].id;

    s = await saveDaily({ id, text: 'tes 2', hour: 21, minute: 5, enabled: false }, ctx);
    check(s.reminders[0].text === 'tes 2' && s.reminders[0].enabled === false, 'ubah');

    s = await setTimezone({ tzName: 'Asia/Jakarta', tzOffset: 420 }, ctx);
    check(s.tzName === 'Asia/Jakarta' && s.tzOffset === 420, 'zona waktu');
    const row = await db.select().from(dailyReminders).where(eq(dailyReminders.id, id)).get();
    const expected = nextRunAt(21, 5, { tzName: 'Asia/Jakarta', tzOffset: 420 });
    check(Math.abs(row.nextRun - expected) < 120, 'hitung ulang jadwal');
    check((expected + 420 * 60) % 86400 === 21 * 3600 + 5 * 60, 'jam lokal Jakarta');

    let badTz = false;
    try { await setTimezone({ tzName: 'Mars/Olympus', tzOffset: 0 }, ctx); } catch { badTz = true; }
    check(badTz, 'zona tidak dikenal harus ditolak');

    let refused = false;
    try { await saveDaily({ text: '', hour: 7, minute: 0 }, ctx); } catch { refused = true; }
    check(refused, 'teks kosong harus ditolak');

    const settingsRow = await db.select().from(userSettings).where(eq(userSettings.userId, USER)).get();
    check(settingsRow.firstName === 'Tes', 'simpan nama');

    // 12 Desember 2026 pukul 07:30 waktu lokal (hari Sabtu).
    const msg = renderMessage('Halo {nama}, jam {JAM} hari {hari}, {tanggal}. {lain}', {
      name: 'Iyan', hour: 7, minute: 30, localSec: Date.UTC(2026, 11, 12, 7, 30) / 1000,
    });
    check(msg === 'Halo Iyan, jam 07:30 hari Sabtu, 12 Desember 2026. {lain}', `isi pesan: ${msg}`);

    // Notifikasi gempa.
    let qs = await getQuakeSub(USER);
    check(!qs.enabled, 'gempa awal tidak aktif');
    await setQuake({ enabled: true, minMag: 5 }, ctx);
    qs = await getQuakeSub(USER);
    check(qs.enabled && qs.minMag === 5, `simpan gempa: ${JSON.stringify(qs)}`);
    let badMag = false;
    try { await setQuake({ enabled: true, minMag: 3.3 }, ctx); } catch { badMag = true; }
    check(badMag, 'magnitudo tidak dikenal harus ditolak');
    const q = { mag: 4.2, felt: 'III Garut', potential: '', feeds: ['gempadirasakan'] };
    check(matches(q, 0) && !matches(q, 5) && matches(q, 4), 'aturan gempa');
    check(matches({ ...q, potential: 'Berpotensi tsunami' }, 6), 'tsunami selalu dikirim');

    s = await deleteDaily({ id }, ctx);
    check(s.reminders.length === 0, 'hapus');
    console.log('Intl zona waktu:', zoneOffset('America/New_York', nowSec()) === null ? 'tidak ada (pakai cadangan)' : 'ada');
    console.log('selfTest OK');
  } finally {
    await cleanup();
  }
}
