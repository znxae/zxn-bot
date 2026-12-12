// tasks/upgradeData.js — perbarui data lama sekali saja (dijalankan workflow deploy):
//   npx tgcloud run tasks/upgradeData
// Versi 2: pesan pengingat kini dikirim persis seperti ditulis pengguna. Pengingat lama
// dulu diawali "⏰ Pengingat harian: " oleh bot, jadi awalan itu ditambahkan ke teksnya
// supaya pesan yang diterima tetap sama.

import { db, kv } from 'sdk';
import { eq } from 'sdk/db';
import { dailyReminders } from '../schema.js';

const VERSION = 2;

export default async function () {
  const current = (await kv.get('dataVersion')) ?? 1;
  if (current >= VERSION) {
    console.log('Data sudah versi', current);
    return;
  }
  const rows = await db.select().from(dailyReminders).all();
  for (const r of rows) {
    await db.update(dailyReminders).set({ text: `⏰ Pengingat harian: ${r.text}` })
      .where(eq(dailyReminders.id, r.id)).run();
  }
  await kv.set('dataVersion', VERSION);
  console.log(`Data diperbarui ke versi ${VERSION}: ${rows.length} pengingat`);
}
