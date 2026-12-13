// POST /api/getQuake — langganan notifikasi gempa pengguna dan gempa terbaru.
import { cache } from 'sdk';
import { requireUser } from '../lib/daily.js';
import { getQuakeSub } from '../lib/quakesub.js';
import { fetchQuakes } from '../lib/quake.js';

export default async function (input, ctx) {
  const userId = requireUser(ctx);
  let latest = await cache.get('quake:latest');
  if (!latest) {
    const { quakes } = await fetchQuakes();
    latest = quakes.slice(0, 5).map(({ key, feeds, ...q }) => q);
    await cache.set('quake:latest', latest, { ttl: 60 });
  }
  return { ...(await getQuakeSub(userId)), latest };
}
