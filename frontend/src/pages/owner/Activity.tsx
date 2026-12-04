import type { OwnerOverview } from '../../api/types';
import { useLive } from '../../state/live';
import { Card, Empty } from '../../components/ui';
import { StatTile } from '../../components/charts';
import { Timeline } from '../../components/Timeline';
import { dateTime, num } from '../../lib/format';

export function ActivityTab({ overview }: { overview: OwnerOverview }) {
  const { events, ownerId } = useLive();
  const s = overview.stats;
  const ids = new Set(overview.resources.map((r) => r.id));
  const recent = events.filter((e) => (e.subject?.resourceId && ids.has(e.subject.resourceId)) || e.actor === ownerId).slice(-12).reverse();
  return (
    <div className="stack">
      <div className="page-intro">
        <h1>Research activity</h1>
        <p>How your research is reused, while your data stays in your environment.</p>
      </div>
      <div className="stats-row stats-6">
        <StatTile label="Published research" value={s.publishedResearch} sub={s.draftResearch ? `${s.draftResearch} draft` : 'in the catalog'} />
        <StatTile label="Requests received" value={s.requestsReceived} sub={s.pendingRequests ? `${s.pendingRequests} waiting for you` : 'none waiting'} />
        <StatTile label="Permissions granted" value={s.approvedItems} />
        <StatTile label="Completed computations" value={s.completedComputations} sub={s.blockedComputations ? `${s.blockedComputations} blocked` : 'none blocked'} />
        <StatTile label="Records analysed in place" value={num(s.recordsAnalysedInPlace)} sub="0 transferred" tone="brand" />
        <StatTile label="Simulated earnings" value={`$${num(s.simulatedEarningsUsd)}`} sub="per-computation pricing, simulated" />
      </div>
      <div className="grid-2">
        <Card title="Reuse history">
          {s.history.length === 0 ? <Empty title="No computations yet">Completed computations on your data appear here.</Empty> : (
            <table className="table">
              <thead><tr><th>Job</th><th>Institution</th><th>Algorithm</th><th className="num">Records</th><th>When</th></tr></thead>
              <tbody>{s.history.map((h) => <tr key={h.jobId}><td className="mono">{h.jobId}</td><td>{h.organization}</td><td>{h.algorithm}</td><td className="num">{num(h.records)}</td><td className="muted small">{dateTime(h.at)}</td></tr>)}</tbody>
            </table>
          )}
        </Card>
        <Card title="Recent activity on your research">{recent.length ? <Timeline events={recent} compact /> : <Empty title="Nothing yet" />}</Card>
      </div>
    </div>
  );
}
