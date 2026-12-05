import { useRoute } from './state/router';
import { useLive } from './state/live';
import { TopBar } from './pages/simple/TopBar';
import { AskPage } from './pages/simple/Ask';
import { ApprovePage } from './pages/simple/Approve';
import { AnswerPage } from './pages/simple/Answer';
import { ProofPage } from './pages/simple/Proof';
import { OwnerPortal } from './pages/owner/OwnerPortal';
import { ClientPortal } from './pages/client/ClientPortal';
import { TrustPage } from './pages/trust/TrustPage';
import { DevelopersPage } from './pages/Developers';

export function App() {
  const route = useRoute();
  const { epoch } = useLive();
  return (
    <div className="s-app">
      <TopBar route={route} />
      <div key={epoch}>
        {route.section === 'requester' && (route.tab === 'results' ? <AnswerPage /> : <AskPage />)}
        {route.section === 'owner' && (route.tab ? <OwnerPortal route={route} /> : <ApprovePage />)}
        {route.section === 'proof' && <ProofPage tab={route.tab} />}
        {route.section === 'developers' && <DevelopersPage />}
        {route.section === 'trust' && <TrustPage route={route} />}
        {route.section === 'client' && <ClientPortal />}
      </div>
      <footer className="s-footer">Synthetic demonstration data. All people and institutions are fictional.</footer>
    </div>
  );
}
