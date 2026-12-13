// tasks/quakeCheck.js — cek umpan BMKG bisa dibaca (dijalankan workflow deploy):
//   npx tgcloud run tasks/quakeCheck
// Tidak mengirim apa pun.
import { fetchQuakes, quakeText, matches } from '../lib/quake.js';

export default async function () {
  const { quakes, errors } = await fetchQuakes();
  if (errors.length) console.warn('umpan gagal:', errors.join('; '));
  if (!quakes.length) throw new Error('quakeCheck gagal: tidak ada data gempa dari BMKG');
  const q = quakes[0];
  console.log(`BMKG OK: ${quakes.length} gempa, terbaru M${q.mag.toFixed(1)} ${q.date} ${q.clock} (${q.feeds.join(', ')})`);
  console.log(quakeText(q));
  console.log('cocok untuk: semua dirasakan', matches(q, 0), '| M5+', matches(q, 5));
}
