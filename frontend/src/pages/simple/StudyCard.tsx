// What the research is about, and the approved metadata the agent found.
// Everything here is published metadata or a synthetic preview: no real records.
import { useState } from 'react';
import { BadgeCheck, ChevronRight, Database, FlaskConical, Lock, MapPin } from 'lucide-react';
import { api } from '../../api/client';
import { useApi } from '../../state/live';
import { purposeLabel } from '../../lib/format';

export function StudyCard({ resourceId }: { resourceId: string }) {
  const { data: r } = useApi(() => api.client.resource(resourceId), [resourceId], { live: false });
  const [preview, setPreview] = useState(false);
  if (!r) return null;
  const algo = r.algorithms[0];
  const label = (n: string) => r.dataset.schema.find((a) => a.name === n)?.label ?? n;
  const attrs = r.dataset.schema.filter((a) => a.role !== 'identifier');
  const cols = attrs.slice(0, 7);
  return (
    <div className="s-study">
      <div className="s-study-head">
        <div>
          <div className="s-study-kicker">The study the agent found</div>
          <h3>{r.listing.title}</h3>
          <div className="s-study-by">
            {r.owner.name}, {r.owner.org}
            {r.owner.credential?.status === 'verified' && <span className="s-pill-green s-pill-inline"><BadgeCheck size={13} /> Verified</span>}
          </div>
        </div>
        <span className="s-study-loc"><MapPin size={14} /> Data stays at {r.owner.org.replace(' of Metabolic Health', '')}</span>
      </div>

      <p className="s-study-summary">{r.listing.summary}</p>

      <div className="s-study-grid">
        <div>
          <div className="s-meta-label">What it set out to do</div>
          <ul className="s-meta-list">{r.listing.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
          <div className="s-meta-label">What the researcher already found</div>
          <ul className="s-meta-list">{r.listing.findings.map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
        <div className="s-meta-facts">
          {algo && (
            <div className="s-fact">
              <span className="s-fact-k">Reusable algorithm</span>
              <span className="s-fact-v">{algo.name} <span className="s-muted">v{algo.version}</span></span>
              <span className="s-fact-sub">Uses {algo.inputs.map(label).join(' and ')}</span>
            </div>
          )}
          <div className="s-fact">
            <span className="s-fact-k">Dataset</span>
            <span className="s-fact-v"><Database size={14} /> {r.dataset.recordCount.toLocaleString()} {r.dataset.subjectLabel}s · {attrs.length} attributes</span>
            <span className="s-fact-sub">{attrs.map((a) => a.label).join(', ')}</span>
          </div>
          <div className="s-fact">
            <span className="s-fact-k">Allowed purposes</span>
            <span className="s-fact-sub">{r.policy.purposes.map(purposeLabel).join(' · ')}</span>
          </div>
          <div className="s-fact">
            <span className="s-fact-k">Patient IDs</span>
            <span className="s-fact-sub"><Lock size={12} /> Never shared, never sent to the AI</span>
          </div>
        </div>
      </div>

      {r.preview && (
        <>
          <button className="s-disclosure s-disclosure-tight" onClick={() => setPreview((p) => !p)}>
            <ChevronRight size={16} className={preview ? 's-rot' : ''} /> {preview ? 'Hide' : 'Show'} synthetic preview ({r.preview.sample.length} fictional rows)
          </button>
          {preview && (
            <div className="s-preview">
              <div className="s-preview-banner"><FlaskConical size={14} /> Synthetic rows made from approved averages. Not real patients.</div>
              <table>
                <thead><tr>{cols.map((c) => <th key={c.name}>{c.label}</th>)}</tr></thead>
                <tbody>
                  {r.preview.sample.map((row, i) => (
                    <tr key={i}>{cols.map((c) => <td key={c.name}>{typeof row[c.name] === 'boolean' ? (row[c.name] ? 'Yes' : 'No') : String(row[c.name] ?? '–')}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
