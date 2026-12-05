import { ArrowRight, Check, Download, RotateCcw, Users } from 'lucide-react';
import { api } from '../../api/client';
import { useAction, useApi } from '../../state/live';
import { navigate } from '../../state/router';

export function AnswerPage() {
  const jobs = useApi(() => api.trust.jobs(), []);
  const job = (jobs.data?.jobs ?? []).find((j) => j.status === 'completed' && !j.cohortFilter) ?? null;
  const rerun = useAction(() => api.client.rerun(job!.id));
  const running = (jobs.data?.jobs ?? []).some((j) => ['running', 'queued'].includes(j.status) && !j.cohortFilter);

  if (!jobs.data) return <main className="s-page"><p className="s-muted">Loading…</p></main>;
  if (!job)
    return (
      <main className="s-page">
        <h1 className="s-h1">No results yet</h1>
        <p className="s-sub">Ask a question first. Results appear here once the data owner approves and the computation runs.</p>
        <button className="s-btn s-btn-indigo" onClick={() => navigate('requester')}>Ask a question <ArrowRight size={16} /></button>
      </main>
    );

  const table = job.result?.tables?.find((t) => t.id === 'glucose_by_bmi_band') ?? job.result?.tables?.find((t) => t.kind === 'bar');
  const corr = job.result?.correlations?.[0];
  const max = Math.max(1, ...(table?.rows.map((r) => r.value ?? 0) ?? [1]));
  const owner = job.owner?.org.replace(' of Metabolic Health', '') ?? 'the data owner';

  return (
    <main className="s-page">
      <h1 className="s-h1">Your results are ready</h1>
      <p className="s-sub">Computed inside {owner}. No patient records were shared with you.</p>
      {job.comparison && (
        <div className="s-info"><Users size={16} /> Re-run: {job.comparison.previousIncluded.toLocaleString()} → {job.cohort?.included.toLocaleString()} records, because some patients withdrew consent. You are never told who.</div>
      )}
      {table && (
        <div className="s-card s-chart-card">
          <div className="s-chart-head">
            <h3 className="s-h3">{table.title.replace('Mean fasting glucose by BMI band', 'Average glucose by BMI group')}</h3>
            <span className="s-muted s-small">Synthetic data, computed live</span>
          </div>
          <div className="s-bars">
            {table.rows.map((r) => (
              <div key={r.group} className="s-bar-col">
                {r.value === null ? (
                  <>
                    <span className="s-bar-val s-muted">Hidden</span>
                    <div className="s-bar s-bar-hidden" style={{ height: 90 }} />
                  </>
                ) : (
                  <>
                    <span className="s-bar-val">{Math.round(r.value * 10) / 10}</span>
                    <div className="s-bar" style={{ height: Math.max(6, (r.value / max) * 190) }} />
                  </>
                )}
                <span className="s-bar-label">{table.groupLabel.startsWith('BMI') && r.group === table.rows[0].group ? `BMI ${r.group.toLowerCase()}` : r.group}{r.value === null && <><br /><span className="s-muted">fewer than 10 people</span></>}</span>
              </div>
            ))}
          </div>
          <p className="s-muted s-small">{table.valueLabel.replace('Mean ', 'Average ')} in {table.unit}.{corr?.r != null && ` Correlation between ${corr.label.replace(' ↔ ', ' and ')}: r = ${corr.r}${corr.ci ? ` (95% CI ${corr.ci[0]} to ${corr.ci[1]})` : ''}, ${job.cohort?.included.toLocaleString()} records.`}</p>
        </div>
      )}
      <div className="s-checks">
        <div className="s-check"><span className="s-step-icon s-ok"><Check size={14} /></span> 0 patient records shared</div>
        <div className="s-check"><span className="s-step-icon s-ok"><Check size={14} /></span> Small groups hidden</div>
        <div className="s-check"><span className="s-step-icon s-ok"><Check size={14} /></span> Checked before release</div>
      </div>
      <div className="s-actions">
        <a className="s-btn s-btn-indigo" href={api.trust.downloadUrl(job.id, 'md')}><Download size={16} /> Download results</a>
        <button className="s-btn s-btn-ghost" onClick={() => navigate('proof')}>See the proof <ArrowRight size={16} /></button>
        <button className="s-btn s-btn-text" disabled={rerun.pending || running} onClick={() => rerun.run()}><RotateCcw size={15} /> {running ? 'Running…' : 'Run again with latest consent'}</button>
      </div>
      {rerun.error && <p className="s-error">{rerun.error}</p>}
    </main>
  );
}
