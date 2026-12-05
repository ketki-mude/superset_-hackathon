import { Activity, FileText, Inbox, SlidersHorizontal, UserCheck } from 'lucide-react';
import { api } from '../../api/client';
import { useApi, useLive } from '../../state/live';
import { navigate, type Route } from '../../state/router';
import { DataLocation, PersonaBar } from '../../components/Shell';
import { Spinner, Tabs, ErrorNote } from '../../components/ui';
import { RequestsTab } from './Requests';
import { ResearchTab } from './Research';
import { PermissionsTab } from './Permissions';
import { ConsentTab } from './Consent';
import { ActivityTab } from './Activity';

type OwnerTab = 'requests' | 'research' | 'permissions' | 'consent' | 'activity';

export function OwnerPortal({ route }: { route: Route }) {
  const { ownerId, resourceId, actors, epoch } = useLive();
  const owner = actors.find((a) => a.id === ownerId);
  const node = useApi(() => api.owner.node(), []);
  const overview = useApi(() => api.owner.overview(), []);
  const resource = node.data?.resources.find((r) => r.id === resourceId) ?? node.data?.resources[0];
  const pending = overview.data?.requests.filter((r) => r.items.some((i) => i.status === 'pending')).length ?? 0;
  const tab = (route.tab || (resource?.status === 'draft' ? 'research' : 'requests')) as OwnerTab;

  return (
    <>
      <PersonaBar actor={owner} role="Researcher A · resource owner" tone="owner">
        {resource && <DataLocation label={resource.dataset.location.label} count={resource.dataset.recordCount} unit={`${resource.dataset.subjectLabel} records`} />}
      </PersonaBar>
      <main className="page">
        <Tabs<OwnerTab>
          tone="owner"
          active={tab}
          onChange={(t) => navigate('owner', t)}
          items={[
            { id: 'requests', label: 'Access requests', icon: <Inbox size={16} />, badge: pending || undefined },
            { id: 'research', label: 'My research', icon: <FileText size={16} />, badge: resource?.status === 'draft' ? 'Draft' : undefined },
            { id: 'permissions', label: 'Sharing permissions', icon: <SlidersHorizontal size={16} /> },
            { id: 'consent', label: 'Consent', icon: <UserCheck size={16} /> },
            { id: 'activity', label: 'Activity', icon: <Activity size={16} /> },
          ]}
        />
        <ErrorNote error={node.error ?? overview.error} />
        {!node.data || !resource || !overview.data ? (
          <div className="loading-block"><Spinner label="Connecting to your owner node…" /></div>
        ) : tab === 'requests' ? (
          <RequestsTab overview={overview.data} resource={resource} />
        ) : tab === 'research' ? (
          <ResearchTab key={`${epoch}-${resource.id}-${resource.status}`} node={node.data} initial={resource} onChanged={node.refresh} />
        ) : tab === 'permissions' ? (
          <PermissionsTab key={`${epoch}-${resource.id}-${resource.policy.version}`} resource={resource} onChanged={node.refresh} />
        ) : tab === 'consent' ? (
          <ConsentTab resource={resource} />
        ) : (
          <ActivityTab overview={overview.data} />
        )}
      </main>
    </>
  );
}
