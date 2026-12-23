/** Admins who also teach can switch the app to their own instructor view. Remembered on this device. */
const KEY = 'drop.teachView';
export const teachViewSaved = (): boolean => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export function saveTeachView(on: boolean) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
