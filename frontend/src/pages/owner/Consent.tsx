import { useState } from 'react';
import { Lock, Search, UserX } from 'lucide-react';
import { api } from '../../api/client';
import type { ResourceMeta } from '../../api/types';
import { useAction, useApi } from '../../state/live';
import { Button, Callout, Card, ErrorNote, Spinner, Status } from '../../components/ui';
import { SegmentedBar, StatTile } from '../../components/charts';
import { date, num, purposeLabel } from '../../lib/format';

const COLORS = { valid: '#0aac23', outOfScope: '#9aa3af', missing: '#fbb315', rejected: '#f18a59', revoked: '#dc3c3d', expired: '#6a4ce2' };
const STATUS = {
  valid: <Status tone="good">Valid</Status>,
  out_of_scope: <Status tone="neutral">Other purpose only</Status>,
  missing: <Status tone="warn">Missing</Status>,
  rejected: <Status tone="bad">Declined</Status>,
  revoked: <Status tone="bad">Withdrawn</Status>,
  expired: <Status tone="warn">Expired</Status>,
};

export function ConsentTab({ resource }: { resource: ResourceMeta }) {
  const [purpose, setPurpose] = useState(resource.policy.purposes[0]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [lastChange, setLastChange] = useState<string | null>(null);
  const PAGE = 10;
  const { data, error } = useApi(() => api.owner.consent(resource.id, { purpose, q: query || undefined, limit: PAGE, offset: page * PAGE }), [purpose, query, page]);
  const withdraw = useAction(async (cohort: string) => {
    const out = await api.owner.revokeConsent(resource.id, { cohort });
    setLastChange(`${out.changed} synthetic patients in “${cohort}” withdrew consent.`);
  });
  const c = data?.byPurpose.find((b) => b.purpose === purpose);

  return (
    <div className="stack">
      <div className="page-intro">
        <h1>Data-subject consent</h1>
        <p>Every computation checks consent for its purpose. People without valid consent are left out automatically: missing, declined, withdrawn or expired consent, or consent for a different purpose.</p>
      </div>
      <Callout tone="neutral" icon={<Lock size={16} />} title="Owner-only view, served by your own node">Consent records stay in {data?.location.label ?? 'your environment'}. The coordinator, clients and the AI agent only ever see counts.</Callout>
      <div className="grid-main-side">
        <Card title="Consent for a purpose" actions={<select value={purpose} onChange={(e) => { setPurpose(e.target.value); setPage(0); }}>{resource.policy.purposes.map((p) => <option key={p} value={p}>{purposeLabel(p)}</option>)}</select>}>
          {!c ? <Spinner /> : (
            <div className="stack-s">
              <div className="stats-row">
                <StatTile label="Eligible records" value={num(c.eligible)} sub={`of ${num(c.total)} patients`} tone="good" />
                <StatTile label="Excluded" value={num(c.total - c.eligible)} sub="never reach any algorithm" />
              </div>
              <SegmentedBar label="Consent" total={c.total} parts={[
                { key: 'valid', label: 'Valid', value: c.eligible, color: COLORS.valid },
                { key: 'scope', label: 'Other purpose only', value: c.outOfScope, color: COLORS.outOfScope },
                { key: 'missing', label: 'Missing', value: c.missing, color: COLORS.missing, dark: true },
                { key: 'rejected', label: 'Declined', value: c.rejected, color: COLORS.rejected },
                { key: 'revoked', label: 'Withdrawn', value: c.revoked, color: COLORS.revoked },
                { key: 'expired', label: 'Expired', value: c.expired, color: COLORS.expired },
              ]} />
            </div>
          )}
        </Card>
        <Card title="Withdraw consent for a cohort" subtitle="Demonstration control on synthetic patients." tone="owner">
          {data ? (
            <div className="stack-s">
              {data.cohorts.map((co) => (
                <div key={co.cohort} className="row between">
                  <div><strong>{co.cohort}</strong><div className="muted small">{num(co.total)} patients · {num(co.valid)} currently valid for {purposeLabel(purpose).toLowerCase()}</div></div>
                  <Button size="sm" variant={co.valid ? 'danger' : 'ghost'} icon={<UserX size={14} />} disabled={!co.valid} loading={withdraw.pending} onClick={() => withdraw.run(co.cohort)}>{co.valid ? 'Withdraw' : 'Withdrawn'}</Button>
                </div>
              ))}
              {lastChange && <Callout tone="warn" title="Consent withdrawn">{lastChange} The next computation excludes them. Clients see a lower count, never who.</Callout>}
              <ErrorNote error={withdraw.error} />
            </div>
          ) : <Spinner />}
        </Card>
      </div>
      <Card title="Consent records" subtitle={data ? `${num(data.matching)} records` : undefined} actions={<div className="search"><Search size={14} /><input placeholder="Search ID" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} /></div>}>
        <ErrorNote error={error} />
        {data && (
          <>
            <table className="table">
              <thead><tr><th>Synthetic patient</th><th>Cohort</th><th>For {purposeLabel(purpose).toLowerCase()}</th><th>Purposes</th><th>Expires</th></tr></thead>
              <tbody>
                {data.records.map((r) => (
                  <tr key={r.subjectId}>
                    <td className="mono">{r.subjectId}</td>
                    <td className="small">{r.cohort}</td>
                    <td>{STATUS[r.forPurpose]}</td>
                    <td className="muted small">{r.purposes.length ? r.purposes.map(purposeLabel).join(', ') : '–'}</td>
                    <td className="muted small">{date(r.expiresAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="pager">
              <Button size="sm" variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
              <span className="muted small">Page {page + 1} of {Math.max(1, Math.ceil(data.matching / PAGE))}</span>
              <Button size="sm" variant="ghost" disabled={(page + 1) * PAGE >= data.matching} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
