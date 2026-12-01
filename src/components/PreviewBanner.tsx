import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';

/** Shown while an admin previews the app as a member or a visitor. */
export function PreviewBanner() {
  const { preview, setPreview } = useAuth();
  const navigate = useNavigate();
  if (!preview) return null;
  const other = preview === 'member' ? 'visitor' : 'member';
  return (
    <div className="sticky top-0 z-40 bg-accent-500 pt-[env(safe-area-inset-top)] text-ink">
      <div className="container-page flex flex-wrap items-center justify-between gap-2 py-2 text-sm font-semibold">
        <span>👀 You’re viewing the app as {preview === 'member' ? 'a member' : 'a visitor (not logged in)'}. Nothing can be booked or paid.</span>
        <span className="flex gap-2">
          <button className="rounded-full border-2 border-ink/30 px-3 py-1" onClick={() => { setPreview(other); navigate('/'); }}>View as {other}</button>
          <button className="rounded-full bg-ink px-3 py-1 text-white" onClick={() => { setPreview(null); navigate('/admin'); }}>Back to admin</button>
        </span>
      </div>
    </div>
  );
}
