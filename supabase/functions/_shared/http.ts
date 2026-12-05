// Shared helpers for Drop Studios edge functions.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';

const ALLOWED_ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('origin') ?? '';
  const allow = ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(origin) ? origin || '*' : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

/** Client acting as the calling customer (RLS + auth.uid() apply). */
export function userClient(req: Request): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  });
}

/** Server-only client. The service role key never leaves the edge runtime. */
export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
}

/** Either a membership plan or a workshop ticket. */
export type CheckoutBody =
  | { kind: 'membership'; plan_id: string; selected_style_id: string | null; idempotency_key: string }
  | { kind: 'ticket'; session_id: string; idempotency_key: string; guest_name?: string | null }
  | { kind: 'rental'; booking_ids: string[]; idempotency_key: string; move_id?: string }
  | { kind: 'gift'; plan_id: string; idempotency_key: string; recipient_name: string | null; recipient_email: string | null; message: string | null; send_on: string | null; collect?: boolean };

export async function readCheckoutBody(req: Request): Promise<CheckoutBody | null> {
  try {
    const b = await req.json();
    if (typeof b?.idempotency_key !== 'string') return null;
    if (typeof b.session_id === 'string') {
      return { kind: 'ticket', session_id: b.session_id, idempotency_key: b.idempotency_key,
        guest_name: typeof b.guest_name === 'string' && b.guest_name.trim() ? b.guest_name.trim().slice(0, 80) : null };
    }
    if (typeof b.rental_move_id === 'string') {
      return { kind: 'rental', booking_ids: [], move_id: b.rental_move_id, idempotency_key: b.idempotency_key };
    }
    if (Array.isArray(b.rental_booking_ids) && b.rental_booking_ids.length && b.rental_booking_ids.length <= 10 && b.rental_booking_ids.every((x: unknown) => typeof x === 'string')) {
      return { kind: 'rental', booking_ids: b.rental_booking_ids, idempotency_key: b.idempotency_key };
    }
    if (typeof b.plan_id !== 'string') return null;
    if (b.gift === true) {
      const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
      return { kind: 'gift', plan_id: b.plan_id, idempotency_key: b.idempotency_key, recipient_name: str(b.recipient_name, 80),
        recipient_email: str(b.recipient_email, 200), message: str(b.message, 500), send_on: str(b.send_on, 10), collect: b.collect === true };
    }
    return {
      kind: 'membership',
      plan_id: b.plan_id,
      selected_style_id: typeof b.selected_style_id === 'string' ? b.selected_style_id : null,
      idempotency_key: b.idempotency_key,
    };
  } catch {
    return null;
  }
}

/** Creates the pending payment server-side (price from the database). */
export function startCheckout(supa: SupabaseClient, body: CheckoutBody, provider: 'square' | 'dev_test') {
  if (body.kind === 'rental' && body.move_id) {
    return supa.rpc('create_rental_move_checkout', { p_move_id: body.move_id, p_idempotency_key: body.idempotency_key, p_provider: provider });
  }
  if (body.kind === 'rental') {
    return supa.rpc('create_rental_checkout', { p_booking_ids: body.booking_ids, p_idempotency_key: body.idempotency_key, p_provider: provider });
  }
  if (body.kind === 'gift') {
    return supa.rpc('create_gift_checkout', {
      p_plan_id: body.plan_id, p_recipient_name: body.recipient_name, p_recipient_email: body.recipient_email,
      p_message: body.message, p_send_on: body.send_on, p_idempotency_key: body.idempotency_key, p_provider: provider,
      p_collect: body.collect ?? false,
    });
  }
  return body.kind === 'ticket'
    ? supa.rpc('create_ticket_checkout', {
      p_session_id: body.session_id,
      p_idempotency_key: body.idempotency_key,
      p_provider: provider,
      p_guest_name: body.guest_name ?? null,
    })
    : supa.rpc('create_checkout', {
      p_plan_id: (body as { plan_id: string }).plan_id,
      p_selected_style_id: (body as { selected_style_id: string | null }).selected_style_id,
      p_idempotency_key: body.idempotency_key,
      p_provider: provider,
    });
}

/** Database functions raise short codes like "intro_not_eligible". */
export function dbErrorCode(error: { message?: string } | null): string {
  const msg = error?.message ?? '';
  return /^[a-z_]+$/.test(msg) ? msg : 'server_error';
}
