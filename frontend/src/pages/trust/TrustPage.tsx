import { useEffect } from 'react';
import { Activity, Bot, FlaskConical, Receipt, ShieldCheck } from 'lucide-react';
import { api } from '../../api/client';
import { useApi } from '../../state/live';
import { navigate, type Route } from '../../state/router';
import { PersonaBar } from '../../components/Shell';
import { Tabs } from '../../components/ui';
import { AgentTrace } from './AgentTrace';
import { ActivityReport } from './ActivityReport';
import { PrivacyReportView } from './PrivacyReport';
import { EvaluationsView } from './Evaluations';
import { ReceiptView } from './ReceiptView';

type TrustTab = 'trace' | 'activity' | 'privacy' | 'evaluations' | 'receipt';

export function TrustPage({ route }: { route: Route }) {
  const tab = (route.tab || 'trace') as TrustTab;
  const { data } = useApi(() => api.trust.jobs(), []);
  const jobs = data?.jobs ?? [];
  const selected = route.params.get('c') ?? jobs.find((j) => j.status === 'completed')?.id ?? jobs[0]?.id ?? null;

  useEffect(() => {
    if (tab !== 'evaluations') api.markProgress('trust').catch(() => {});
    if (tab === 'receipt' && selected) api.markProgress('receipt').catch(() => {});
  }, [tab, selected]);

  return (
    <>
      <PersonaBar role="Trust & Reports · shared evidence for owner and client" tone="trust">
        <span className="persona-note">Recorded tool calls, policy decisions, privacy checks, measured evaluations and signed receipts. No AI-written narration.</span>
      </PersonaBar>
      <main className="page">
        <div className="row between wrap">
          <Tabs<TrustTab>
            tone="trust"
            active={tab}
            onChange={(t) => navigate('trust', t, selected ? { c: selected } : undefined)}
            items={[
              { id: 'trace', label: 'Agent trace', icon: <Bot size={16} /> },
              { id: 'activity', label: 'Audit log', icon: <Activity size={16} /> },
              { id: 'privacy', label: 'Privacy report', icon: <ShieldCheck size={16} /> },
              { id: 'evaluations', label: 'Evaluations', icon: <FlaskConical size={16} /> },
              { id: 'receipt', label: 'Trust receipt', icon: <Receipt size={16} /> },
            ]}
          />
          {['privacy', 'receipt'].includes(tab) && jobs.length > 0 && (
            <label className="select-inline">
              <span className="muted small">Computation</span>
              <select value={selected ?? ''} onChange={(e) => navigate('trust', tab, { c: e.target.value })}>
                {jobs.map((j) => <option key={j.id} value={j.id}>{j.id} · {j.status.replace('_', ' ')} · {j.cohort?.included ?? 0} records{j.cohortFilter ? ` · ${j.cohortFilter.label}` : ''}</option>)}
              </select>
            </label>
          )}
        </div>
        {tab === 'trace' && <AgentTrace />}
        {tab === 'activity' && <ActivityReport jobId={route.params.get('c')} />}
        {tab === 'privacy' && <PrivacyReportView jobId={selected} />}
        {tab === 'evaluations' && <EvaluationsView />}
        {tab === 'receipt' && <ReceiptView jobId={selected} />}
      </main>
    </>
  );
}
