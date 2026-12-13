// lib/quake.js — data gempa dari BMKG (https://data.bmkg.go.id), dipakai untuk
// notifikasi gempa. Tiga umpan dibaca:
//   autogempa.json      gempa terbaru (ada peta guncangan)
//   gempaterkini.json   15 gempa terakhir M5.0+
//   gempadirasakan.json 15 gempa terakhir yang dirasakan
// Satu gempa dikenali dari waktu kejadiannya (DateTime).

import { fetch } from 'sdk';

const BASE = 'https://data.bmkg.go.id/DataMKG/TEWS/';
export const FEEDS = ['autogempa', 'gempaterkini', 'gempadirasakan'];
export const MAG_LEVELS = [0, 4, 5, 6];

function list(data) {
  const g = data?.Infogempa?.gempa;
  if (Array.isArray(g)) return g;
  return g ? [g] : [];
}

function toQuake(g, feed) {
  const time = Date.parse(g.DateTime);
  const mag = Number.parseFloat(g.Magnitude);
  if (!Number.isFinite(time) || !Number.isFinite(mag)) return null;
  return {
    key: String(g.DateTime),
    time: Math.floor(time / 1000),
    date: g.Tanggal || '',
    clock: g.Jam || '',
    mag,
    depth: g.Kedalaman || '',
    lat: g.Lintang || '',
    lon: g.Bujur || '',
    coords: g.Coordinates || '',
    region: g.Wilayah || '',
    potential: g.Potensi || '',
    felt: g.Dirasakan || '',
    shakemap: g.Shakemap ? BASE + encodeURIComponent(g.Shakemap) : '',
    feeds: [feed],
  };
}

async function readFeed(feed) {
  const res = await fetch(`${BASE}${feed}.json`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${feed}: HTTP ${res.status}`);
  return list(await res.json()).map((g) => toQuake(g, feed)).filter(Boolean);
}

// Semua gempa dari ketiga umpan, digabung per kejadian, terbaru dulu.
// Umpan yang gagal dilewati; `errors` berisi pesan kesalahannya.
export async function fetchQuakes() {
  const byKey = new Map();
  const errors = [];
  for (const feed of FEEDS) {
    let items;
    try {
      items = await readFeed(feed);
    } catch (e) {
      errors.push(String(e?.message ?? e));
      continue;
    }
    for (const q of items) {
      const old = byKey.get(q.key);
      if (!old) { byKey.set(q.key, q); continue; }
      // Lengkapi data yang kosong (mis. peta guncangan, daerah yang merasakan).
      for (const k of ['felt', 'shakemap', 'potential', 'region']) if (!old[k] && q[k]) old[k] = q[k];
      old.feeds.push(feed);
    }
  }
  const quakes = [...byKey.values()].sort((a, b) => b.time - a.time);
  return { quakes, errors };
}

export function isTsunami(q) {
  const p = q.potential.toLowerCase();
  return p.includes('tsunami') && !p.includes('tidak');
}

// Apakah gempa ini dikirim ke pelanggan dengan batas `minMag`.
// minMag 0 = semua gempa yang dirasakan, ditambah semua M5+ dan potensi tsunami.
export function matches(q, minMag) {
  if (isTsunami(q)) return true;
  if (minMag > 0) return q.mag >= minMag;
  return q.mag >= 5 || Boolean(q.felt) || q.feeds.includes('gempadirasakan');
}

export function quakeText(q) {
  const lines = [];
  if (isTsunami(q)) lines.push('⚠️ BERPOTENSI TSUNAMI');
  lines.push(`🚨 Gempa M${q.mag.toFixed(1)}`);
  lines.push(`🕒 ${[q.date, q.clock].filter(Boolean).join(', ')}`);
  if (q.region) lines.push(`📍 ${q.region}`);
  if (q.lat || q.lon) lines.push(`🌐 ${[q.lat, q.lon].filter(Boolean).join(' - ')}`);
  if (q.depth) lines.push(`🔽 Kedalaman ${q.depth}`);
  if (q.potential) lines.push(`🌊 ${q.potential}`);
  if (q.felt) lines.push(`👥 Dirasakan: ${q.felt}`);
  lines.push('', 'Sumber: BMKG');
  return lines.join('\n').slice(0, 1000);
}

export function mapsUrl(q) {
  const [lat, lon] = q.coords.split(',').map((s) => Number.parseFloat(s));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}
