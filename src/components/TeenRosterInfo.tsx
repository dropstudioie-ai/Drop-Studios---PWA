import type { RosterEntry } from '../api/types';

const tel = (p: string) => `tel:${p.replace(/\s/g, '')}`;

/** What a teacher needs to know about a teen in their class. */
export function TeenBadge({ b }: { b: Pick<RosterEntry, 'teen' | 'age'> }) {
  if (!b.teen) return null;
  return <span className="chip bg-ink text-white">Under 18{b.age != null ? ` · age ${b.age}` : ''}</span>;
}

export function TeenRosterInfo({ b }: { b: RosterEntry }) {
  if (!b.teen) return null;
  return (
    <div className="mt-1.5 space-y-1 rounded-xl bg-accent-50 p-2 text-xs">
      {b.medical_notes && <p className="font-bold text-danger">⚕️ {b.medical_notes}</p>}
      {b.guardian_name && (
        <p>Parent: <strong>{b.guardian_name}</strong>{b.guardian_phone && <> · <a className="font-semibold text-brand-700" href={tel(b.guardian_phone)}>📞 {b.guardian_phone}</a></>}</p>
      )}
      {b.emergency_name && <p>Emergency: {b.emergency_name}{b.emergency_phone && <> · <a className="font-semibold text-brand-700" href={tel(b.emergency_phone)}>📞 {b.emergency_phone}</a></>}</p>}
      {b.collected_by && <p>Collected by: {b.collected_by}</p>}
      <p className="text-muted">🚫📷 No photos or videos of this dancer.</p>
    </div>
  );
}
