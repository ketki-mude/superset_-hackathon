import { useEffect, useState } from 'react';

export interface Route {
  section: 'owner' | 'client' | 'trust' | 'developers';
  tab: string;
  params: URLSearchParams;
}

export const DEFAULT_TABS: Record<Route['section'], string> = {
  owner: 'requests',
  client: 'workspace',
  trust: 'activity',
  developers: 'overview',
};

function parse(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const [section, tab] = path.split('/');
  const s = (['owner', 'client', 'trust', 'developers'].includes(section) ? section : 'owner') as Route['section'];
  return { section: s, tab: tab || '', params: new URLSearchParams(query) };
}

export function useRoute() {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function navigate(section: Route['section'], tab?: string, params?: Record<string, string>) {
  const query = params ? `?${new URLSearchParams(params).toString()}` : '';
  const next = `#/${section}${tab ? `/${tab}` : ''}${query}`;
  if (window.location.hash !== next) window.location.hash = next;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export const href = (section: Route['section'], tab?: string, params?: Record<string, string>) =>
  `#/${section}${tab ? `/${tab}` : ''}${params ? `?${new URLSearchParams(params).toString()}` : ''}`;
