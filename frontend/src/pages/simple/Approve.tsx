import { useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronRight, CodeXml, Database, Eye, Lock, Server, UserX } from 'lucide-react';
import { api } from '../../api/client';
import type { AccessRequest, Operation, ResourceMeta } from '../../api/types';
import { useAction, useApi, useLive } from '../../state/live';
import { initials } from '../../lib/format';

const COPY: Partial<Record<Operation, { title: string; text: string; icon: ReactNode }>> = {
  algorithm_reuse: { title: 'Reuse your algorithm', text: 'They run it on their own data, crediting you.', icon: <CodeXml size={18} /> },
  compute: { title: 'Run it on your data', text: 'It runs here. Only checked totals leave.', icon: <Server size={18} /> },
  algorithm_view: { title: 'See how your algorithm works', text: 'They read its specification. No data.', icon: <Eye size={18} /> },
  dataset_access: { title: 'Look at individual records', text: 'They query rows on your server.', icon: <Database size={18} /> },
};

export function ApprovePage() {
  const { resourceId } = useLive();
  const overview = useApi(() => api.owner.overview(), []);
  const node = useApi(() => api.owner.node(), []);
  const resource = node.data?.resources.find((r) => r.id === resourceId) ?? node.data?.resources[0];
  const pending = (overview.data?.requests ?? []).filter((r) => r.items.some((i) => i.status === 'pending'));
  const decided = (overview.data?.requests ?? []).filter((r) => !r.items.some((i) => i.status === 'pending')).slice(0, 3);
  const records = resource?.dataset.recordCount ?? 1000;

  return (
    <main className="s-page">
      <span className="s-pill-green"><Lock size={13} /> Your {records.toLocaleString()} patient records stay on your server</span>
      <h1 className="s-h1">{pending.length ? `${pending.length} request${pending.length > 1 ? 's' : ''} need${pending.length > 1 ? '' : 's'} your decision` : 'No requests need your decision'}</h1>
      {!overview.data ? <p className="s-muted">Connecting to your node…</p> : null}
      {pending.map((r) => resource && <RequestCard key={r.id} request={r} resource={resource} />)}
      {overview.data && !pending.length && <p className="s-muted">When a researcher’s agent asks to use your study, it appears here. Requests that your standing rules already allow go ahead without you.</p>}
      {decided.length > 0 && (
        <div className="s-card s-card-quiet">
          <h3 className="s-h3">Recent decisions</h3>
          {decided.map((r) => (
            <div key={r.id} className="s-row-line">
              <span>{r.clientName}, {r.clientOrg}</span>
              <span className="s-muted">{r.items.map((i) => `${COPY[i.operation]?.title ?? i.label}: ${i.status === 'approved' ? 'allowed' : i.status}`).join(' · ')}</span>
            </div>
          ))}
        </div>
      )}
      {resource && <ConsentCard resource={resource} />}
    </main>
  );
}

function RequestCard({ request, resource }: { request: AccessRequest; resource: ResourceMeta }) {
  const items = request.items.filter((i) => i.status === 'pending');
  const [choice, setChoice] = useState<Record<string, 'approve' | 'reject'>>({});
  const [why, setWhy] = useState(false);
  useEffect(() => {
    setChoice(Object.fromEntries(items.map((i) => [i.operation, i.recommendation?.suggestion === 'reject' ? 'reject' : 'approve'])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.id]);
  const send = useAction(() => api.owner.decide(request.id, items.map((i) => ({ operation: i.operation, decision: choice[i.operation] ?? 'reject' }))));
  const allowed = items.filter((i) => choice[i.operation] === 'approve').length;
  const downloadBlocked = resource.policy.operations.dataset_download?.mode === 'deny';

  return (
    <div className="s-card">
      <div className="s-who">
        <span className="s-avatar s-avatar-indigo">{initials(request.clientName)}</span>
        <div className="s-who-text"><strong>{request.clientName}</strong><span>{request.clientOrg}</span></div>
        {request.clientCredential.status === 'verified' && <span className="s-pill-green s-pill-sm"><Check size={13} /> Verified researcher</span>}
      </div>
      <div className="s-goal-label">Their goal</div>
      <p className="s-goal">{request.objective}</p>
      <div className="s-allow-label">Choose what to allow</div>
      <div className="s-allow">
        {items.map((i) => {
          const c = COPY[i.operation] ?? { title: i.label, text: '', icon: <Server size={18} /> };
          return (
            <div key={i.id} className="s-allow-row">
              <span className="s-allow-icon">{c.icon}</span>
              <div className="s-allow-text">
                <div><strong>{c.title}</strong>{i.recommendation?.suggestion === 'approve' && <span className="s-tag">Recommended</span>}</div>
                <span>{c.text}</span>
              </div>
              <div className="s-toggle" role="radiogroup" aria-label={c.title}>
                <button role="radio" aria-checked={choice[i.operation] === 'approve'} className={choice[i.operation] === 'approve' ? 's-on' : ''} onClick={() => setChoice({ ...choice, [i.operation]: 'approve' })}>Allow</button>
                <button role="radio" aria-checked={choice[i.operation] === 'reject'} className={choice[i.operation] === 'reject' ? 's-on-deny' : ''} onClick={() => setChoice({ ...choice, [i.operation]: 'reject' })}>Deny</button>
              </div>
            </div>
          );
        })}
        {downloadBlocked && (
          <div className="s-allow-row s-allow-fixed">
            <span className="s-allow-icon"><Lock size={18} /></span>
            <div className="s-allow-text"><div><strong>Download your dataset</strong></div><span>Your policy blocks this, whatever you choose.</span></div>
            <span className="s-fixed">Always blocked</span>
          </div>
        )}
      </div>
      <div className="s-card-foot">
        <button className="s-disclosure" onClick={() => setWhy((w) => !w)}><ChevronRight size={16} className={why ? 's-rot' : ''} /> Why recommended?</button>
        <div className="s-foot-right">
          <span className="s-muted">{allowed === items.length ? (items.length === 2 ? 'Allowing both' : 'Allowing all') : allowed === 0 ? 'Denying all' : `Allowing ${allowed} of ${items.length}`}</span>
          <button className="s-btn s-btn-green" disabled={send.pending} onClick={() => send.run()}>Send decision</button>
        </div>
      </div>
      {why && (
        <ul className="s-why">
          {items.flatMap((i) => i.recommendation?.reasons.map((r) => <li key={i.id + r}>{r}</li>) ?? [])}
          <li className="s-muted">Suggested by fixed rules over your policy and the requester’s credential. No AI model decides access.</li>
        </ul>
      )}
      {send.error && <p className="s-error">{send.error}</p>}
    </div>
  );
}

function ConsentCard({ resource }: { resource: ResourceMeta }) {
  const purpose = resource.policy.purposes[0];
  const c = useApi(() => api.owner.consent(resource.id, { purpose, limit: 1 }), [resource.id]);
  const [msg, setMsg] = useState<string | null>(null);
  const withdraw = useAction(async (cohort: string) => {
    const out = await api.owner.revokeConsent(resource.id, { cohort });
    setMsg(`${out.changed} patients in “${cohort}” withdrew consent. The next run leaves them out.`);
  });
  const counts = c.data?.byPurpose.find((b) => b.purpose === purpose);
  return (
    <div className="s-card s-card-quiet">
      <div className="s-row-line">
        <h3 className="s-h3">Patient consent</h3>
        {counts && <span className="s-muted">{counts.eligible.toLocaleString()} of {counts.total.toLocaleString()} can be included in diabetes research</span>}
      </div>
      {c.data?.cohorts.map((co) => (
        <div key={co.cohort} className="s-row-line">
          <span>{co.cohort} <span className="s-muted">· {co.valid} consented</span></span>
          <button className="s-btn s-btn-small" disabled={!co.valid || withdraw.pending} onClick={() => withdraw.run(co.cohort)}><UserX size={14} /> {co.valid ? 'Withdraw consent' : 'Withdrawn'}</button>
        </div>
      ))}
      {msg && <p className="s-ok-note">{msg}</p>}
      <p className="s-muted s-small">Demonstration control on synthetic patients. Consent records never leave your server.</p>
    </div>
  );
}
