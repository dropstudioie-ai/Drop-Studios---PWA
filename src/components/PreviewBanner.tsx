import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { MemberViewPicker } from './MemberViewPicker';
import { InstructorViewPicker } from './InstructorViewPicker';

/** Shown while an admin previews the app as a member or a visitor. */
export function PreviewBanner() {
  const { preview, setPreview, viewAs, teachView, setTeachView } = useAuth();
  const navigate = useNavigate();
  const [picking, setPicking] = useState(false);
  const [pickingIns, setPickingIns] = useState(false);
  if (preview === 'instructor') {
    return (
      <div className="sticky top-0 z-40 bg-brand-600 pt-[env(safe-area-inset-top)] text-white">
        <div className="container-page flex flex-wrap items-center justify-between gap-2 py-2 text-sm font-semibold">
          <span>🎓 You’re viewing the app as {viewAs?.name ?? 'an instructor'} (instructor). Read-only: nothing can be changed.</span>
          <span className="flex flex-wrap gap-2">
            <button className="rounded-full border-2 border-white/40 px-3 py-1" onClick={() => setPickingIns(true)}>Change instructor</button>
            <button className="rounded-full bg-white px-3 py-1 text-ink" onClick={() => { setPreview(null); navigate('/admin'); }}>Back to admin</button>
          </span>
        </div>
        {pickingIns && <InstructorViewPicker onClose={() => setPickingIns(false)} />}
      </div>
    );
  }
  if (teachView) {
    return (
      <div className="sticky top-0 z-40 bg-brand-600 pt-[env(safe-area-inset-top)] text-white">
        <div className="container-page flex flex-wrap items-center justify-between gap-2 py-2 text-sm font-semibold">
          <span>🎓 Instructor view: you’re seeing the app as an instructor. Everything works as normal.</span>
          <button className="rounded-full bg-white px-3 py-1 text-ink" onClick={() => { setTeachView(false); navigate('/admin'); }}>Back to admin</button>
        </div>
      </div>
    );
  }
  if (!preview) return null;
  const who = preview === 'visitor' ? 'a visitor (not logged in)' : viewAs ? `${viewAs.name} (logged in)` : 'a member';
  return (
    <div className="sticky top-0 z-40 bg-accent-500 pt-[env(safe-area-inset-top)] text-ink">
      <div className="container-page flex flex-wrap items-center justify-between gap-2 py-2 text-sm font-semibold">
        <span>👀 You’re viewing the app as {who}. Nothing can be booked, cancelled or paid.</span>
        <span className="flex flex-wrap gap-2">
          <button className="rounded-full border-2 border-ink/30 px-3 py-1" onClick={() => setPicking(true)}>{preview === 'member' ? 'Change member' : 'View as member'}</button>
          {preview === 'member' && <button className="rounded-full border-2 border-ink/30 px-3 py-1" onClick={() => { setPreview('visitor'); navigate('/'); }}>View as visitor</button>}
          <button className="rounded-full bg-ink px-3 py-1 text-white" onClick={() => { setPreview(null); navigate('/admin'); }}>Back to admin</button>
        </span>
      </div>
      {picking && <MemberViewPicker onClose={() => setPicking(false)} />}
    </div>
  );
}
