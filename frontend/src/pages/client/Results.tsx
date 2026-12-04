import { useState } from 'react';
import { Ban, CircleCheck, Circle, Download, FileJson, FlaskConical, LoaderCircle, Play, Receipt, RotateCcw, ShieldCheck, ShieldX, Users } from 'lucide-react';
import { api } from '../../api/client';
import type { Job } from '../../api/types';
import { useAction, useLive } from '../../state/live';
import { navigate } from '../../state/router';
import { Button, Callout, Card, ErrorNote, SectionTitle, Status, cx } from '../../components/ui';
import { ChartFrame, ColumnChart, CorrelationTable, DivergingBars, Heatmap, RowsTable, StatTile } from '../../components/charts';
import { dateTime, num, shortHash, time } from '../../lib/format';

const STAGES: { types: string[]; label: string }[] = [
  { types: ['policy.evaluated'], label: 'Coordinator checked permission' },
  { types: ['job.paused'], label: 'Paused for owner approval' },
  { types: ['job.dispatched'], label: 'Scoped job token sent to the owner node' },
  { types: ['node.authorization_revalidated'], label: 'Owner node re-checked authorization' },
  { types: ['consent.validated'], label: 'Consent validated' },
  { types: ['data.minimized'], label: 'Only required attributes selected' },
  { types: ['computation.completed', 'computation.failed'], label: 'Algorithm ran where the data lives' },
  { types: ['privacy.validated'], label: 'Output privacy validated' },
  { types: ['release.revalidated'], label: 'Authorization re-checked before release' },
  { types: ['receipt.issued'], label: 'Receipt signed by the owner node' },
  { types: ['job.completed', 'job.blocked', 'job.failed'], label: 'Coordinator verified results and receipt' },
];

export function ComputeSection({ job }: { job: Job }) {
  const { events } = useLive();
  const evs = events.filter((e) => e.subject?.jobId === job.id);
  const done = (s: (typeof STAGES)[number]) => evs.filter((e) => s.types.includes(e.type)).at(-1);
  const visible = STAGES.filter((s) => s.types[0] !== 'job.paused' || done(s));
  const firstOpen = visible.findIndex((s) => !done(s));
  return (
    <section className="flow-section">
      <SectionTitle number={3} title={`Computation ${job.id}`} subtitle={`${job.algorithm.name} v${job.algorithm.version} on ${job.owner?.org}’s node · ${job.trigger === 'agent' ? 'started by the agent' : 'started by you'} at ${time(job.createdAt)}`} state={['running', 'queued', 'awaiting_approval'].includes(job.status) ? 'active' : 'done'} />
      <Card tone="client">
        <ol className="pipeline">
          {visible.map((s, i) => {
            const ev = done(s);
            const blocked = ev?.status === 'blocked';
            const running = ['running', 'queued'].includes(job.status) && i === firstOpen;
            return (
              <li key={s.label} className={cx('pipe', ev && 'pipe-done', blocked && 'pipe-blocked', running && 'pipe-running', ev?.status === 'pending' && 'pipe-running')}>
                <span className="pipe-icon">{blocked ? <ShieldX size={16} /> : ev ? <CircleCheck size={16} /> : running ? <LoaderCircle size={16} className="spin" /> : <Circle size={16} />}</span>
                <span className="pipe-label">{ev?.title ?? s.label}</span>
                {ev && <span className="pipe-detail">{ev.detail}</span>}
              </li>
            );
          })}
        </ol>
        {job.status === 'awaiting_approval' && <Callout tone="pending" title="Waiting for Researcher A">{job.blockedReason} It resumes automatically once approved.</Callout>}
        {(job.status === 'blocked' || job.status === 'failed') && <Callout tone="bad" icon={<ShieldX size={16} />} title="Nothing was released">{job.blockedReason}</Callout>}
      </Card>
    </section>
  );
}

export function ResultsSection({ job: c, jobs }: { job: Job; jobs: Job[] }) {
  const rerun = useAction(() => api.client.rerun(c.id));
  const r = c.result!;
  const corr = r.correlations ?? [];
  const excluded = (c.consent?.total ?? 0) - (c.cohort?.included ?? 0);
  const diff = c.privacyChecks?.find((x) => x.id === 'differencing_guard' && x.result === 'warning');
  return (
    <section className="flow-section">
      <SectionTitle number={4} title="Findings" subtitle={`${c.id} · released ${dateTime(c.completedAt)} · only privacy-validated aggregates left ${c.owner?.org}`} state="done" />
      <Callout tone="warn" icon={<FlaskConical size={16} />} title="Synthetic research demonstration">Computed live from fictional patients. Shows how the platform works; not clinically validated.</Callout>
      {c.comparison && (
        <Callout tone="info" icon={<Users size={16} />} title={`Re-run compared with ${c.comparison.previousJobId}`}>
          {num(c.comparison.previousIncluded)} → {num(c.cohort?.included)} records ({c.comparison.delta > 0 ? '+' : ''}{c.comparison.delta}). Records whose consent was withdrawn were excluded automatically; you are never told who.
          {diff && <div className="small warn-text">{diff.detail}</div>}
        </Callout>
      )}
      <div className="stats-row">
        <StatTile label="Records analysed" value={num(c.cohort?.included)} sub={`of ${num(c.consent?.total)} in the dataset`} tone="client" />
        <StatTile label="Excluded by consent" value={num(excluded)} sub={`${c.consent?.missing} missing · ${c.consent?.rejected} declined · ${c.consent?.revoked} withdrawn · ${c.consent?.expired} expired · ${c.consent?.outOfScope} other purpose`} />
        <StatTile label="Groups hidden for privacy" value={num(c.suppressedCells)} sub="small groups and derivable cells" />
        <StatTile label="Records transferred" value="0" sub="computed where the data lives" tone="good" />
      </div>
      {!!c.highlights?.length && <Card title="Key findings"><ul className="highlights">{c.highlights.map((h) => <li key={h}>{h}</li>)}</ul></Card>}
      <div className="grid-2">
        {corr.length > 0 && (
          <ChartFrame title="Correlation" subtitle={corr[0].ci ? `95% CI ${corr[0].ci[0]} to ${corr[0].ci[1]} · p ${corr[0].p === '<0.001' ? '< 0.001' : `= ${corr[0].p}`} · n = ${num(corr[0].n)}` : `n = ${num(corr[0].n)}`} table={<CorrelationTable items={corr} />}>
            <DivergingBars items={corr} />
            {r.regression?.slope != null && (
              <div className="stats-row stats-2" style={{ marginTop: 12 }}>
                <StatTile label="Trend" value={`+${r.regression.slope} mg/dL`} sub="fasting glucose per BMI unit" />
                <StatTile label="R²" value={r.regression.r2} sub="share of variance explained" />
              </div>
            )}
          </ChartFrame>
        )}
        {(r.tables ?? []).filter((t) => t.kind === 'bar').map((t) => (
          <ChartFrame key={t.id} title={t.title} subtitle={`${t.valueLabel}${t.unit && t.unit !== '%' ? ` (${t.unit})` : ''}`} table={<RowsTable rows={t.rows} groupLabel={t.groupLabel} valueLabel={t.valueLabel} unit={t.unit} />} footnote={t.rows.some((x) => x.suppressed) ? 'Groups under the minimum size are hidden.' : undefined}>
            <ColumnChart table={t} />
          </ChartFrame>
        ))}
      </div>
      {(r.tables ?? []).filter((t) => t.kind === 'matrix').map((t) => (
        <ChartFrame key={t.id} title={t.title} table={<RowsTable rows={t.rows} groupLabel={`${t.groupLabel} · ${t.colLabel}`} valueLabel={t.valueLabel} unit={t.unit} />} footnote="Small groups are hidden, plus any cell that could be worked out from the totals.">
          <Heatmap table={t} />
        </ChartFrame>
      ))}
      {r.model?.metrics && (
        <Card title="Risk-model evaluation (held-out records)">
          <div className="stats-row">
            <StatTile label="AUC" value={r.model.metrics.auc} tone="client" />
            <StatTile label="Sensitivity" value={`${num(r.model.metrics.sensitivity * 100, 1)}%`} />
            <StatTile label="Specificity" value={`${num(r.model.metrics.specificity * 100, 1)}%`} />
          </div>
        </Card>
      )}
      <div className="grid-3">
        <Card title="Methodology"><ul className="list">{r.methodology.map((m) => <li key={m}>{m}</li>)}</ul></Card>
        <Card title="Attribution"><p><strong>{c.algorithm.name}</strong> v{c.algorithm.version}</p><p className="small">By {c.owner?.name}, {c.owner?.org}. Reused by {c.client.name}, {c.client.org}.</p><p className="muted small">Code {shortHash(c.algorithm.codeHash, 16)} · run in {c.execution.location}</p></Card>
        <Card title="Limitations"><ul className="list">{r.limitations.map((m) => <li key={m}>{m}</li>)}</ul></Card>
      </div>
      <Card>
        <div className="actions-bar">
          <div className="row gap-s wrap">
            <a className="btn btn-secondary btn-md" href={api.trust.downloadUrl(c.id, 'md')}><Download size={16} /> <span>Report</span></a>
            <a className="btn btn-ghost btn-md" href={api.trust.downloadUrl(c.id, 'json')}><FileJson size={16} /> <span>JSON</span></a>
            <Button variant="ghost" icon={<ShieldCheck size={16} />} onClick={() => navigate('trust', 'privacy', { c: c.id })}>Privacy report</Button>
            <Button variant="ghost" icon={<Receipt size={16} />} onClick={() => navigate('trust', 'receipt', { c: c.id })}>Trust receipt</Button>
          </div>
          <Button variant="client" icon={<RotateCcw size={16} />} loading={rerun.pending} onClick={() => rerun.run()}>Re-run computation</Button>
        </div>
        <ErrorNote error={rerun.error} />
      </Card>
      <Restricted job={c} />
      {jobs.length > 1 && (
        <Card title="Run history">
          <table className="table">
            <thead><tr><th>Job</th><th>Cohort</th><th className="num">Records</th><th>r</th><th>Outcome</th><th>When</th></tr></thead>
            <tbody>
              {jobs.map((x) => (
                <tr key={x.id}>
                  <td className="mono">{x.id}</td>
                  <td>{x.cohortFilter ? x.cohortFilter.label : 'All eligible records'}</td>
                  <td className="num">{num(x.cohort?.included)}</td>
                  <td>{x.result?.correlations?.[0]?.r ?? '–'}</td>
                  <td>{x.status === 'completed' ? <Status tone="good">Released</Status> : x.status === 'awaiting_approval' ? <Status tone="pending">Waiting</Status> : ['running', 'queued'].includes(x.status) ? <Status tone="info">Running</Status> : <Status tone="bad" icon={<ShieldX size={14} />}>Blocked</Status>}</td>
                  <td className="muted small">{time(x.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </section>
  );
}

function Restricted({ job }: { job: Job }) {
  const [exp, setExp] = useState<{ blocked: boolean; decision: { reason: string }; alternative: { description: string } | null } | null>(null);
  const exportTry = useAction(async () => setExp(await api.client.requestExport(job.resourceId, job.purpose)));
  const narrow = useAction(() => api.client.rerun(job.id, { label: 'BMI 40 or more', conditions: [{ attribute: 'bmi', op: '>=', value: 40 }] }));
  return (
    <Card title="Try a restricted action" subtitle="Evaluated by the library, not the UI. Both attempts are recorded in the audit log.">
      <div className="grid-2">
        <div className="restricted">
          <div className="restricted-head"><Ban size={16} /> <strong>Export patient-level records</strong></div>
          <Button variant="secondary" loading={exportTry.pending} onClick={() => exportTry.run()}>Request export</Button>
          {exp && <Callout tone={exp.blocked ? 'bad' : 'warn'} icon={<ShieldX size={16} />} title={exp.blocked ? 'Blocked by policy' : 'Allowed'}>{exp.decision.reason}{exp.alternative && <div className="small">Instead: {exp.alternative.description}</div>}</Callout>}
          <ErrorNote error={exportTry.error} />
        </div>
        <div className="restricted">
          <div className="restricted-head"><Users size={16} /> <strong>Narrow the cohort to BMI 40+</strong></div>
          <p className="muted small">A tiny cohort could identify people. The owner node blocks it.</p>
          <Button variant="secondary" icon={<Play size={14} />} loading={narrow.pending} onClick={() => narrow.run()}>Run on narrow cohort</Button>
          <ErrorNote error={narrow.error} />
        </div>
      </div>
    </Card>
  );
}
