// POST /api/pdfStart — mulai pekerjaan Alat PDF ({ tool, options }).
// Bot lalu mengirim petunjuk di chat dan menunggu file dari pengguna.
import { EndpointError } from 'sdk';
import { requireUser } from '../lib/daily.js';
import { validateOptions, ToolError } from '../lib/pdftools.js';
import { startJob } from '../lib/pdfjob.js';

export default async function (input, ctx) {
  const userId = requireUser(ctx);
  let options;
  try {
    options = validateOptions(input?.tool, input?.options ?? {});
  } catch (e) {
    if (e instanceof ToolError) throw new EndpointError(e.message, { code: 'BAD_OPTIONS' });
    throw e;
  }
  await startJob(userId, input.tool, options);
  return { ok: true };
}
