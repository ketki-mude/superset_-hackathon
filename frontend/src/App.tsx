import { useCallback, useState } from 'react';
import { useRoute } from './state/router';
import { useLive } from './state/live';
import { BackendDown, DemoGuide, Header, useProgress } from './components/Shell';
import { OwnerPortal } from './pages/owner/OwnerPortal';
import { ClientPortal } from './pages/client/ClientPortal';
import { TrustPage } from './pages/trust/TrustPage';
import { DevelopersPage } from './pages/Developers';

export function App() {
  const route = useRoute();
  const { epoch } = useLive();
  const [guide, setGuide] = useState(false);
  const progress = useProgress();
  const openGuide = useCallback(() => setGuide((g) => !g), []);

  return (
    <div className={`app app-${route.section}`}>
      <Header route={route} onGuide={openGuide} progress={progress.data} />
      <BackendDown />
      <div key={epoch}>
        {route.section === 'owner' && <OwnerPortal route={route} />}
        {route.section === 'client' && <ClientPortal />}
        {route.section === 'trust' && <TrustPage route={route} />}
        {route.section === 'developers' && <DevelopersPage />}
      </div>
      <footer className="footer">
        <span>TrustCompute · Share intelligence, not private data.</span>
        <span>Synthetic demonstration data. All people and institutions are fictional.</span>
      </footer>
      <DemoGuide open={guide} onClose={() => setGuide(false)} progress={progress.data} />
    </div>
  );
}
