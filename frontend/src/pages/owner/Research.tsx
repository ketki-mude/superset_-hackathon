import { useState } from 'react';
import { BadgeCheck, CloudUpload, Cpu, Database, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../../api/client';
import type { OwnerNodeView, ResourceMeta } from '../../api/types';
import { useAction } from '../../state/live';
import { Badge, Button, Callout, Card, Chip, ErrorNote, Field, KeyValues, Status } from '../../components/ui';
import { SyntheticSample, SchemaTable, AggregatesList } from '../../components/DatasetViews';
import { dateTime, shortHash } from '../../lib/format';

const fromNode = <Badge tone="brand" icon={<Cpu size={12} />}>From your node</Badge>;

export function ResearchTab({ node, initial: resource, onChanged }: { node: OwnerNodeView; initial: ResourceMeta; onChanged: () => void }) {
  const L = resource.listing;
  const [title, setTitle] = useState(L.title);
  const [summary, setSummary] = useState(L.summary);
  const [findings, setFindings] = useState(L.findings.join('\n'));
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
  const publish = useAction(async () => {
    await api.owner.publish(resource.id, { title: title.trim(), summary: summary.trim(), findings: lines(findings) });
    onChanged();
  });
  const regen = useAction(async () => {
    await api.owner.preview(resource.id);
    onChanged();
  });
  const ds = resource.dataset;
  const draft = resource.status === 'draft';

  return (
    <div className="stack">
      <div className="page-intro">
        <h1>{draft ? 'Publish your research' : 'My research'}</h1>
        <p>Publishing shares a description, your algorithms and your dataset’s structure. <strong>Your {ds.recordCount.toLocaleString()} records are never uploaded.</strong> They stay in {ds.location.label}, where approved computations run.</p>
      </div>
      {draft ? (
        <Callout tone="info" title="Draft: not visible to anyone yet">Everything marked “From your node” was filled in automatically by your connected node. Review the description, then publish.</Callout>
      ) : (
        <Callout tone="good" title="Published to the TrustCompute catalog">Discoverable by verified researchers and their agents. Records uploaded: 0. Node sync: {node.coordinator.connected ? `connected, last published ${dateTime(node.coordinator.lastPublishedAt)}` : 'not connected'}.</Callout>
      )}

      <div className="grid-main-side">
        <div className="stack">
          <Card title="Research details" subtitle="What clients and their agents read.">
            <div className="form">
              <Field label="Research title"><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
              <Field label="Description"><textarea rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
              <Field label="Existing findings" hint="One per line. Your published conclusions."><textarea rows={3} value={findings} onChange={(e) => setFindings(e.target.value)} /></Field>
            </div>
          </Card>
          <Card title={<>Allowlisted algorithms {fromNode}</>} subtitle="Only these can run on your data. Clients see descriptions, not code.">
            <div className="stack-s">
              {resource.algorithms.map((a) => (
                <div key={a.id} className="algo">
                  <div className="algo-name">{a.name} <span className="muted">v{a.version}</span> <code>{shortHash(a.codeHash)}</code></div>
                  <div className="muted small">{a.description}</div>
                  <div className="chips">{a.inputs.map((i) => <Chip key={i}>{ds.schema.find((s) => s.name === i)?.label ?? i}</Chip>)}</div>
                </div>
              ))}
            </div>
          </Card>
          <Card title={<>Dataset structure {fromNode}</>} subtitle={`${ds.name} · ${ds.recordCount.toLocaleString()} records · ${ds.schema.length} attributes`}>
            <SchemaTable schema={ds.schema} />
          </Card>
        </div>

        <div className="stack">
          <Card tone="owner">
            <div className="publish-box">
              <div className="publish-flow" aria-hidden>
                <span><Database size={16} /> {ds.recordCount.toLocaleString()} records</span>
                <span className="publish-stays"><Lock size={14} /> stay on your node</span>
                <span><CloudUpload size={16} /> metadata only</span>
              </div>
              <Button variant="primary" size="lg" icon={<ShieldCheck size={18} />} loading={publish.pending} onClick={() => publish.run()} disabled={!title.trim()}>{draft ? 'Publish to catalog' : 'Save changes'}</Button>
              <ErrorNote error={publish.error ?? regen.error} />
            </div>
          </Card>
          <Card title="Institution and node">
            <KeyValues columns={1} items={[
              ['Institution', node.owner.org],
              ['Credential', <span key="c"><BadgeCheck size={14} className="good-text" /> {node.owner.credential.id} · verified (simulated registry)</span>],
              ['Owner node', `${node.node.label} · ${node.node.nodeId}`],
              ['Receipt signing key', <code key="k">{shortHash(node.node.signingKeyFingerprint, 16)}</code>],
            ]} />
          </Card>
          <Card title="Synthetic preview" subtitle="Five fictional rows so clients understand the structure." actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} loading={regen.pending} onClick={() => regen.run()}>Regenerate</Button>}>
            {resource.preview ? (
              <>
                <SyntheticSample sample={resource.preview.sample} schema={ds.schema} compact />
                <AggregatesList aggregates={resource.preview.aggregates} />
              </>
            ) : <p className="muted">No preview.</p>}
          </Card>
          <Card title="Your other research on this node">
            <ul className="legend-list">
              {node.resources.filter((r) => r.id !== resource.id).map((r) => (
                <li key={r.id}><strong>{r.listing.title}</strong> <Status tone={r.status === 'published' ? 'good' : 'neutral'}>{r.status}</Status></li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
