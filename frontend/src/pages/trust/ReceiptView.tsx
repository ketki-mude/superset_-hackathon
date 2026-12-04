import { useState } from 'react';
import { Download, FileWarning, ShieldCheck, ShieldX, Stamp } from 'lucide-react';
import { api } from '../../api/client';
import type { Receipt } from '../../api/types';
import { useAction, useApi } from '../../state/live';
import { Button, Callout, Card, Empty, ErrorNote, Spinner, Status } from '../../components/ui';
import { dateTime, downloadText, purposeLabel } from '../../lib/format';

export function ReceiptView({ jobId: computationId }: { jobId: string | null }) {
  const { data: report, error } = useApi(computationId ? () => api.trust.report(computationId) : null, [computationId], { live: false });
  const receipt = report?.receipt ?? null;
  const [verdict, setVerdict] = useState<{ which: 'original' | 'tampered'; valid: boolean } | null>(null);
  const verify = useAction(async (r: Receipt, which: 'original' | 'tampered') => {
    const res = await api.trust.verifyReceipt(r);
    setVerdict({ which, valid: res.valid });
  });

  if (!computationId) return <Card><Empty title="No computation yet">Receipts are issued for every computation, released or blocked.</Empty></Card>;
  if (error) return <Card><Empty title="No receipt">{error}</Empty></Card>;
  if (!report) return <Spinner label="Loading receipt…" />;
  if (!receipt) return <Card><Empty title="No receipt yet">This job has not reached the owner node.</Empty></Card>;
  const r = receipt;
  const tampered: Receipt = { ...r, output: { ...r.output, hash: 'sha256:' + '0'.repeat(64) } };

  return (
    <div className="stack">
      <div className="page-intro">
        <h1>Computation trust receipt</h1>
        <p>A signed record of who computed what, under which policy, with which checks, and what was released. Anyone with the receipt can verify the signature.</p>
      </div>
      <div className="grid-main-side">
        <article className="receipt">
          <header className="receipt-head">
            <Stamp size={22} />
            <div>
              <div className="receipt-kicker">TrustCompute receipt · {r.receiptVersion}</div>
              <h2>{r.computationId}</h2>
              <div className="muted small">Issued {dateTime(r.issuedAt)}</div>
            </div>
            <Status tone={r.outcome === 'released' ? 'good' : 'bad'}>{r.outcome === 'released' ? 'Released' : 'Blocked'}</Status>
          </header>
          <dl className="receipt-grid">
            <Row k="Resource owner" v={`${r.resourceOwner.name}, ${r.resourceOwner.organization}`} />
            <Row k="Authorized client" v={`${r.client.name}, ${r.client.organization}`} />
            <Row k="Resource" v={`${r.resource.title} (${r.resource.id})`} />
            <Row k="Approved purpose" v={purposeLabel(r.purpose)} />
            <Row k="Algorithm" v={`${r.algorithm.name} v${r.algorithm.version}`} mono={r.algorithm.codeHash} />
            <Row k="Policy" v={`${r.policy.id} v${r.policy.version}`} mono={r.policy.hash ?? undefined} />
            <Row k="Authorization" v={`${r.authorization.decision ?? '–'} via ${r.authorization.basis?.replace('_', ' ') ?? '–'} ${r.authorization.reference ?? ''}`} />
            <Row k="Approval references" v={r.authorization.approvalReferences.length ? r.authorization.approvalReferences.join(', ') : 'None'} />
            <Row k="Consent" v={r.consent.validated ? `Validated · ${r.consent.eligible} eligible · excluded ${Object.entries(r.consent.excluded ?? {}).map(([k, v]) => `${v} ${k}`).join(', ')}` : 'Not reached'} mono={r.consent.snapshotHash} />
            <Row k="Execution" v={`${r.execution.location} · ${r.execution.recordsProcessed} records processed · ${r.execution.recordsTransferred} transferred`} />
            <Row k="Privacy checks" v={r.privacyChecks.length ? r.privacyChecks.map((c) => `${c.name}: ${c.result}`).join(' · ') : 'Not reached'} />
            <Row k="Output" v={r.output.released ? `Released · ${r.output.suppressedCells} cells hidden` : `Not released: ${r.output.reason}`} mono={r.output.hash} />
                        <Row k="Signature" v={`${r.signature.algorithm} · signer ${r.signature.signer} · key ${r.signature.publicKeyFingerprint}`} mono={r.signature.value} />
          </dl>
          <footer className="receipt-foot">{r.statement}</footer>
        </article>

        <div className="stack">
          <Card title="Verify this receipt" tone="trust">
            <div className="stack-s">
              <Button variant="primary" icon={<ShieldCheck size={16} />} loading={verify.pending} onClick={() => verify.run(r, 'original')}>
                Verify signature
              </Button>
              <Button variant="secondary" icon={<FileWarning size={16} />} loading={verify.pending} onClick={() => verify.run(tampered, 'tampered')}>
                Tamper test: alter the output hash
              </Button>
              {verdict && (
                <Callout tone={verdict.valid ? 'good' : 'bad'} icon={verdict.valid ? <ShieldCheck size={16} /> : <ShieldX size={16} />} title={verdict.valid ? 'Signature valid' : 'Signature invalid'}>
                  {verdict.which === 'original'
                    ? verdict.valid
                      ? 'This receipt is exactly as the owner node signed it.'
                      : 'This receipt does not match its signature.'
                    : verdict.valid
                      ? 'Unexpected: the altered receipt verified.'
                      : 'Changing a single field breaks the signature, so the receipt can’t be quietly edited.'}
                </Callout>
              )}
              <ErrorNote error={verify.error} />
              <Button variant="ghost" icon={<Download size={16} />} onClick={() => downloadText(`${r.computationId}-receipt.json`, JSON.stringify(r, null, 2))}>
                Download receipt (JSON)
              </Button>
            </div>
          </Card>
          <Card title="What a receipt proves">
            <ul className="list">
              <li>Which algorithm version and policy version were used.</li>
              <li>That consent was checked, and how many records were excluded.</li>
              <li>Which privacy checks ran, and the hash of what was released.</li>
            </ul>
            <div className="label">What it does not prove</div>
            <ul className="list">
              <li>It doesn't guarantee anonymity or remove every privacy risk.</li>
              <li>It doesn't certify regulatory compliance.</li>
              <li>The signing key belongs to the demo node, not to a certified authority.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: string }) {
  return (
    <div className="receipt-row">
      <dt>{k}</dt>
      <dd>
        {v}
        {mono && <code className="receipt-mono">{mono.replace('sha256:', 'sha256 ').slice(0, 80)}{mono.length > 80 ? '…' : ''}</code>}
      </dd>
    </div>
  );
}
