import { createContext, useContext, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { unwrap } from '../../api';
import { useAsync } from '../../lib/useAsync';
import { ErrorNotice, PageSpinner, Sheet } from '../../components/ui';
import { Table, Td } from './shared';
import { fmt } from '../../domain/time';

export type DetailKind = 'revenue' | 'drop_ins' | 'tickets' | 'plan' | 'occupancy' | 'attended' | 'intro' | 'usage' | 'repeat' | 'unused'
  | 'cancellations' | 'recap_opened' | 'recap_end' | 'recap_video' | 'recap_shared';
export interface DetailRequest { kind: DetailKind; title: string; from: string; to: string; planCode?: string }
interface Details { head: string[]; rows: { user_id: string | null; cells: (string | number)[] }[] }

const Ctx = createContext<(r: DetailRequest) => void>(() => {});
/** Anything inside can open the list behind a figure with useDetails()(…). */
export function DetailsProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<DetailRequest | null>(null);
  return (
    <Ctx.Provider value={setReq}>
      {children}
      {req && <DetailsSheet req={req} onClose={() => setReq(null)} />}
    </Ctx.Provider>
  );
}
export const useDetails = () => useContext(Ctx);

function DetailsSheet({ req, onClose }: { req: DetailRequest; onClose: () => void }) {
  const d = useAsync(async () => unwrap(await supabase.rpc('admin_overview_details', {
    p_kind: req.kind, p_from: req.from, p_to: req.to, p_plan_code: req.planCode ?? null,
  })) as Details, [req]);
  const rows = d.data?.rows ?? [];
  return (
    <Sheet open onClose={onClose} title={req.title} wide>
      {d.loading && !d.data ? <PageSpinner /> : d.error ? <ErrorNotice error={d.error} onRetry={d.reload} /> : d.data && (
        <>
          <p className="mb-3 text-sm text-muted">{rows.length} {rows.length === 1 ? 'row' : 'rows'}{req.kind.startsWith('recap_') ? '' : ` · ${fmt.date(`${req.from}T12:00:00Z`)} – ${fmt.date(`${req.to}T12:00:00Z`)}`}</p>
          <Table head={d.data.head} empty={rows.length === 0}>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.cells.map((c, j) => (
                  <Td key={j} className={j === 0 || (j === 1 && d.data!.head[1] === 'Member') ? 'font-semibold' : undefined}>
                    {r.user_id && d.data!.head[j] === 'Member'
                      ? <Link className="underline" to={`/admin/customers?user=${r.user_id}`} onClick={onClose}>{c}</Link>
                      : c}
                  </Td>
                ))}
              </tr>
            ))}
          </Table>
        </>
      )}
    </Sheet>
  );
}
