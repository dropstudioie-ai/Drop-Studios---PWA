// A member's cartoon avatar for "Your Drop 2026". Claude looks at their profile
// photo once and picks cartoon features; the app draws the character. The answer
// is saved with the photo it came from, so it's only asked again for a new photo.
import Anthropic from 'npm:@anthropic-ai/sdk@1.8.0';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';
import { adminClient, corsHeaders, json, userClient } from '../_shared/http.ts';
import { parseTraits, PROMPT, SCHEMA, type Traits } from './traits.ts';

const MODEL = 'claude-opus-5-5';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'method_not_allowed' }, 405);
  const body = await req.json().catch(() => ({})) as { user_id?: string; user_ids?: string[] };

  // Staff batch: called with the service key, makes the cartoons ahead of time (and reports why one fails).
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (Array.isArray(body.user_ids) && bearer && bearer === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) {
    const db = adminClient();
    const results: Record<string, unknown> = {};
    for (const id of body.user_ids.slice(0, 25)) results[id] = await cartoonFor(db, id, true);
    return json(req, { results });
  }

  const supa = userClient(req);
  const { data: auth } = await supa.auth.getUser();
  if (!auth.user) return json(req, { error: 'not_authenticated' }, 401);
  let uid = auth.user.id;
  if (body.user_id && body.user_id !== uid) {
    const { data: isAdmin } = await supa.rpc('is_admin');
    if (!isAdmin) return json(req, { error: 'forbidden' }, 403);
    uid = body.user_id;
  }

  const r = await cartoonFor(adminClient(), uid, false);
  if ('error' in r) return json(req, { error: r.error }, r.status ?? 500);
  return json(req, r);
});

type Result = { traits: Traits | null; reason?: string } | { error: string; status?: number; detail?: string };

/** The member's cartoon: the saved one when it was made from their current photo, else a new one from Claude. */
async function cartoonFor(db: ReturnType<typeof adminClient>, uid: string, withDetail: boolean): Promise<Result> {
  const { data: profile } = await db.from('profiles').select('avatar_path').eq('id', uid).maybeSingle();
  const path = profile?.avatar_path as string | null | undefined;
  if (!path) return { traits: null, reason: 'no_photo' };

  const { data: saved } = await db.from('cartoon_avatars').select('avatar_path, traits').eq('user_id', uid).maybeSingle();
  // Faces saved before the face details (face shape, brows, lips…) are made again.
  if (saved && saved.avatar_path === path && (!saved.traits || (saved.traits as { face_shape?: string }).face_shape)) return { traits: saved.traits as Traits | null };

  if (!Deno.env.get('ANTHROPIC_API_KEY')) return { error: 'not_configured', status: 503 };
  const { data: file, error } = await db.storage.from('avatars').download(path);
  if (error || !file) return { error: 'photo_not_found', status: 404 };
  const type = file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg';

  let traits: Traits | null;
  try {
    traits = await describe(encodeBase64(new Uint8Array(await file.arrayBuffer())), type);
  } catch (e) {
    const msg = ((e as Error).message ?? String(e)).replace(/sk-ant-[\w-]+/g, '[key]');
    console.error('year-avatar failed', msg);
    return withDetail ? { error: 'ai_unavailable', status: 502, detail: msg.slice(0, 500) } : { error: 'ai_unavailable', status: 502 };
  }
  await db.from('cartoon_avatars').upsert({ user_id: uid, avatar_path: path, traits, created_at: new Date().toISOString() });
  return { traits };
}

async function describe(b64: string, mediaType: string): Promise<Traits | null> {
  const ws = Deno.env.get('ANTHROPIC_WORKSPACE_ID');
  const client = new Anthropic(ws ? { defaultHeaders: { 'anthropic-workspace-id': ws } } : {});
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 600,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: mediaType, data: b64 } },
      { type: 'text', text: PROMPT },
    ] }],
  } as never) as unknown as Anthropic.Beta.BetaMessage;
  if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
  const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  return parseTraits(JSON.parse(text));
}
