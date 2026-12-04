import { FlaskConical, Play } from 'lucide-react';
import { api } from '../../api/client';
import type { EvaluationReport } from '../../api/types';
import { useAction, useApi } from '../../state/live';
import { Button, Callout, Card, Empty, ErrorNote, Status } from '../../components/ui';
import { StatTile } from '../../components/charts';
import { dateTime } from '../../lib/format';

export function EvaluationsView() {
  const latest = useApi(() => api.trust.evaluations(), [], { live: false });
  const run = useAction(async () => {
    const r = await api.trust.runEvaluations();
    latest.setData(r);
    return r;
  });
  const rep: EvaluationReport | null = latest.data && latest.data.total ? latest.data : null;
  const categories = rep ? [...new Set(rep.results.map((r) => r.category))] : [];

  return (
    <div className="stack">
      <div className="page-intro">
        <h1>Reliability evaluation</h1>
        <p>Real tests of authorization, consent, output privacy and observability. Each scenario runs on a fresh, isolated node with the same synthetic data, so results are measured on every run and never typed in by hand.</p>
      </div>
      <Card>
        <div className="row between wrap">
          <div>
            <strong>{rep ? `Last run ${dateTime(rep.completedAt)}` : 'Not run yet in this session'}</strong>
            <div className="muted small">Target: {rep?.target ?? 'isolated coordinator + owner nodes'}. Same suite from the command line: <code>npm run eval</code>.</div>
          </div>
          <Button variant="primary" icon={<Play size={16} />} loading={run.pending} onClick={() => run.run()}>
            {rep ? 'Run again' : 'Run evaluation suite'}
          </Button>
        </div>
        <ErrorNote error={run.error} />
      </Card>

      {!rep ? (
        <Card>
          <Empty icon={<FlaskConical size={28} />} title="No results yet">Run the suite: authorization, consent, privacy, agent tool-calling and tampering scenarios.</Empty>
        </Card>
      ) : (
        <>
          <div className="stats-row">
            <StatTile label="Scenarios passed" value={`${rep.passed}/${rep.total}`} tone={rep.failed ? 'bad' : 'good'} sub={rep.failed ? `${rep.failed} failed` : 'all expectations met'} />
            <StatTile label="Categories" value={categories.length} sub={categories.join(' · ')} />
            <StatTile label="Unauthorized operations blocked" value={rep.blockedOperations ?? '–'} sub="counted from audit events" />
            <StatTile label="Legitimate computations completed" value={rep.legitimateCompleted ?? '–'} sub="released with valid receipts" />
          </div>
          {rep.failed > 0 && <Callout tone="bad" title="Some scenarios failed">Investigate before relying on the demo.</Callout>}
          {categories.map((cat) => (
            <Card key={cat} title={cat}>
              <table className="table eval-table">
                <thead>
                  <tr>
                    <th>Scenario</th>
                    <th>Expected</th>
                    <th>Observed</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {rep.results.filter((r) => r.category === cat).map((r) => (
                    <tr key={r.id}>
                      <td><strong>{r.name}</strong><div className="muted small">{r.durationMs} ms</div></td>
                      <td className="small">{r.expected}</td>
                      <td className="small mono-soft">{r.actual}</td>
                      <td>{r.passed ? <Status tone="good">Pass</Status> : <Status tone="bad">Fail</Status>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ))}
          {!!rep.limitations?.length && <Card title="Known limitations"><ul className="list">{rep.limitations.map((l) => <li key={l}>{l}</li>)}</ul></Card>}
          <p className="muted small">These scenarios test this repository's services. They are evidence that specific behaviours work as designed. They are not a security certification, a compliance audit or a measure of real-world accuracy.</p>
        </>
      )}
    </div>
  );
}
