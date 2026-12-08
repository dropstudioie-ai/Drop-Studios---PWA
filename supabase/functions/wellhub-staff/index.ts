// Staff actions on Wellhub guests, from the class list and the Wellhub admin tab. Signed-in staff only
// (deploy with JWT verification on); who may do what is checked by the database functions as that person.
//   checkin       their teacher or an admin checks a guest in by hand; Wellhub is then asked to validate it
//                 (it only does once the guest has checked in with the Wellhub app)
//   undo_checkin  undo a check-in made by hand that Wellhub hasn't validated
//   cancel        admin cancels a Wellhub booking: Wellhub is told first; only then is the spot freed here
//   retry_answer  admin resends our answer to a booking request (within Wellhub's 15 minutes)
//   retry_checkin admin asks Wellhub again to validate a check-in
import { adminClient, corsHeaders, dbErrorCode, json, userClient } from '../_shared/http.ts';
import { wellhubApi, wellhubConfig } from '../_shared/wellhub.ts';
import { errorText, runSync, sendAnswer, validateCheckin } from '../_shared/wellhubSync.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'method_not_allowed' }, 405);
  let body: { action?: string; booking_id?: string; checkin_id?: string; reason?: string };
  try { body = await req.json(); } catch { return json(req, { error: 'invalid_body' }, 400); }

  const asUser = userClient(req);
  const { data: auth } = await asUser.auth.getUser();
  if (!auth?.user) return json(req, { error: 'not_authenticated' }, 401);
  const cfg = wellhubConfig();
  const db = adminClient();
  const api = cfg ? wellhubApi(cfg) : null;
  const sameEnv = (env: string) => cfg && api && env === cfg.environment;

  switch (body.action) {
    case 'checkin': {
      const { data, error } = await asUser.rpc('wellhub_staff_checkin', { p_booking_id: body.booking_id });
      if (error) return json(req, { error: dbErrorCode(error) }, 400);
      // Marked as here either way; Wellhub decides whether the visit counts (and is paid).
      if (!sameEnv(data.environment)) return json(req, { checked_in: true, confirmed: false, confirm_error: 'wellhub_not_connected' });
      const confirmed = await validateCheckin(db, api!, data.checkin_id, data.wellhub_user_id);
      const { data: c } = await db.from('wellhub_checkins').select('validate_error').eq('id', data.checkin_id).single();
      return json(req, { checked_in: true, confirmed, confirm_error: confirmed ? null : c?.validate_error ?? null });
    }
    case 'undo_checkin': {
      const { error } = await asUser.rpc('wellhub_staff_undo_checkin', { p_booking_id: body.booking_id });
      if (error) return json(req, { error: dbErrorCode(error) }, 400);
      return json(req, { ok: true });
    }
    case 'cancel': {
      const { data: b, error } = await asUser.rpc('wellhub_admin_cancel_prepare', { p_booking_id: body.booking_id });
      if (error) return json(req, { error: dbErrorCode(error) }, 400);
      const reason = (body.reason ?? '').trim();
      if (!b.walk_in) {
        if (!sameEnv(b.environment)) return json(req, { error: cfg ? 'wrong_environment' : 'wellhub_not_configured' }, 400);
        try {
          await api!.cancelBookingByGym(b.booking_number, reason);
        } catch (e) {
          console.error('Wellhub cancel failed', errorText(e));
          return json(req, { error: 'wellhub_refused', detail: errorText(e) }, 502);
        }
      }
      const { data: done, error: e2 } = await db.rpc('wellhub_admin_cancel_apply', { p_booking_id: body.booking_id, p_by: auth.user.id, p_reason: reason });
      if (e2) return json(req, { error: dbErrorCode(e2) }, 500);
      if (done?.session_id && cfg && api) await runSync(db, api, cfg, { onlySessionId: done.session_id }).catch(() => null);
      return json(req, { ok: true });
    }
    case 'retry_answer':
    case 'retry_checkin': {
      const { data: isAdmin } = await asUser.rpc('is_admin');
      if (!isAdmin) return json(req, { error: 'forbidden' }, 403);
      if (body.action === 'retry_answer') {
        const { data: b } = await db.from('wellhub_bookings').select('id, environment, booking_number, answer, reject_reason, answer_attempts, answered_at')
          .eq('id', body.booking_id).maybeSingle();
        if (!b) return json(req, { error: 'booking_not_found' }, 404);
        if (b.answered_at) return json(req, { ok: true, already: true });
        if (!sameEnv(b.environment)) return json(req, { error: cfg ? 'wrong_environment' : 'wellhub_not_configured' }, 400);
        const ok = await sendAnswer(db, api!, b);
        return ok ? json(req, { ok: true }) : json(req, { error: 'wellhub_refused' }, 502);
      }
      const { data: c } = await db.from('wellhub_checkins').select('id, environment, wellhub_user_id, validated_at, booking_id')
        .eq('id', body.checkin_id).maybeSingle();
      if (!c) return json(req, { error: 'booking_not_found' }, 404);
      if (c.validated_at) return json(req, { ok: true, already: true });
      if (!c.booking_id) return json(req, { error: 'booking_not_active' }, 400);
      if (!sameEnv(c.environment)) return json(req, { error: cfg ? 'wrong_environment' : 'wellhub_not_configured' }, 400);
      const ok = await validateCheckin(db, api!, c.id, c.wellhub_user_id);
      return ok ? json(req, { ok: true }) : json(req, { error: 'wellhub_refused' }, 502);
    }
  }
  return json(req, { error: 'invalid_body' }, 400);
});
