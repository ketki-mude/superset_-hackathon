import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import type { Correlation, ResultTable, TableRow } from '../api/types';
import { cx } from './ui';
import { num } from '../lib/format';

// Chart colour roles (light mode). Validated with the dataviz palette checker:
// series blue and diverging red pass lightness, chroma, CVD and contrast checks.
const SERIES = '#257de0';
const POS = '#ec4647';
const NEG = '#257de0';
const RAMP = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96'];

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(480);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(260, entry.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return step * exp;
}

const fmtValue = (v: number | null, unit: string) => (v === null ? 'hidden' : `${num(v, 1)}${unit === '%' ? '%' : ''}`);

/** Figure frame with a chart/table toggle: every chart has a table twin. */
export function ChartFrame({ title, subtitle, children, table, footnote, className }: { title: string; subtitle?: ReactNode; children: ReactNode; table: ReactNode; footnote?: ReactNode; className?: string }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return (
    <figure className={cx('chart', className)}>
      <figcaption className="chart-head">
        <div>
          <div className="chart-title">{title}</div>
          {subtitle && <div className="chart-sub">{subtitle}</div>}
        </div>
        <div className="seg" role="group" aria-label="View">
          <button className={cx(view === 'chart' && 'seg-on')} onClick={() => setView('chart')}>Chart</button>
          <button className={cx(view === 'table' && 'seg-on')} onClick={() => setView('table')}>Table</button>
        </div>
      </figcaption>
      <div className="chart-body">{view === 'chart' ? children : table}</div>
      {footnote && <div className="chart-foot">{footnote}</div>}
    </figure>
  );
}

export function RowsTable({ rows, groupLabel, valueLabel, unit }: { rows: TableRow[]; groupLabel: string; valueLabel: string; unit: string }) {
  return (
    <table className="table table-compact">
      <thead>
        <tr>
          <th>{groupLabel}</th>
          <th className="num">People</th>
          <th className="num">{valueLabel}{unit && unit !== '%' ? ` (${unit})` : ''}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <td>{r.group}{r.col ? ` · ${r.col}` : ''}</td>
            <td className="num">{r.n === null ? 'fewer than minimum' : num(r.n)}</td>
            <td className="num">{r.suppressed ? <span className="muted"><Lock size={12} /> hidden</span> : fmtValue(r.value, unit)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Vertical columns for ordered groups, single series (no legend: the title names it). */
export function ColumnChart({ table, height = 210 }: { table: ResultTable; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const rows = table.rows;
  const m = { top: 24, right: 8, bottom: 34, left: 44 };
  const w = width - m.left - m.right;
  const h = height - m.top - m.bottom;
  const max = niceMax(Math.max(1, ...rows.map((r) => r.value ?? 0)) * 1.1);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const slot = w / rows.length;
  const bw = Math.min(24, slot * 0.5);
  const y = (v: number) => m.top + h - (v / max) * h;
  return (
    <div className="chart-plot" ref={ref} onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" aria-label={`${table.title}. ${rows.map((r) => `${r.group}: ${fmtValue(r.value, table.unit)}`).join('; ')}`}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} className={i === 0 ? 'axis-base' : 'axis-grid'} />
            <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="axis-tick">
              {num(t, max < 10 ? 1 : 0)}{table.unit === '%' ? '%' : ''}
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const cx0 = m.left + slot * i + slot / 2;
          const v = r.value ?? 0;
          const top = y(v);
          const barH = m.top + h - top;
          const rad = Math.min(4, barH);
          const x0 = cx0 - bw / 2;
          const path = r.suppressed || r.value === null || barH <= 0 ? null : `M${x0},${m.top + h} V${top + rad} Q${x0},${top} ${x0 + rad},${top} H${x0 + bw - rad} Q${x0 + bw},${top} ${x0 + bw},${top + rad} V${m.top + h} Z`;
          return (
            <g key={i}>
              {path && <path d={path} fill={SERIES} opacity={hover === null || hover === i ? 1 : 0.45} />}
              {r.suppressed ? (
                <text x={cx0} y={m.top + h - 8} textAnchor="middle" className="axis-tick muted-text">hidden</text>
              ) : (
                <text x={cx0} y={top - 6} textAnchor="middle" className="bar-label">{fmtValue(r.value, table.unit)}</text>
              )}
              <text x={cx0} y={height - m.bottom + 18} textAnchor="middle" className="axis-tick">{r.group}</text>
              <rect
                x={m.left + slot * i}
                y={m.top}
                width={slot}
                height={h}
                fill="transparent"
                tabIndex={0}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                aria-label={`${r.group}: ${fmtValue(r.value, table.unit)}, ${r.n === null ? 'group too small to show' : `${r.n} people`}`}
              />
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="tooltip" style={{ left: Math.min(width - 150, Math.max(0, m.left + slot * hover + slot / 2 - 70)), top: 0 }}>
          <div className="tooltip-value">{rows[hover].suppressed ? 'Hidden for privacy' : fmtValue(rows[hover].value, table.unit)}</div>
          <div className="tooltip-label">{rows[hover].group}</div>
          <div className="tooltip-label">{rows[hover].n === null ? `Fewer than the minimum group size` : `${num(rows[hover].n)} people`}</div>
        </div>
      )}
    </div>
  );
}

/** Correlations as diverging bars around zero. Blue = negative, red = positive. */
export function DivergingBars({ items }: { items: Correlation[] }) {
  const max = Math.max(0.5, niceMax(Math.max(...items.map((c) => Math.abs(c.r ?? 0)))));
  return (
    <div className="diverging">
      <div className="diverging-legend" aria-hidden>
        <span><i style={{ background: NEG }} /> Negative (moves opposite)</span>
        <span><i style={{ background: POS }} /> Positive (moves together)</span>
      </div>
      {items.map((c) => {
        const r = c.r ?? 0;
        const pct = (Math.abs(r) / max) * 50;
        return (
          <div className="diverging-row" key={c.id} tabIndex={0} title={`${c.label}: r = ${c.r ?? 'withheld'}${c.p != null ? `, p ${c.p === '<0.001' ? '< 0.001' : `= ${c.p}`}` : ''}`}>
            <div className="diverging-label">{c.label}</div>
            <div className="diverging-track">
              <div className="diverging-zero" />
              {c.r !== null && (
                <div
                  className={cx('diverging-bar', r < 0 ? 'neg' : 'pos')}
                  style={{ width: `${pct}%`, left: r < 0 ? `${50 - pct}%` : '50%', background: r < 0 ? NEG : POS }}
                />
              )}
            </div>
            <div className="diverging-value">{c.r === null ? 'withheld' : `r = ${c.r}`}</div>
          </div>
        );
      })}
      <div className="diverging-axis" aria-hidden>
        <span>−{max}</span>
        <span>0</span>
        <span>+{max}</span>
      </div>
    </div>
  );
}

export function CorrelationTable({ items }: { items: Correlation[] }) {
  return (
    <table className="table table-compact">
      <thead>
        <tr>
          <th>Pair</th>
          <th className="num">r</th>
          <th className="num">p</th>
          <th className="num">Records</th>
        </tr>
      </thead>
      <tbody>
        {items.map((c) => (
          <tr key={c.id}>
            <td>{c.label}</td>
            <td className="num">{c.r ?? 'withheld'}</td>
            <td className="num">{c.p == null ? '–' : c.p === '<0.001' ? '< 0.001' : c.p}</td>
            <td className="num">{num(c.n)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Two-way grid (sequential blue). Hidden cells are shown as locked, never as zero. */
export function Heatmap({ table }: { table: ResultTable }) {
  const cols = [...new Set(table.rows.map((r) => r.col!))];
  const groups = [...new Set(table.rows.map((r) => r.group))];
  const values = table.rows.filter((r) => r.value !== null).map((r) => r.value as number);
  const max = Math.max(1, ...values);
  const color = (v: number) => RAMP[Math.min(RAMP.length - 1, Math.round((v / max) * (RAMP.length - 1)))];
  const dark = (v: number) => Math.round((v / max) * (RAMP.length - 1)) >= 6;
  return (
    <div className="heatmap">
      <div className="heatmap-grid" style={{ gridTemplateColumns: `minmax(92px, auto) repeat(${cols.length}, minmax(56px, 1fr))` }}>
        <div className="heatmap-corner">{table.groupLabel} ↓ / {table.colLabel} →</div>
        {cols.map((c) => (
          <div key={c} className="heatmap-col">{c}</div>
        ))}
        {groups.map((g) => (
          <div key={g} className="heatmap-rowwrap">
            <div className="heatmap-row">{g}</div>
            {cols.map((c) => {
              const cell = table.rows.find((r) => r.group === g && r.col === c)!;
              const hidden = cell.suppressed || cell.value === null;
              return (
                <div
                  key={c}
                  tabIndex={0}
                  className={cx('heatmap-cell', hidden && 'heatmap-hidden')}
                  style={hidden ? undefined : { background: color(cell.value!), color: dark(cell.value!) ? '#fff' : '#0b0b0b' }}
                  title={hidden ? `${g} · ${c}: hidden (${cell.suppressionReason ?? 'small group'})` : `${g} · ${c}: ${fmtValue(cell.value, table.unit)} of ${cell.n} people`}
                >
                  {hidden ? <><Lock size={12} aria-hidden /> hidden</> : fmtValue(cell.value, table.unit)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="scale-legend" aria-hidden>
        <span>0%</span>
        <div className="scale-ramp" style={{ background: `linear-gradient(90deg, ${RAMP.join(',')})` }} />
        <span>{num(max, 1)}%</span>
        <span className="scale-hidden"><Lock size={12} /> hidden to protect small groups</span>
      </div>
    </div>
  );
}

/** One whole split into parts (≤ 6). Statuses use status colours plus a named legend. */
export function SegmentedBar({ parts, total, label }: { parts: { key: string; label: string; value: number; color: string; dark?: boolean }[]; total: number; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  return (
    <div className="segbar-wrap" ref={ref}>
      <div className="segbar" role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${p.value}`).join(', ')}`}>
        {parts.filter((p) => p.value > 0).map((p) => {
          const share = p.value / total;
          const fits = share * width > 44;
          return (
            <div key={p.key} className="segbar-part" style={{ flexGrow: p.value, background: p.color, color: p.dark ? '#0b0b0b' : '#fff' }} title={`${p.label}: ${num(p.value)} (${num(share * 100, 1)}%)`} tabIndex={0}>
              {fits && <span>{num(share * 100, 0)}%</span>}
            </div>
          );
        })}
      </div>
      <div className="segbar-legend">
        {parts.map((p) => (
          <span key={p.key}>
            <i style={{ background: p.color }} /> {p.label} <strong>{num(p.value)}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

export function StatTile({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'bad' | 'warn' | 'brand' | 'client' }) {
  return (
    <div className={cx('stat', tone && `stat-${tone}`)}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

export const CONSENT_COLORS = { valid: '#0aac23', outOfScope: '#9aa3af', missing: '#fbb315', withdrawn: '#dc3c3d' };
