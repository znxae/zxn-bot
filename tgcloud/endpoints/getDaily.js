// POST /api/getDaily — data untuk Mini App.
import { requireUser, stateFor } from '../lib/daily.js';

export default async function (input, ctx) {
  return stateFor(requireUser(ctx), ctx);
}
