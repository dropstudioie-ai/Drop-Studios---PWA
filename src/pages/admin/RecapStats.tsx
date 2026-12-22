import { useAsync } from '../../lib/useAsync';
import { fetchRecapStats } from '../../lib/recapStats';
import { fmt, localDateKey } from '../../domain/time';
import { ErrorNotice } from '../../components/ui';
import { Section, Table, Td } from './shared';
import { useDetails, type DetailKind } from './OverviewDetails';

const pctOf = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '–');
const at = (iso: string | null) => (iso ? fmt.dateTime(iso) : null);

/** "Your Drop 2026": what share of members have opened their recap, day by day, and exactly when each top-10 member saw theirs. */
export function RecapStats() {
  const today = localDateKey(new Date());
  const show = today >= '2026-12-20' && today <= '2027-01-31';
  const openDetails = useDetails();
  const st = useAsync(() => (show ? fetchRecapStats() : Promise.resolve(null)), [show]);
  if (!show) return null;
  if (st.error) return <ErrorNotice error={st.error} />;
  const s = st.data;
  if (!s) return null;
  const open = (kind: DetailKind, title: string) => () => openDetails({ kind, title, from: '2026-12-20', to: today });
  return (
    <Section title="Your Drop 2026: who has seen their recap">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Box onClick={open('recap_opened', 'Who opened their recap')} label="Opened their recap" big={pctOf(s.opened, s.members)} note={`${s.opened} of ${s.members} members`} />
        <Box onClick={open('recap_end', 'Watched to the end')} label="Watched to the end" big={pctOf(s.reached_end, s.members)} note={`${s.reached_end} members`} />
        <Box onClick={open('recap_video', 'Made their video')} label="Made their video" big={pctOf(s.videos, s.members)} note={`${s.videos} members`} />
        <Box onClick={open('recap_shared', 'Shared or saved it')} label="Shared or saved it" big={pctOf(s.shared, s.members)} note={`${s.shared} members`} />
      </div>
      {s.by_day.length > 0 && (
        <div className="mt-4">
          <Table head={['Day', 'Opened for the first time', 'Total so far']}>
            {s.by_day.map((d) => (
              <tr key={d.day}>
                <Td>{fmt.date(`${d.day}T12:00:00Z`)}</Td>
                <Td>{d.opened} ({pctOf(d.opened, s.members)})</Td>
                <Td className="font-semibold">{d.total} ({pctOf(d.total, s.members)})</Td>
              </tr>
            ))}
          </Table>
        </div>
      )}
      <h3 className="mb-2 mt-6 font-bold">👑 Top 10</h3>
      <Table head={['#', 'Member', 'Saw their figure', 'First opened', 'Last opened', 'Opens', 'Video / shared']}>
        {s.top10.map((t) => (
          <tr key={`${t.rank}-${t.name}`}>
            <Td className="font-black">{t.rank}</Td>
            <Td className="font-semibold">{t.name}</Td>
            <Td>{at(t.top10_seen_at) ?? <span className="text-muted">Not yet</span>}</Td>
            <Td>{at(t.first_opened_at) ?? <span className="text-muted">Not yet</span>}</Td>
            <Td>{at(t.last_opened_at) ?? '–'}</Td>
            <Td>{t.opens ?? 0}</Td>
            <Td>{[t.video_made_at && 'Video ✓', t.shared_at && 'Shared ✓'].filter(Boolean).join(' · ') || '–'}</Td>
          </tr>
        ))}
      </Table>
      <p className="mt-2 text-xs text-muted">Counted from 21 December, 23:00. Visits before then weren’t recorded. You get an email and phone alert the first time each top-10 member sees their figure.</p>
    </Section>
  );
}

const Box = ({ label, big, note, onClick }: { label: string; big: string; note: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="card cursor-pointer p-4 text-left transition hover:shadow-md hover:ring-2 hover:ring-brand-600/30 focus-visible:ring-2 focus-visible:ring-brand-600">
    <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
    <p className="mt-1 font-display text-2xl font-black text-ink">{big}</p>
    <p className="mt-1 text-xs text-muted">{note}</p>
    <p className="mt-2 text-xs font-semibold text-brand-600">See who →</p>
  </button>
);
