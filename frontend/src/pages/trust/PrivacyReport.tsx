import { CircleCheck, CircleX, Info, Lock, MapPin, ShieldCheck, ShieldX, TriangleAlert } from 'lucide-react';
import { api } from '../../api/client';
import type { CheckRow, PrivacyCheck } from '../../api/types';
import { useApi } from '../../state/live';
import { Card, Chip, Empty, KeyValues, Spinner, Status } from '../../components/ui';
import { SegmentedBar } from '../../components/charts';
import { ITEM_STATUS_COPY, num, purposeLabel, shortHash } from '../../lib/format';

const RESULT = {
  passed: { tone: 'good' as const, label: 'Passed', icon: <CircleCheck size={14} /> },
  applied: { tone: 'info' as const, label: 'Applied', icon: <Info size={14} /> },
  warning: { tone: 'warn' as const, label: 'Warning', icon: <TriangleAlert size={14} /> },
  failed: { tone: 'bad' as const, label: 'Failed', icon: <CircleX size={14} /> },
};

export function PrivacyReportView({ jobId }: { jobId: string | null }) {
  const { data, error } = useApi(jobId ? () => api.trust.report(jobId) : null, [jobId]);
  if (!jobId) return <Card><Empty title="No computation yet">Run the agent in the Client portal.</Empty></Card>;
  if (error) return <Card><Empty title="Could not load report">{error}</Empty></Card>;
  if (!data) return <Spinner label="Loading privacy report…" />;
  const rep = data.privacy;
  const released = rep.status === 'completed';
  const c = rep.consent;
  return (
    <div className="stack">
      <div className="page-intro">
        <h1>Privacy report · {rep.jobId}</h1>
        <p>What was asked for, what was allowed, which checks ran on both sides, and what left the owner’s environment.</p>
      </div>
      <div className="hero-row">
        <div className="hero-card hero-good"><Lock size={22} /><div><div className="hero-k">Raw data transferred</div><div className="hero-v">No · {rep.recordsTransferred} records</div></div></div>
        <div className="hero-card"><MapPin size={22} /><div><div className="hero-k">Executed in</div><div className="hero-v-sm">{rep.execution.location}</div></div></div>
        <div className={released ? 'hero-card hero-good' : 'hero-card hero-bad'}>{released ? <ShieldCheck size={22} /> : <ShieldX size={22} />}<div><div className="hero-k">Outcome</div><div className="hero-v">{released ? 'Results released' : rep.status.replace('_', ' ')}</div></div></div>
      </div>
      <div className="grid-2">
        <Card title="Requested vs. authorized">
          {rep.requested.length ? (
            <table className="table">
              <thead><tr><th>Requested</th><th>Decision</th><th>Reason</th></tr></thead>
              <tbody>{rep.requested.map((r) => { const s = ITEM_STATUS_COPY[r.status as keyof typeof ITEM_STATUS_COPY]; return <tr key={r.operation}><td><strong>{r.label}</strong></td><td>{s ? <Status tone={s.tone}>{s.label}</Status> : r.status}</td><td className="muted small">{r.reason}</td></tr>; })}</tbody>
            </table>
          ) : <p className="muted">Computed under an existing approval or standing permission; no new request.</p>}
          {rep.authorized && <div className="authorized"><ShieldCheck size={16} /> Final authorized operation: <strong>{rep.authorized.label}</strong> via {rep.authorized.basis?.replace('_', ' ')} <code>{rep.authorized.reference}</code></div>}
        </Card>
        <Card title="Parties and purpose">
          <KeyValues columns={1} items={[
            ['Resource owner', `${rep.owner?.name}, ${rep.owner?.org}`],
            ['Client', `${rep.client.name}, ${rep.client.org}`],
            ['Approved purpose', purposeLabel(rep.purpose)],
            ['Algorithm', `${rep.algorithm.name} v${rep.algorithm.version} · ${shortHash(rep.algorithm.codeHash)}`],
            ['Policy', rep.policy.version ? `v${rep.policy.version} · ${shortHash(rep.policy.hash)}` : '–'],
          ]} />
        </Card>
      </div>
      <div className="grid-2">
        <Card title="Coordinator authorization checks"><Checks rows={rep.authorizationChecks} /></Card>
        <Card title="Owner node re-validation" subtitle="The owner node never takes the coordinator’s word alone."><Checks rows={rep.ownerChecks} /></Card>
      </div>
      {c && (
        <Card title="Consent" subtitle={`${num(c.eligible)} of ${num(c.total)} records had valid consent for ${purposeLabel(rep.purpose).toLowerCase()}`}>
          <SegmentedBar label="Consent" total={c.total} parts={[
            { key: 'valid', label: 'Included', value: c.eligible, color: '#0aac23' },
            { key: 'scope', label: 'Other purpose', value: c.outOfScope, color: '#9aa3af' },
            { key: 'missing', label: 'Missing', value: c.missing, color: '#fbb315', dark: true },
            { key: 'rejected', label: 'Declined', value: c.rejected, color: '#f18a59' },
            { key: 'revoked', label: 'Withdrawn', value: c.revoked, color: '#dc3c3d' },
            { key: 'expired', label: 'Expired', value: c.expired, color: '#6a4ce2' },
          ]} />
          {rep.cohort && (
            <div className="attrs">
              <div><span className="label">Attributes used</span><div className="chips">{rep.cohort.attributesUsed.map((a) => <Chip key={a} tone="good">{a}</Chip>)}</div></div>
              <div><span className="label">Withheld (incl. identifiers)</span><div className="chips">{rep.cohort.attributesWithheld.map((a) => <Chip key={a} icon={<Lock size={11} />}>{a}</Chip>)}</div></div>
            </div>
          )}
        </Card>
      )}
      <Card title="Output privacy checks" subtitle="Run by the owner node before anything is released.">
        {rep.checks.length ? <ChecksList checks={rep.checks} /> : <p className="muted">No output was produced, so output checks did not run.</p>}
      </Card>
      <Card title="Blocked operations on this resource">
        {rep.blockedOperations.length ? (
          <ul className="blocked-list">{rep.blockedOperations.map((b) => <li key={b.eventId}><ShieldX size={16} /><div><strong>{b.title}</strong><div className="muted small">{b.reason}</div></div><span className="mono muted small">{b.eventId}</span></li>)}</ul>
        ) : <p className="muted">Nothing has been blocked yet.</p>}
      </Card>
    </div>
  );
}

function Checks({ rows }: { rows: CheckRow[] }) {
  if (!rows?.length) return <p className="muted">Not reached.</p>;
  return <ul className="checklist">{rows.map((c, i) => <li key={i}>{c.passed ? <CircleCheck size={14} className="good-text" /> : <CircleX size={14} className="bad-text" />} <strong>{c.label}</strong> <span className="muted">{c.detail}</span></li>)}</ul>;
}

export function ChecksList({ checks }: { checks: PrivacyCheck[] }) {
  return (
    <ul className="checks-list">
      {checks.map((c) => {
        const r = RESULT[c.result];
        return <li key={c.id}><Status tone={r.tone} icon={r.icon}>{r.label}</Status><div><strong>{c.name}</strong> <span className="muted">· {c.plain}</span><div className="small">{c.detail}</div></div></li>;
      })}
    </ul>
  );
}
