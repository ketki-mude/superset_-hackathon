import { useState } from 'react';
import { Save, Zap } from 'lucide-react';
import { api } from '../../api/client';
import type { Mode, Operation, ResourceMeta, Policy } from '../../api/types';
import { useAction } from '../../state/live';
import { Button, Callout, Card, ErrorNote, Field, cx } from '../../components/ui';
import { MODE_COPY, OPERATION_COPY, purposeLabel, shortHash } from '../../lib/format';

const OPS: Operation[] = ['research_discovery', 'algorithm_view', 'algorithm_reuse', 'compute', 'dataset_access', 'dataset_download'];
const ALL_PURPOSES = ['diabetes-research', 'public-health-research', 'methods-validation', 'commercial-research', 'marketing'];

export function PermissionsTab({ resource, onChanged }: { resource: ResourceMeta; onChanged: () => void }) {
  const p = resource.policy;
  const [modes, setModes] = useState<Record<Operation, Mode>>(Object.fromEntries(OPS.map((o) => [o, p.operations[o]?.mode ?? 'deny'])) as Record<Operation, Mode>);
  const [purposes, setPurposes] = useState<string[]>(p.purposes);
  const [duration, setDuration] = useState(p.accessDurationDays);
  const [minCohort, setMinCohort] = useState(p.privacy.minCohortSize);
  const [saved, setSaved] = useState<Policy | null>(null);
  const save = useAction(async () => {
    const next = await api.owner.updatePolicy(resource.id, { purposes, accessDurationDays: duration, operations: Object.fromEntries(OPS.map((o) => [o, { mode: modes[o] }])) as Policy['operations'], privacy: { ...p.privacy, minCohortSize: minCohort } });
    setSaved(next);
    onChanged();
  });

  return (
    <div className="stack">
      <div className="page-intro">
        <h1>Sharing permissions · {resource.listing.title}</h1>
        <p>Each kind of access is decided separately. Publishing never grants access to the data or the algorithm by itself. These rules are enforced by the owner node and the coordinator, the same way every time.</p>
      </div>
      <div className="grid-main-side">
        <Card title="What clients and agents can do">
          <div className="perm-list">
            {OPS.map((op) => (
              <div className="perm" key={op}>
                <div>
                  <div className="perm-title">{OPERATION_COPY[op].label}</div>
                  <div className="muted small">{OPERATION_COPY[op].plain}</div>
                  {modes[op] === 'auto' && <div className="perm-sp"><Zap size={13} /> {p.operations[op]?.description ?? MODE_COPY.auto.plain}</div>}
                  {modes[op] === 'deny' && p.operations[op]?.reason && <div className="muted small">Reason shown to clients: {p.operations[op]?.reason}</div>}
                </div>
                <div className="seg seg-wide" role="radiogroup" aria-label={OPERATION_COPY[op].label}>
                  {(['allow', 'auto', 'approval', 'deny'] as Mode[]).map((m) => (
                    <button key={m} role="radio" aria-checked={modes[op] === m} className={cx(modes[op] === m && 'seg-on', m === 'deny' && modes[op] === m && 'seg-deny')} onClick={() => setModes({ ...modes, [op]: m })} title={MODE_COPY[m].plain}>{MODE_COPY[m].label}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <div className="stack">
          <Card title="Permitted purposes">
            <div className="stack-s">
              {ALL_PURPOSES.map((x) => (
                <label className="check" key={x}><input type="checkbox" checked={purposes.includes(x)} onChange={(e) => setPurposes(e.target.checked ? [...purposes, x] : purposes.filter((y) => y !== x))} /><span>{purposeLabel(x)}</span></label>
              ))}
            </div>
          </Card>
          <Card title="Terms and privacy">
            <div className="form">
              <Field label="Access duration"><select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>{[30, 60, 90, 180].map((d) => <option key={d} value={d}>{d} days</option>)}</select></Field>
              <Field label="Minimum group size" hint="Smaller groups are hidden; smaller cohorts are blocked."><input type="number" min={2} max={100} value={minCohort} onChange={(e) => setMinCohort(Number(e.target.value))} /></Field>
            </div>
          </Card>
          <Card tone="owner">
            <div className="stack-s">
              <div className="muted small">Policy v{p.version} · fingerprint <code>{shortHash(p.id)}</code></div>
              <Callout tone="neutral" title="Demo defaults">Algorithm reuse and computation need your approval. Raw dataset download is prohibited.</Callout>
              <Button variant="primary" icon={<Save size={16} />} loading={save.pending} onClick={() => save.run()} disabled={!purposes.length}>Save permissions</Button>
              {saved && <div className="good-text small">Saved as policy v{saved.version} and synced to the coordinator.</div>}
              <ErrorNote error={save.error} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
