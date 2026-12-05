import { useState } from 'react';
import { ArrowRight, CircleCheck, Circle, RotateCcw, X } from 'lucide-react';
import { api } from '../../api/client';
import { useApi, useLive } from '../../state/live';
import { navigate, type Route } from '../../state/router';
import { demoSteps } from './model';

const TABS: { id: 'requester' | 'owner' | 'proof' | 'developers'; label: string }[] = [
  { id: 'requester', label: 'Requester' },
  { id: 'owner', label: 'Data owner' },
  { id: 'proof', label: 'Proof' },
  { id: 'developers', label: 'Developers' },
];

export function TopBar({ route }: { route: Route }) {
  const { connected, backendError, events } = useLive();
  const ws = useApi(() => api.client.workspace(), []);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const active = route.section === 'client' ? 'requester' : route.section === 'trust' ? 'proof' : route.section;
  const steps = demoSteps(ws.data?.runs ?? [], ws.data?.jobs ?? [], events, localStorage.getItem('tc-proof-seen') === '1');
  const current = steps.findIndex((s) => !s.done);
  const label = current === -1 ? 'Demo complete' : `Demo step ${current + 1} of ${steps.length}`;

  return (
    <>
      <header className="s-top">
        <a className="s-logo" href="#/requester">
          <span className="s-logo-mark">
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden><path d="M12 3l7 3v5.5c0 4.3-3 7.6-7 9.5-4-1.9-7-5.2-7-9.5V6l7-3z" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" /></svg>
          </span>
          TrustCompute
        </a>
        <nav className="s-tabs" aria-label="Screens">
          {TABS.map((t) => (
            <button key={t.id} className={active === t.id ? `s-tab s-tab-on s-tab-${t.id}` : 's-tab'} onClick={() => navigate(t.id)}>{t.label}</button>
          ))}
        </nav>
        <div className="s-top-right">
          <span className={connected && !backendError ? 's-live' : 's-live s-live-off'}><i /> {backendError ? 'Offline' : connected ? 'Live' : 'Connecting'}</span>
          <button className="s-demo" onClick={() => setOpen(true)}>{label}</button>
          {active === 'requester' && <span className="s-avatar s-avatar-indigo">TR</span>}
          {active === 'owner' && <span className="s-avatar s-avatar-green">EV</span>}
        </div>
      </header>
      {backendError && <div className="s-offline">The TrustCompute services are not running. Start them with <code>npm run dev</code>.</div>}
      {open && (
        <div className="drawer-backdrop" onClick={() => setOpen(false)}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Demo guide">
            <div className="drawer-head">
              <div>
                <h2>Demo in six steps</h2>
                <p>Ticks off from what really happened in the backend.</p>
              </div>
              <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close"><X size={18} /></button>
            </div>
            <ol className="guide">
              {steps.map((s, i) => (
                <li key={s.id} className={`guide-step ${s.done ? 'guide-done' : ''} ${i === current ? 'guide-next' : ''}`}>
                  <span className="guide-icon">{s.done ? <CircleCheck size={18} /> : <Circle size={18} />}</span>
                  <span className="guide-text"><span className="guide-num">{i + 1}.</span> {s.label}</span>
                  <button className="guide-go" onClick={() => { navigate(s.go[0], s.go[1]); setOpen(false); }} aria-label={`Go to step ${i + 1}`}><ArrowRight size={16} /></button>
                </li>
              ))}
            </ol>
            <div className="drawer-foot">
              <span className="muted small">AI agent with tool calling. Data: synthetic.</span>
              {confirm ? (
                <button className="s-btn s-btn-small s-btn-danger" onClick={async () => { await api.reset().catch(() => {}); localStorage.removeItem('tc-proof-seen'); setConfirm(false); setOpen(false); navigate('requester'); }}>Confirm reset</button>
              ) : (
                <button className="s-btn s-btn-small s-btn-ghost" onClick={() => setConfirm(true)}><RotateCcw size={14} /> Reset demo</button>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
