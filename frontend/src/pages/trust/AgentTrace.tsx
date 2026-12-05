import { useState } from 'react';
import { Bot, Lock } from 'lucide-react';
import { api } from '../../api/client';
import { useApi } from '../../state/live';
import { navigate } from '../../state/router';
import { Badge, Button, Callout, Card, Disclosure, Empty, Status, cx } from '../../components/ui';
import { StatTile } from '../../components/charts';
import { num, time } from '../../lib/format';

const TONE = { ok: 'good', blocked: 'bad', pending: 'pending', warning: 'warn', error: 'bad', rejected: 'bad' } as const;

export function AgentTrace() {
  const runs = useApi(() => api.trust.runs(), []);
  const [selected, setSelected] = useState<string | null>(null);
  const list = runs.data?.runs ?? [];
  const run = list.find((r) => r.id === selected) ?? list[0];
  if (!run) return <Card><Empty icon={<Bot size={28} />} title="No agent runs yet">Run the agent from the Client portal.</Empty></Card>;
  const blocked = run.toolCalls.filter((t) => t.status === 'blocked');
  const redactions = run.toolCalls.reduce((a, t) => a + t.redactions, 0);
  return (
    <div className="stack">
      <div className="page-intro">
        <h1>Agent trace · {run.id}</h1>
        <p>Every tool the {run.mode === 'llm' ? 'model' : 'deterministic workflow'} chose, with the exact (sanitized) arguments and results it saw. Private reasoning is not shown; these are recorded actions and library decisions.</p>
      </div>
      <div className="row gap-s wrap">
        {list.slice(0, 8).map((r) => <button key={r.id} className={cx('filter', r.id === run.id && 'filter-on')} onClick={() => setSelected(r.id)}>{r.id} · {r.status.replace(/_/g, ' ')}</button>)}
      </div>
      <Card>
        <div className="stack-s">
          <div className="row between wrap"><q className="objective objective-lg">{run.objective}</q><Badge tone={run.mode === 'llm' ? 'client' : 'neutral'}>{run.mode === 'llm' ? 'AI agent' : 'Deterministic workflow'}</Badge></div>
          <div className="stats-row">
            <StatTile label="Tool calls" value={run.toolCalls.length} sub={`${blocked.length} blocked by the library`} />
            <StatTile label="Model turns" value={run.usage.llmCalls} sub={run.mode === 'llm' ? 'bounded at 14' : 'no LLM used'} />
            <StatTile label="Tokens in / out" value={`${num(run.usage.inputTokens)} / ${num(run.usage.outputTokens)}`} sub={run.mode === 'llm' ? 'reported by the provider' : '–'} />
            <StatTile label="Raw records sent to the model" value="0" sub={`${redactions} field(s) redacted by the sanitizer`} tone="good" />
          </div>
        </div>
      </Card>
      <Card title="Tool calls">
        <table className="table">
          <thead><tr><th>#</th><th>Tool</th><th>Arguments (sanitized)</th><th>Library response</th><th>Status</th><th className="num">ms</th></tr></thead>
          <tbody>
            {run.toolCalls.map((t, i) => (
              <tr key={t.id}>
                <td className="muted">{i + 1}<div className="small">turn {t.turn}</div></td>
                <td><code>{t.name}</code><div className="muted small">{time(t.at)}</div></td>
                <td className="small"><code className="args">{JSON.stringify(t.args)}</code></td>
                <td className="small">{t.summary}<Disclosure summary="Sanitized result"><pre className="json">{JSON.stringify(t.result, null, 2)}</pre></Disclosure></td>
                <td><Status tone={TONE[t.status]}>{t.status}</Status></td>
                <td className="num">{t.durationMs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="grid-2">
        {run.mode === 'llm' && (
          <Card title="Model turns" subtitle="Duration and token usage per call to the provider.">
            <table className="table table-compact">
              <thead><tr><th>Turn</th><th>Selected tools</th><th className="num">Tokens in</th><th className="num">Out</th><th className="num">ms</th></tr></thead>
              <tbody>{run.turns.map((t) => <tr key={t.turn}><td>{t.turn}</td><td className="small">{t.toolCalls.join(', ') || 'final reply'}</td><td className="num">{num(t.inputTokens)}</td><td className="num">{num(t.outputTokens)}</td><td className="num">{num(t.durationMs)}</td></tr>)}</tbody>
            </table>
          </Card>
        )}
        <Card title="Outcome">
          <div className="stack-s">
            {run.finalText && <p className="reply-text">{run.finalText}</p>}
            {run.error && <Callout tone="bad" title="Stopped safely">{run.error}</Callout>}
            <div className="row gap-s wrap">
              {run.jobIds.map((id) => <Button key={id} size="sm" variant="secondary" onClick={() => navigate('trust', 'privacy', { c: id })}>Privacy report {id}</Button>)}
              {run.jobIds.map((id) => <Button key={`r${id}`} size="sm" variant="ghost" onClick={() => navigate('trust', 'receipt', { c: id })}>Receipt {id}</Button>)}
            </div>
            <div className="muted small"><Lock size={12} /> The client identity comes from the server session; the model cannot choose it. Arguments are schema-validated before any library call.</div>
          </div>
        </Card>
      </div>
    </div>
  );
}
