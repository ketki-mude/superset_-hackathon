import { FlaskConical, Lock } from 'lucide-react';
import type { Aggregate, Preview, SchemaAttr } from '../api/types';
import { Badge, cx } from './ui';
import { num } from '../lib/format';

export function SchemaTable({ schema, highlight = [] }: { schema: SchemaAttr[]; highlight?: string[] }) {
  return (
    <table className="table table-compact">
      <thead>
        <tr>
          <th>Attribute</th>
          <th>Type</th>
          <th>Description</th>
          <th>Sensitivity</th>
        </tr>
      </thead>
      <tbody>
        {schema.map((a) => (
          <tr key={a.name} className={cx(highlight.includes(a.name) && 'row-hl')}>
            <td>
              <strong>{a.label}</strong>
              <div className="mono muted small">{a.name}</div>
            </td>
            <td>{a.type}{a.unit ? ` · ${a.unit}` : ''}</td>
            <td className="muted">{a.description}</td>
            <td>
              {a.role === 'identifier' ? (
                <Badge tone="bad" icon={<Lock size={12} />}>Identifier, never shared</Badge>
              ) : a.sensitive ? (
                <Badge tone="warn">Sensitive</Badge>
              ) : (
                <Badge>Standard</Badge>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const show = (v: unknown) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : typeof v === 'number' ? num(v, 1) : String(v));

export function SyntheticSample({ sample, schema, compact }: { sample: Preview['sample']; schema: SchemaAttr[]; compact?: boolean }) {
  const cols = schema.filter((a) => a.role !== 'identifier');
  const idCol = schema.find((a) => a.role === 'identifier');
  return (
    <div className="synthetic">
      <div className="synthetic-banner">
        <FlaskConical size={14} /> <strong>Synthetic records</strong>: generated from approved aggregates. They are not real people and do not come from real rows.
      </div>
      <div className="table-scroll">
        <table className={cx('table', 'table-compact', compact && 'table-tiny')}>
          <thead>
            <tr>
              <th>{idCol ? 'Synthetic ID' : '#'}</th>
              {cols.map((c) => (
                <th key={c.name} className={c.type === 'number' || c.type === 'integer' ? 'num' : undefined}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sample.map((row, i) => (
              <tr key={i}>
                <td className="mono">{idCol ? String(row[idCol.name]) : i + 1}</td>
                {cols.map((c) => (
                  <td key={c.name} className={c.type === 'number' || c.type === 'integer' ? 'num' : undefined}>{show(row[c.name])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AggregatesList({ aggregates }: { aggregates: Aggregate[] }) {
  return (
    <div className="aggregates">
      <div className="label">Approved aggregates</div>
      <ul>
        {aggregates.map((a) => (
          <li key={a.attribute}>
            <span>{a.label}</span>
            <span className="muted">
              {a.kind === 'numeric' && `mean ${num(a.mean, 1)}${a.unit ? ` ${a.unit}` : ''} · typical ${a.typicalRange?.[0]}–${a.typicalRange?.[1]}`}
              {a.kind === 'rate' && `${num(a.ratePct, 1)}% yes`}
              {a.kind === 'category' && a.categories?.map((c) => `${c.value} ${c.sharePct ?? '<min'}%`).join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
