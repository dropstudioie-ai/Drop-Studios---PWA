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

  const db = adminClient();
  // Each real run is recorded; wellhub_alerts tells the owner if the sync stops or keeps failing.
  const record = (ok: boolean, error?: string) =>
    dryRun ? Promise.resolve() : db.rpc('wellhub_sync_ran', { p_env: cfg.environment, p_ok: ok, p_error: error ?? null }).then(() => {});
  try {
    const result = await runSync(db, wellhubApi(cfg), cfg, { dryRun });
    if (result.errors.length) console.error('wellhub-sync errors', result.errors);
    await record(result.errors.length === 0, result.errors[0]);
    return Response.json({ environment: cfg.environment, ...result });
  } catch (e) {
    console.error('wellhub-sync failed', (e as Error).message);
    await record(false, (e as Error).message);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
});
