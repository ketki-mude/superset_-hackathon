import { useMemo, useState } from 'react';
import { Link2, ShieldCheck, ShieldAlert } from 'lucide-react';
import { api } from '../../api/client';
import { useApi, useLive } from '../../state/live';
import { navigate } from '../../state/router';
import { Card, Empty, cx } from '../../components/ui';
import { Timeline } from '../../components/Timeline';
import { num } from '../../lib/format';

const FILTERS: { id: string; label: string; match: (type: string) => boolean }[] = [
  { id: 'all', label: 'Everything', match: () => true },
  { id: 'agent', label: 'Agent', match: (t) => t.startsWith('agent.') },
  { id: 'access', label: 'Permissions & approvals', match: (t) => /^(policy|request|approval|grant|export)\./.test(t) },
  { id: 'consent', label: 'Consent', match: (t) => t.startsWith('consent.') },
  { id: 'compute', label: 'Computation', match: (t) => /^(job|node|computation|data|cohort|inputs)\./.test(t) },
  { id: 'privacy', label: 'Privacy & release', match: (t) => /^(privacy|results|receipt|release)\./.test(t) },
  { id: 'owner', label: 'Publishing', match: (t) => /^research\./.test(t) },
];

export function ActivityReport({ jobId: computationId }: { jobId: string | null }) {
  const { events } = useLive();
  const [filter, setFilter] = useState('all');
  const verify = useApi(() => api.verifyAudit(), []);
  const scoped = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter)!;
    return events.filter((e) => (!computationId || e.subject?.jobId === computationId) && f.match(e.type)).slice().reverse();
  }, [events, filter, computationId]);
  const v = verify.data;

  return (
    <div className="stack">
      <div className="page-intro">
        <h1>Agent activity report</h1>
        <p>Every consequential step, from the agent reading an objective to results being released or blocked. These are the backend’s recorded events, not AI-written narration.</p>
      </div>
      <div className="grid-main-side">
        <Card>
          <div className="filters">
            {FILTERS.map((f) => (
              <button key={f.id} className={cx('filter', filter === f.id && 'filter-on')} onClick={() => setFilter(f.id)}>
                {f.label}
              </button>
            ))}
            {computationId && (
              <button className="filter filter-scope" onClick={() => navigate('trust', 'activity')}>
                Only {computationId} ✕
              </button>
            )}
          </div>
          {scoped.length ? <Timeline events={scoped} /> : <Empty title="No events yet">Start in the Researcher portal by publishing research.</Empty>}
        </Card>
        <div className="stack">
          <Card title="Audit log integrity" tone="trust">
            {v ? (
              v.valid ? (
                <div className="integrity integrity-ok">
                  <ShieldCheck size={28} />
                  <div>
                    <strong>Hash chain intact</strong>
                    <div className="small">{num(v.count)} events verified. Each event includes the hash of the one before it, so any edit or deletion breaks the chain.</div>
                    <div className="mono small muted">head {v.headHash?.replace('sha256:', '').slice(0, 20)}…</div>
                  </div>
                </div>
              ) : (
                <div className="integrity integrity-bad">
                  <ShieldAlert size={28} />
                  <div>
                    <strong>Chain broken at {v.brokenAt}</strong>
                  </div>
                </div>
              )
            ) : (
              <span className="muted">Verifying…</span>
            )}
          </Card>
          <Card title="Who acts in this log">
            <ul className="legend-list">
              <li><Link2 size={14} /> <strong>Research agent</strong>: the LLM's tool calls (sanitized), model turns and token usage.</li>
              <li><Link2 size={14} /> <strong>Policy engine</strong>: deterministic authorization against the owner's policy.</li>
              <li><Link2 size={14} /> <strong>Owner node</strong>: re-checks authorization, applies consent, runs the allowlisted algorithm, signs the receipt.</li>
              <li><Link2 size={14} /> <strong>Privacy guard</strong>: checks every output before release.</li>
              <li><Link2 size={14} /> <strong>People</strong>: the owner's and the client's own decisions.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
