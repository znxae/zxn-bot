// Membuat daftar zona waktu per negara dari tzdata (zone.tab).
// Pakai: node scripts/gen-zones.mjs /usr/share/zoneinfo/zone.tab
// Hasil: tgcloud/lib/zones.js (server) dan webapp/zones.js (Mini App).
import { readFileSync, writeFileSync } from 'node:fs';

const src = process.argv[2] || '/usr/share/zoneinfo/zone.tab';
const byCountry = {};
for (const line of readFileSync(src, 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [cc, , zone] = line.split('\t');
  (byCountry[cc] ||= []).push(zone);
}
const sorted = Object.fromEntries(Object.keys(byCountry).sort().map((cc) => [cc, byCountry[cc]]));
const json = JSON.stringify(sorted);
const header = '// Dibuat oleh scripts/gen-zones.mjs dari tzdata. Jangan diubah manual.\n';
writeFileSync('tgcloud/lib/zones.js', `${header}export const ZONES = ${json};\n`);
writeFileSync('webapp/zones.js', `${header}window.ZONES = ${json};\n`);
console.log(Object.keys(sorted).length, 'negara,', Object.values(sorted).flat().length, 'zona');
