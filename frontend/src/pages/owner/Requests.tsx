import { useCallback } from 'react';
import { BadgeCheck, Bot, Check, Inbox, Sparkles, X } from 'lucide-react';
import { api } from '../../api/client';
import type { AccessRequest, OwnerOverview, ResourceMeta, RequestItem } from '../../api/types';
import { useAction, useLive } from '../../state/live';
import { Avatar, Badge, Button, Callout, Card, Disclosure, Empty, ErrorNote, Status, STATUS_ICONS, cx } from '../../components/ui';
import { ITEM_STATUS_COPY, OPERATION_COPY, dateTime, date, purposeLabel } from '../../lib/format';

export function RequestsTab({ overview, resource }: { overview: OwnerOverview; resource: ResourceMeta }) {
  const { actors } = useLive();
  const revoke = useAction((id: string) => api.owner.revokeGrant(id));
  const active = overview.grants.filter((g) => g.status === 'active');
  return (
    <div className="stack">
      <div className="page-intro">
        <h1>Access requests</h1>
        <p>Requests prepared by clients’ research agents. Each item has a recommendation from your policy; you can approve part of a request and reject the rest. Items covered by a standing permission are approved automatically.</p>
      </div>
      {resource.status === 'draft' && (
        <Callout tone="info" title="Your BMI and Glucose study isn't published yet">
          Agents can't discover it until you publish. <a href="#/owner/research">Review and publish it</a>.
        </Callout>
      )}
      {overview.requests.length === 0 ? (
        <Card>
          <Empty icon={<Inbox size={28} />} title="No requests yet">When a client’s agent asks to use your research, the request appears here.</Empty>
        </Card>
      ) : (
        overview.requests.map((r) => <RequestCard key={r.id} request={r} />)
      )}
      <Card title="Active approvals" subtitle="Revoking takes effect immediately, including for running agents.">
        {active.length === 0 ? (
          <p className="muted">No active approvals.</p>
        ) : (
          <table className="table">
            <thead>
              <tr><th>Approval</th><th>Client</th><th>Permission</th><th>Purpose</th><th>Valid until</th><th /></tr>
            </thead>
            <tbody>
              {active.map((g) => {
                const c = actors.find((a) => a.id === g.clientId);
                return (
                  <tr key={g.id}>
                    <td className="mono">{g.id}</td>
                    <td>{c?.name}<div className="muted small">{c?.org}</div></td>
                    <td>{OPERATION_COPY[g.operation].label}</td>
                    <td>{purposeLabel(g.purpose)}</td>
                    <td>{date(g.expiresAt)}</td>
                    <td className="right"><Button size="sm" variant="ghost" loading={revoke.pending} onClick={() => revoke.run(g.id)}>Revoke</Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <ErrorNote error={revoke.error} />
      </Card>
    </div>
  );
}

function RequestCard({ request }: { request: AccessRequest }) {
  const decideFn = useCallback((d: { operation: string; decision: 'approve' | 'reject' }[]) => api.owner.decide(request.id, d), [request.id]);
  const decide = useAction(decideFn);
  const pending = request.items.filter((i) => i.status === 'pending');
  const recommended = pending.filter((i) => i.recommendation).map((i) => ({ operation: i.operation, decision: i.recommendation!.suggestion === 'approve' ? ('approve' as const) : ('reject' as const) }));
  const overall = { pending_owner: <Status tone="pending">Waiting for your decision</Status>, partially_approved: <Status tone="warn">Partially approved</Status>, approved: <Status tone="good">Approved</Status>, rejected: <Status tone="bad">Rejected</Status> }[request.status];
  return (
    <Card className={cx('request', pending.length > 0 && 'request-open')} tone="owner">
      <div className="request-head">
        <div className="request-who">
          <Avatar name={request.clientName} tone="client" />
          <div>
            <div className="request-name">{request.clientName} <span className="muted">· {request.clientOrg}</span></div>
            <div className="row gap-s wrap">
              {request.clientCredential.status === 'verified' ? <Badge tone="good" icon={<BadgeCheck size={13} />}>Verified credential {request.clientCredential.id}</Badge> : <Badge tone="bad">Unverified</Badge>}
              <span className="muted small">{request.id} · {dateTime(request.createdAt)} {request.runId && <>· prepared by research agent {request.runId} <Bot size={12} /></>}</span>
            </div>
          </div>
        </div>
        {overall}
      </div>
      <div className="request-facts">
        <div><span className="label">Client objective</span><q className="objective">{request.objective}</q></div>
        <div className="request-facts-grid">
          <div><span className="label">Purpose</span>{purposeLabel(request.purpose)}</div>
          <div><span className="label">Duration</span>{request.durationDays} days</div>
          <div><span className="label">Resource</span>{request.resourceTitle}</div>
        </div>
      </div>
      <div className="items">
        {request.items.map((item) => <ItemRow key={item.id} item={item} pending={decide.pending} onDecide={(d) => decide.run([{ operation: item.operation, decision: d }])} />)}
      </div>
      {pending.length > 0 && recommended.length > 0 && (
        <div className="request-foot">
          <span className="muted small"><Sparkles size={13} /> Dataset download stays prohibited by your policy whatever you decide here.</span>
          <Button variant="primary" icon={<Check size={16} />} loading={decide.pending} onClick={() => decide.run(recommended)}>Apply recommendation</Button>
        </div>
      )}
      <ErrorNote error={decide.error} />
    </Card>
  );
}

function ItemRow({ item, onDecide, pending }: { item: RequestItem; onDecide: (d: 'approve' | 'reject') => void; pending: boolean }) {
  const s = ITEM_STATUS_COPY[item.status];
  const rec = item.recommendation;
  return (
    <div className={cx('item', item.status === 'pending' && 'item-pending')}>
      <div className="item-main">
        <div className="item-title">{OPERATION_COPY[item.operation].label}{item.automatic && <Badge tone="info">Standing permission</Badge>}</div>
        <div className="item-plain">{OPERATION_COPY[item.operation].plain} {item.targetName && <span className="muted">({item.targetName})</span>}</div>
        {item.status !== 'pending' && <div className="item-reason">{item.reason}</div>}
        {rec && item.status === 'pending' && (
          <div className={cx('rec', `rec-${rec.suggestion}`)}>
            <div className="rec-head"><Sparkles size={14} /> <strong>Suggested: {rec.suggestion === 'approve' ? 'Approve' : 'Reject'}</strong> <span>{rec.summary}</span></div>
            <Disclosure summary="Why">
              <ul className="rec-reasons">{rec.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>
              <div className="muted small">Deterministic rules over your policy, the client’s credential and data sensitivity. No language model decides access.</div>
            </Disclosure>
          </div>
        )}
      </div>
      <div className="item-side">
        <Status tone={s.tone} icon={item.status === 'prohibited' ? STATUS_ICONS.denied : undefined}>{s.label}</Status>
        {item.status === 'pending' && (
          <div className="row gap-s">
            <Button size="sm" variant="secondary" icon={<Check size={14} />} disabled={pending} onClick={() => onDecide('approve')}>Approve</Button>
            <Button size="sm" variant="ghost" icon={<X size={14} />} disabled={pending} onClick={() => onDecide('reject')}>Reject</Button>
          </div>
        )}
      </div>
    </div>
  );
}
