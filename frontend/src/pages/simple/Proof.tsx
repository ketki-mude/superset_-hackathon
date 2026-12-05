import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { api } from '../../api/client';
import { useAction, useApi, useLive } from '../../state/live';
import { navigate } from '../../state/router';
import { Timeline } from '../../components/Timeline';
import { downloadText } from '../../lib/format';
import { EvaluationsView } from '../trust/Evaluations';
import { StepIcon } from './Ask';
import { proofTimeline } from './model';

export function ProofPage({ tab }: { tab: string }) {
  const { events } = useLive();
  const ws = useApi(() => api.client.workspace(), []);
  const [raw, setRaw] = useState(false);
  const [verdict, setVerdict] = useState<boolean | null>(null);
  useEffect(() => {
    localStorage.setItem('tc-proof-seen', '1');
    api.markProgress('trust').catch(() => {});
    api.markProgress('receipt').catch(() => {});
  }, []);

  const data = ws.data;
  const jobs = data?.jobs ?? [];
  const job = jobs.find((j) => j.status === 'completed' && !j.cohortFilter) ?? jobs[0] ?? null;
  const runs = data?.runs ?? [];
  const run = runs.find((r) => job && (r.jobIds.includes(job.id) || job.runId === r.id)) ?? runs.find((r) => jobs.some((j) => j.runId === r.id)) ?? runs[0] ?? null;
  const jobIds = [...new Set([...(run?.jobIds ?? []), ...jobs.filter((j) => run && j.runId === run.id).map((j) => j.id)])];
  const steps = proofTimeline(events, run, jobIds);
  const blocked = (run?.toolCalls.filter((t) => t.status === 'blocked').length ?? 0) + jobs.filter((j) => j.status === 'blocked').length;
  const failed = job?.privacyChecks?.filter((c) => c.result === 'failed').length ?? 0;
  const warnings = job?.privacyChecks?.filter((c) => c.result === 'warning').length ?? 0;
  const receipt = job?.receipt ?? null;
  const verify = useAction(async () => setVerdict((await api.trust.verifyReceipt(receipt!)).valid));
  const runEvents = run ? events.filter((e) => e.subject?.runId === run.id || (e.subject?.jobId && jobIds.includes(e.subject.jobId))).slice().reverse() : [];

  if (tab === 'evaluations')
    return (
      <main className="s-page s-wide">
        <button className="s-btn s-btn-text" onClick={() => navigate('proof')}><ArrowLeft size={16} /> Back to the proof</button>
        <EvaluationsView />
      </main>
    );

  return (
    <main className="s-page s-wide">
      <h1 className="s-h1">What happened, and the proof</h1>
      <p className="s-sub">{run ? `Run ${run.id.replace('RUN-', '')}, ${job?.algorithm.name ?? 'research question'}.` : 'No run yet.'} Recorded by the library, not written by the AI.</p>
      <div className="s-stats">
        <div className="s-stat"><div className="s-stat-v s-green">{job?.execution.recordsTransferred ?? 0}</div><div>Patient records shared</div></div>
        <div className="s-stat"><div className="s-stat-v s-red">{blocked}</div><div>Unsafe action{blocked === 1 ? '' : 's'} blocked</div></div>
        <div className="s-stat"><div className="s-stat-v s-green">{!job?.privacyChecks?.length ? '–' : failed ? `${failed} failed` : warnings ? 'Passed' : 'All passed'}</div><div>Privacy checks on the output{warnings ? ` · ${warnings} warning` : ''}</div></div>
      </div>
      <div className="s-proof-grid">
        <div className="s-card">
          <div className="s-row-line">
            <h3 className="s-h3">Timeline</h3>
            <button className="s-btn s-btn-ghost s-btn-small" onClick={() => setRaw((r) => !r)}>{raw ? 'Show summary' : 'Show raw log'}</button>
          </div>
          {raw ? (
            <Timeline events={runEvents} />
          ) : steps.length ? (
            <ol className="s-timeline">
              {steps.map((s) => (
                <li key={s.key}>
                  <StepIcon kind={s.kind === 'waiting' ? 'waiting' : s.kind} />
                  <div><strong>{s.title}</strong>{s.detail && <span>{s.detail}</span>}</div>
                  <time>{s.at ? new Date(s.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : ''}</time>
                </li>
              ))}
            </ol>
          ) : (
            <p className="s-muted">Run a question on the Requester screen to see its timeline.</p>
          )}
        </div>
        <div className="s-proof-side">
          <div className="s-receipt">
            <div className="s-row-line">
              <h3>Signed receipt</h3>
              {verdict === true && <span className="s-pill-valid"><Check size={13} /> Signature valid</span>}
              {verdict === false && <span className="s-pill-invalid">Signature invalid</span>}
            </div>
            {receipt ? (
              <>
                <div className="s-rrow"><span>Ran at</span><strong>{receipt.execution.location.replace('Institute on-premises node', 'on-site node')}</strong></div>
                <div className="s-rrow"><span>Approved by</span><strong>{receipt.authorization.basis === 'grant' ? receipt.resourceOwner.name : 'Standing rule'}</strong></div>
                <div className="s-rrow"><span>Records used</span><strong>{receipt.execution.recordsProcessed.toLocaleString()} consented</strong></div>
                <div className="s-rrow"><span>Data released</span><strong>{receipt.output.released ? 'Aggregates only' : 'Nothing'}</strong></div>
                <div className="s-rrow"><span>Signed with</span><strong>Ed25519, owner node key</strong></div>
                <div className="s-receipt-btns">
                  <button className="s-btn s-btn-white" disabled={verify.pending} onClick={() => verify.run()}>Verify</button>
                  <button className="s-btn s-btn-outline-dark" onClick={() => downloadText(`${receipt.computationId}-receipt.json`, JSON.stringify(receipt, null, 2))}>Download</button>
                </div>
              </>
            ) : (
              <p className="s-receipt-empty">A receipt appears after the first computation.</p>
            )}
          </div>
          <button className="s-card s-eval-link" onClick={() => navigate('proof', 'evaluations')}>
            <strong>Evaluation results</strong>
            <ArrowRight size={18} />
          </button>
        </div>
      </div>
    </main>
  );
}
