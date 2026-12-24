/** The member an admin is viewing the app as ("Members view"). No imports: the Supabase client reads it. */
export interface ViewAsTarget { id: string; name: string; email: string | null; /** Set when viewing as an instructor. */ instructorId?: string }
const KEY = 'drop.viewAs';
let target: ViewAsTarget | null = (() => {
  try { const v = sessionStorage.getItem(KEY); return v ? (JSON.parse(v) as ViewAsTarget) : null; } catch { return null; }
})();
export const viewAsTarget = () => target;
export function setViewAsTarget(t: ViewAsTarget | null) {
  target = t;
  try { if (t) sessionStorage.setItem(KEY, JSON.stringify(t)); else sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
/** Header that makes one request run as the admin even while viewing as a member. */
export const REAL_HEADER = 'x-drop-real';

/**
 * Adds `x-view-as` to database API calls while an admin views as a member. The database
 * only honours it for admins and then runs the request as that member, read-only.
 */
export function viewAsFetch(base: typeof fetch): typeof fetch {
  return (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes('/rest/v1/')) return base(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const real = headers.has(REAL_HEADER);
    headers.delete(REAL_HEADER);
    if (target && !real) headers.set('x-view-as', target.id);
    return base(input, { ...init, headers });
  };
}
