import { useEffect, useState, type ReactNode } from 'react';
import { BadgeCheck, Building2, CircleCheck, Circle, CodeXml, FlaskConical, ListChecks, RotateCcw, ShieldCheck, User, X, ArrowRight, MapPin } from 'lucide-react';
import { api } from '../api/client';
import type { Actor, Progress } from '../api/types';
import { useApi, useLive } from '../state/live';
import { navigate, type Route } from '../state/router';
import { Avatar, Badge, Button, cx } from './ui';

const NAV: { id: Route['section']; label: string; sub: string; icon: ReactNode; tone: string }[] = [
  { id: 'owner', label: 'Researcher portal', sub: 'Resource owner', icon: <Building2 size={16} />, tone: 'owner' },
  { id: 'client', label: 'Client portal', sub: 'Resource consumer', icon: <User size={16} />, tone: 'client' },
  { id: 'trust', label: 'Trust & Reports', sub: 'Evidence', icon: <ShieldCheck size={16} />, tone: 'trust' },
  { id: 'developers', label: 'Developers', sub: 'Library', icon: <CodeXml size={16} />, tone: 'dev' },
];

export function Logo() {
  return (
    <div className="logo">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#0f6e6a" />
        <path d="M16 6l8 3v6.5c0 5-3.4 8.7-8 10.5-4.6-1.8-8-5.5-8-10.5V9l8-3z" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
        <circle cx="16" cy="15" r="2.6" fill="#fff" />
      </svg>
      <div>
        <div className="logo-name">TrustCompute</div>
        <div className="logo-tag">Bring computation to data</div>
      </div>
    </div>
  );
}

export function Header({ route, onGuide, progress }: { route: Route; onGuide: () => void; progress: Progress | null }) {
  const { connected, health, backendError } = useLive();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const idx = ['1', '2', '3', '4'].indexOf(e.key);
      if (idx >= 0) navigate(NAV[idx].id);
      if (e.key === 'g') onGuide();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onGuide]);
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <a href="#/owner" className="logo-link" aria-label="TrustCompute home">
          <Logo />
        </a>
        <nav className="nav" aria-label="Portals">
          {NAV.map((n, i) => (
            <button key={n.id} className={cx('nav-item', `nav-${n.tone}`, route.section === n.id && 'nav-active')} onClick={() => navigate(n.id)} title={`${n.label} (press ${i + 1})`}>
              {n.icon}
              <span className="nav-text">
                <span className="nav-label">{n.label}</span>
                <span className="nav-sub">{n.sub}</span>
              </span>
            </button>
          ))}
        </nav>
        <div className="topbar-right">
          <span className={cx('conn', connected && !backendError ? 'conn-on' : 'conn-off')} title={health ? `Coordinator · library ${health.libraryVersion} · agent: ${health.agent.label}` : backendError ?? ''}>
            <i />
            {backendError ? 'Services offline' : connected ? `Live · ${health?.agent.mode === 'llm' ? health.agent.label : 'no LLM'}` : 'Connecting…'}
          </span>
          <Button size="sm" variant="secondary" icon={<ListChecks size={16} />} onClick={onGuide}>
            Demo guide {progress ? `${progress.completed}/${progress.total}` : ''}
          </Button>
        </div>
      </div>
    </header>
  );
}

export function PersonaBar({ actor, role, tone, children }: { actor?: Actor; role: string; tone: 'owner' | 'client' | 'trust'; children?: ReactNode }) {
  return (
    <div className={cx('persona', `persona-${tone}`)}>
      <div className="persona-inner">
        {actor ? (
          <div className="persona-who">
            <Avatar name={actor.name} tone={tone === 'trust' ? 'neutral' : tone} />
            <div>
              <div className="persona-name">
                {actor.name} <span className="persona-role">· {role}</span>
              </div>
              <div className="persona-org">
                {actor.title}, {actor.org}
              </div>
            </div>
            {actor.credential?.status === 'verified' && (
              <Badge tone="good" icon={<BadgeCheck size={14} />} title={`${actor.credential.type} · ${actor.credential.issuer}`}>
                Verified credential {actor.credential.id}
              </Badge>
            )}
          </div>
        ) : (
          <div className="persona-who">
            <div className="persona-name">{role}</div>
          </div>
        )}
        {children && <div className="persona-extra">{children}</div>}
      </div>
    </div>
  );
}

export function DataLocation({ label, count, unit }: { label: string; count?: number; unit?: string }) {
  return (
    <span className="data-location">
      <MapPin size={14} aria-hidden /> {count !== undefined ? `${count.toLocaleString()} ${unit ?? 'records'} stay in ` : 'Data stays in '}
      <strong>{label}</strong>
    </span>
  );
}

const PORTAL_TARGET: Record<string, [Route['section'], string?]> = {
  publish: ['owner', 'research'],
  objective: ['client'],
  discover: ['client'],
  prohibited: ['client'],
  alternative: ['client'],
  request: ['client'],
  approve: ['owner', 'requests'],
  resume: ['client'],
  compute: ['client'],
  results: ['client'],
  consent: ['owner', 'consent'],
  rerun: ['client'],
  blocked: ['client'],
  trust: ['trust', 'trace'],
  receipt: ['trust', 'receipt'],
};

export function DemoGuide({ open, onClose, progress }: { open: boolean; onClose: () => void; progress: Progress | null }) {
  const [resetting, setResetting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (!open) return null;
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Demo guide">
        <div className="drawer-head">
          <div>
            <h2>Live demo guide</h2>
            <p>The full workflow in about three minutes. Steps tick off from real backend state.</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close guide">
            <X size={18} />
          </button>
        </div>
        {progress && (
          <div className="drawer-progress">
            <div className="meter">
              <div className="meter-fill" style={{ width: `${(progress.completed / progress.total) * 100}%` }} />
            </div>
            <span>
              {progress.completed} of {progress.total} done
            </span>
          </div>
        )}
        <ol className="guide">
          {progress?.steps.map((s) => (
            <li key={s.id} className={cx('guide-step', s.done && 'guide-done', progress.next === s.id && 'guide-next')}>
              <span className="guide-icon">{s.done ? <CircleCheck size={18} /> : <Circle size={18} />}</span>
              <span className="guide-text">
                <span className="guide-num">{s.number}.</span> {s.label}
                <span className={cx('guide-portal', `gp-${s.portal}`)}>{s.portal === 'owner' ? 'Researcher' : s.portal === 'client' ? 'Client' : 'Trust'}</span>
              </span>
              <button
                className="guide-go"
                onClick={() => {
                  const [section, tab] = PORTAL_TARGET[s.id] ?? [s.portal];
                  navigate(section, tab);
                  onClose();
                }}
                aria-label={`Go to step ${s.number}`}
              >
                <ArrowRight size={16} />
              </button>
            </li>
          ))}
        </ol>
        <div className="drawer-foot">
          <div className="muted small">Keyboard: 1–4 switch portals, G opens this guide.</div>
          {confirm ? (
            <div className="row gap-s">
              <span className="small">Reset all demo state?</span>
              <Button
                size="sm"
                variant="danger"
                loading={resetting}
                onClick={async () => {
                  setResetting(true);
                  await api.reset().catch(() => {});
                  setResetting(false);
                  setConfirm(false);
                  navigate('owner', 'research');
                  onClose();
                }}
              >
                Reset
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={() => setConfirm(true)}>
              Reset demo
            </Button>
          )}
        </div>
      </aside>
    </div>
  );
}

export function useProgress() {
  return useApi(() => api.progress(), []);
}

export function BackendDown() {
  const { backendError } = useLive();
  if (!backendError) return null;
  return (
    <div className="backend-down" role="alert">
      <FlaskConical size={16} />
      <span>
        <strong>The TrustCompute services are not reachable.</strong> Start them with <code>npm run dev</code> in the project folder. The app reconnects automatically.
      </span>
    </div>
  );
}
