import { useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { Check, CircleCheck, CircleX, Clock, Copy, Info, LoaderCircle, ShieldX, TriangleAlert, ChevronDown, Ban, Zap, Undo2 } from 'lucide-react';
import type { Tone } from '../lib/format';
import { initials } from '../lib/format';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'client';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({ variant = 'secondary', size = 'md', loading, icon, children, className, disabled, ...rest }: ButtonProps) {
  return (
    <button className={cx('btn', `btn-${variant}`, `btn-${size}`, className)} disabled={disabled || loading} {...rest}>
      {loading ? <LoaderCircle className="spin" size={16} aria-hidden /> : icon}
      {children && <span>{children}</span>}
    </button>
  );
}

export function Card({ title, subtitle, actions, children, className, tone, id }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; tone?: 'owner' | 'client' | 'trust'; id?: string }) {
  return (
    <section className={cx('card', tone && `card-${tone}`, className)} id={id}>
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h3 className="card-title">{title}</h3>}
            {subtitle && <p className="card-sub">{subtitle}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Badge({ tone = 'neutral', icon, children, title }: { tone?: Tone; icon?: ReactNode; children: ReactNode; title?: string }) {
  return (
    <span className={cx('badge', `badge-${tone}`)} title={title}>
      {icon}
      {children}
    </span>
  );
}

const TONE_ICON: Record<Tone, ReactNode> = {
  good: <CircleCheck size={14} aria-hidden />,
  bad: <CircleX size={14} aria-hidden />,
  warn: <TriangleAlert size={14} aria-hidden />,
  pending: <Clock size={14} aria-hidden />,
  info: <Info size={14} aria-hidden />,
  neutral: null,
  brand: null,
  client: null,
};

/** A status always carries an icon and a word, never colour alone. */
export function Status({ tone, children, icon }: { tone: Tone; children: ReactNode; icon?: ReactNode }) {
  return (
    <span className={cx('status', `status-${tone}`)}>
      {icon ?? TONE_ICON[tone]}
      <span>{children}</span>
    </span>
  );
}

export const STATUS_ICONS = {
  blocked: <ShieldX size={14} aria-hidden />,
  denied: <Ban size={14} aria-hidden />,
  auto: <Zap size={14} aria-hidden />,
  revoked: <Undo2 size={14} aria-hidden />,
  running: <LoaderCircle size={14} className="spin" aria-hidden />,
};

export function Callout({ tone = 'info', title, icon, children, actions }: { tone?: Tone; title?: ReactNode; icon?: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={cx('callout', `callout-${tone}`)} role={tone === 'bad' ? 'alert' : undefined}>
      <div className="callout-icon">{icon ?? TONE_ICON[tone] ?? <Info size={16} />}</div>
      <div className="callout-body">
        {title && <div className="callout-title">{title}</div>}
        {children && <div className="callout-text">{children}</div>}
      </div>
      {actions && <div className="callout-actions">{actions}</div>}
    </div>
  );
}

export function KeyValues({ items, columns = 2 }: { items: [ReactNode, ReactNode][]; columns?: 1 | 2 | 3 }) {
  return (
    <dl className={cx('kv', `kv-${columns}`)}>
      {items.map(([k, v], i) => (
        <div key={i} className="kv-row">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Tabs<T extends string>({ items, active, onChange, tone }: { items: { id: T; label: ReactNode; badge?: number | string; icon?: ReactNode }[]; active: T; onChange: (id: T) => void; tone?: 'owner' | 'client' | 'trust' }) {
  return (
    <div className={cx('tabs', tone && `tabs-${tone}`)} role="tablist">
      {items.map((t) => (
        <button key={t.id} role="tab" aria-selected={active === t.id} className={cx('tab', active === t.id && 'tab-active')} onClick={() => onChange(t.id)}>
          {t.icon}
          <span>{t.label}</span>
          {t.badge !== undefined && t.badge !== 0 && <span className="tab-badge">{t.badge}</span>}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {children && <div className="empty-text">{children}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function Disclosure({ summary, children, defaultOpen = false }: { summary: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={cx('disclosure', open && 'disclosure-open')}>
      <button className="disclosure-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <ChevronDown size={16} className="disclosure-chevron" aria-hidden />
        <span>{summary}</span>
      </button>
      {open && <div className="disclosure-body">{children}</div>}
    </div>
  );
}

export function Code({ children, label }: { children: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code">
      <div className="code-bar">
        <span>{label ?? 'JavaScript'}</span>
        <button
          className="code-copy"
          onClick={() => {
            navigator.clipboard?.writeText(children);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>
        <code>{children}</code>
      </pre>
    </div>
  );
}

export function Avatar({ name, tone = 'neutral' }: { name: string; tone?: 'owner' | 'client' | 'neutral' }) {
  return <span className={cx('avatar', `avatar-${tone}`)} aria-hidden>{initials(name)}</span>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner">
      <LoaderCircle size={16} className="spin" aria-hidden /> {label}
    </span>
  );
}

export function Chip({ children, tone = 'neutral', icon }: { children: ReactNode; tone?: Tone; icon?: ReactNode }) {
  return (
    <span className={cx('chip', `chip-${tone}`)}>
      {icon}
      {children}
    </span>
  );
}

export function SectionTitle({ number, title, subtitle, state }: { number?: number; title: ReactNode; subtitle?: ReactNode; state?: 'done' | 'active' | 'waiting' }) {
  return (
    <div className={cx('section-title', state && `section-${state}`)}>
      {number !== undefined && <span className="section-number">{state === 'done' ? <Check size={14} /> : number}</span>}
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
    </div>
  );
}

export function ErrorNote({ error }: { error?: string | null }) {
  if (!error) return null;
  return <div className="error-note" role="alert"><TriangleAlert size={14} /> {error}</div>;
}

export function Field({ label, hint, children, tag }: { label: ReactNode; hint?: ReactNode; children: ReactNode; tag?: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">
        {label}
        {tag}
      </span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}
