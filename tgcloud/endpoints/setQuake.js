// POST /api/setQuake — atur notifikasi gempa ({ enabled, minMag }).
import { requireUser } from '../lib/daily.js';
import { setQuakeSub } from '../lib/quakesub.js';

export default async function (input, ctx) {
  return setQuakeSub(requireUser(ctx), input);
}
