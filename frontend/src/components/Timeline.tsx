import { useMemo } from 'react';
import { Bot, Building2, CircleCheck, Clock, Cpu, Info, Scale, ShieldCheck, ShieldX, TriangleAlert, User, FlaskConical } from 'lucide-react';
import type { AuditEvent } from '../api/types';
import { ACTOR_LABEL, shortHash, time } from '../lib/format';
import { cx, Disclosure } from './ui';
import { useLive } from '../state/live';

const STATUS_ICON = {
  success: <CircleCheck size={16} aria-hidden />,
  info: <Info size={16} aria-hidden />,
  warning: <TriangleAlert size={16} aria-hidden />,
  blocked: <ShieldX size={16} aria-hidden />,
  pending: <Clock size={16} aria-hidden />,
};
const STATUS_WORD = { success: 'Done', info: 'Info', warning: 'Warning', blocked: 'Blocked', pending: 'Waiting' };

function actorIcon(actor: string) {
  if (actor === 'agent') return <Bot size={13} aria-hidden />;
  if (actor === 'policy-engine') return <Scale size={13} aria-hidden />;
  if (actor === 'privacy-guard') return <ShieldCheck size={13} aria-hidden />;
  if (actor === 'evaluator') return <FlaskConical size={13} aria-hidden />;
  if (actor.startsWith('owner-')) return <Building2 size={13} aria-hidden />;
  if (actor.startsWith('client-')) return <User size={13} aria-hidden />;
  return <Cpu size={13} aria-hidden />;
}

export function useActorNames() {
  const { actors } = useLive();
  return useMemo(() => Object.fromEntries(actors.map((a) => [a.id, `${a.name} (${a.org})`])), [actors]);
}

export function Timeline({ events, technical = true, compact = false }: { events: AuditEvent[]; technical?: boolean; compact?: boolean }) {
  const names = useActorNames();
  return (
    <ol className={cx('timeline', compact && 'timeline-compact')}>
      {events.map((e) => (
        <li key={e.id} className={cx('tl-item', `tl-${e.status}`)}>
          <div className="tl-icon" title={STATUS_WORD[e.status]}>{STATUS_ICON[e.status]}</div>
          <div className="tl-main">
            <div className="tl-head">
              <span className="tl-title">{e.title}</span>
              <span className="tl-time">{time(e.ts)}</span>
            </div>
            {e.detail && <div className="tl-detail">{e.detail}</div>}
            <div className="tl-meta">
              <span className="tl-actor">{actorIcon(e.actor)} {ACTOR_LABEL(e.actor, names)}</span>
              {e.subject?.jobId && <span className="tl-ref">{e.subject.jobId}</span>}
              {e.subject?.runId && <span className="tl-ref">{e.subject.runId}</span>}
              {e.decision?.outcome && <span className="tl-ref">decision: {e.decision.outcome}{e.decision.ref ? ` (${e.decision.ref})` : ''}</span>}
              {e.policy?.rule && <span className="tl-ref">policy {e.policy.id ?? ''} v{e.policy.version ?? ''} · {e.policy.rule}</span>}
              {e.subject?.requestId && <span className="tl-ref">{e.subject.requestId}</span>}
            </div>
            {technical && !compact && (
              <Disclosure summary="Technical details">
                <div className="tech">
                  <div><span>Event</span> <code>{e.id}</code> · <code>{e.type}</code></div>
                  <div><span>Hash</span> <code>{shortHash(e.hash, 24)}</code></div>
                  <div><span>Previous</span> <code>{shortHash(e.prevHash, 24)}</code></div>
                  {e.data != null && <pre>{JSON.stringify(e.data, null, 2)}</pre>}
                </div>
              </Disclosure>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
