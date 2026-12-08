import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { unwrap } from '../api';
import { useAsync } from '../lib/useAsync';

interface Row { teen_id: string; guardian_id: string; medical_notes: string | null; emergency_name: string | null; emergency_phone: string | null; collected_by: string | null; consent_at: string; archived_at: string | null; teen: { full_name: string } | null; guardian: { full_name: string } | null }

/** Admin member page: a teen's parent, or a parent's teens. */
export function AdminTeenLinks({ userId }: { userId: string }) {
  const rows = useAsync(async () => unwrap(await supabase.from('teen_details')
    .select('*, teen:profiles!teen_details_teen_id_fkey(full_name), guardian:profiles!teen_details_guardian_id_fkey(full_name)')
    .or(`teen_id.eq.${userId},guardian_id.eq.${userId}`)) as Row[], [userId]);
  const asTeen = rows.data?.find((r) => r.teen_id === userId);
  const teens = rows.data?.filter((r) => r.guardian_id === userId) ?? [];
  if (!asTeen && !teens.length) return null;
  return (
    <div className="border-t border-line bg-accent-50 p-4 text-sm">
      {asTeen && (
        <div className="space-y-1">
          <p><span className="chip bg-ink text-white">Under 18</span> Teen on <Link className="font-semibold text-brand-700 underline" to={`/admin/customers?user=${asTeen.guardian_id}`}>{asTeen.guardian?.full_name ?? 'their parent'}</Link>’s account{asTeen.archived_at ? ' (removed by the parent)' : ''}. No login, never photographed, no emails.</p>
          {asTeen.medical_notes && <p className="font-semibold text-danger">⚕️ {asTeen.medical_notes}</p>}
          {asTeen.emergency_name && <p>Emergency: {asTeen.emergency_name} {asTeen.emergency_phone}</p>}
          {asTeen.collected_by && <p>Collected by: {asTeen.collected_by}</p>}
          <p className="text-xs text-muted">Parent consent given {new Date(asTeen.consent_at).toLocaleDateString('en-IE')}</p>
        </div>
      )}
      {teens.length > 0 && (
        <p>Teens on this account: {teens.map((t, i) => <span key={t.teen_id}>{i > 0 && ', '}<Link className="font-semibold text-brand-700 underline" to={`/admin/customers?user=${t.teen_id}`}>{t.teen?.full_name}</Link>{t.archived_at ? ' (removed)' : ''}</span>)}</p>
      )}
    </div>
  );
}
