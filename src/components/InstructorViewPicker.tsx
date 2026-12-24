import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { REAL_HEADER } from '../lib/viewAs';
import { useAuth } from '../auth/AuthProvider';

interface Row { id: string; full_name: string; profile_id: string }

/** Admin opens the app as an instructor: themselves (fully working) or any instructor (read-only). */
export function InstructorViewPicker({ onClose }: { onClose: () => void }) {
  const { myInstructorId, setTeachView, viewAsInstructor, setPreview } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    void supabase.from('instructors').select('id, full_name, profile_id').eq('is_active', true).not('profile_id', 'is', null)
      .order('full_name').setHeader(REAL_HEADER, '1')
      .then(({ data }) => setRows((data as Row[] | null) ?? []));
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black">Instructor view</h2>
          <button className="text-sm font-semibold text-muted" onClick={onClose}>Close</button>
        </div>
        <p className="mt-1 text-sm text-muted">See the app exactly as an instructor sees it: their classes, class lists, events, bio and class pages. Viewing as another instructor is read-only, so nothing is changed in their name.</p>
        {myInstructorId && (
          <button className="btn-primary mt-3 w-full" onClick={() => { setPreview(null); setTeachView(true); onClose(); navigate('/'); }}>Me (my own classes, fully working)</button>
        )}
        <ul className="mt-3 divide-y divide-line">
          {rows === null && <li className="py-3 text-sm text-muted">Loading…</li>}
          {rows?.length === 0 && <li className="py-3 text-sm text-muted">No instructors are linked to an app account yet.</li>}
          {rows?.filter((r) => r.id !== myInstructorId).map((r) => (
            <li key={r.id}>
              <button className="w-full py-3 text-left font-semibold" onClick={() => {
                setTeachView(false);
                viewAsInstructor({ id: r.profile_id, name: r.full_name, email: null, instructorId: r.id });
                onClose(); navigate('/');
              }}>{r.full_name}<span className="block text-xs font-normal text-muted">View as {r.full_name.split(' ')[0]} · read-only</span></button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
