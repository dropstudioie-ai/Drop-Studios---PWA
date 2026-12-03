import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { REAL_HEADER } from '../lib/viewAs';
import { useAuth } from '../auth/AuthProvider';
import { fmt } from '../domain/time';

interface Row { id: string; full_name: string | null; email: string | null; plan_name: string | null; classes_remaining: number | null; expires_at: string | null }

/** Admin picks a member and the app opens exactly as that member sees it (read-only). */
export function MemberViewPicker({ onClose }: { onClose: () => void }) {
  const { viewAsMember } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('admin_preview_members', { p_query: q.trim() || null }).setHeader(REAL_HEADER, '1');
      setRows((data as Row[] | null) ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black">View the app as…</h2>
          <button className="text-sm font-semibold text-muted" onClick={onClose}>Close</button>
        </div>
        <p className="mt-1 text-sm text-muted">You’ll see exactly what this member sees when logged in: their bookings, plan and classes left. Nothing can be booked, cancelled or changed.</p>
        <input autoFocus className="input mt-3 w-full" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="mt-3 divide-y divide-line">
          {rows === null && <li className="py-3 text-sm text-muted">Loading…</li>}
          {rows?.length === 0 && <li className="py-3 text-sm text-muted">No members found.</li>}
          {rows?.map((r) => (
            <li key={r.id}>
              <button className="w-full py-3 text-left" onClick={() => {
                viewAsMember({ id: r.id, name: r.full_name ?? r.email ?? 'Member', email: r.email });
                onClose(); navigate('/');
              }}>
                <span className="block font-semibold">{r.full_name ?? r.email}</span>
                <span className="block text-xs text-muted">
                  {r.plan_name ? `${r.plan_name} · ${r.classes_remaining ?? 0} classes left${r.expires_at ? ` · until ${fmt.dayMonth(r.expires_at)}` : ''}` : 'No active plan'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
