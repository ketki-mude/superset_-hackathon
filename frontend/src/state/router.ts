import { useEffect, useState } from 'react';

export type Section = 'requester' | 'owner' | 'proof' | 'developers' | 'trust' | 'client';

export interface Route {
  section: Section;
  tab: string;
  params: URLSearchParams;
}

const SECTIONS: Section[] = ['requester', 'owner', 'proof', 'developers', 'trust', 'client'];

function parse(): Route {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const [section, tab] = path.split('/');
  const s = (SECTIONS.includes(section as Section) ? section : 'requester') as Section;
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

export function navigate(section: Section, tab?: string, params?: Record<string, string>) {
  const query = params ? `?${new URLSearchParams(params).toString()}` : '';
  const next = `#/${section}${tab ? `/${tab}` : ''}${query}`;
  if (window.location.hash !== next) window.location.hash = next;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export const href = (section: Section, tab?: string, params?: Record<string, string>) => `#/${section}${tab ? `/${tab}` : ''}${params ? `?${new URLSearchParams(params).toString()}` : ''}`;
