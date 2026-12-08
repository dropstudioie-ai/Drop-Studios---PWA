// Lists our classes on Wellhub and keeps them current: one Wellhub class per dance style, one slot per
// class in the booking window, with how many spots are booked. Also retries booking answers and
// check-in validations that didn't get through. Deploy with --no-verify-jwt; run every 10 minutes from
// pg_cron with the x-cron-secret header (docs/DEPLOYMENT.md). POST {"dry_run": true} shows the plan
// without changing anything on Wellhub.
import { adminClient } from '../_shared/http.ts';
import { wellhubApi, wellhubConfig } from '../_shared/wellhub.ts';
import { runSync } from '../_shared/wellhubSync.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('forbidden', { status: 403 });

  const cfg = wellhubConfig();
  if (!cfg) return Response.json({ skipped: 'Wellhub is not configured' });
  let dryRun = false;
  try { dryRun = (await req.json())?.dry_run === true; } catch { /* no body */ }

  try {
    const result = await runSync(adminClient(), wellhubApi(cfg), cfg, { dryRun });
    if (result.errors.length) console.error('wellhub-sync errors', result.errors);
    return Response.json({ environment: cfg.environment, ...result });
  } catch (e) {
    console.error('wellhub-sync failed', (e as Error).message);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
});
