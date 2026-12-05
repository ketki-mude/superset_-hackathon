import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, setSessions } from '../api/client';
import type { Actor, AuditEvent, Health } from '../api/types';

interface LiveState {
  ready: boolean;
  events: AuditEvent[];
  version: number;
  connected: boolean;
  health: Health | null;
  backendError: string | null;
  actors: Actor[];
  ownerId: string;
  clientId: string;
  resourceId: string;
  epoch: number;
}

const LiveContext = createContext<LiveState | null>(null);

/** Signs in the two demo personas, then follows the audit stream. Every event bumps `version`. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [version, setVersion] = useState(0);
  const [connected, setConnected] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [actors, setActors] = useState<Actor[]>([]);
  const [demo, setDemo] = useState({ owner: 'owner-aldermoor', client: 'client-kestrel', resource: 'res-bmi-glucose' });
  const [epoch, setEpoch] = useState(0);
  const bump = useRef<number | null>(null);

  const scheduleBump = useCallback(() => {
    if (bump.current) return;
    bump.current = window.setTimeout(() => {
      bump.current = null;
      setVersion((v) => v + 1);
    }, 150);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let source: EventSource | null = null;
    let retry: number | null = null;

    const load = async () => {
      try {
        const [h, a] = await Promise.all([api.health(), api.actors()]);
        const [owner, client, ownerConsole] = await Promise.all([api.session(a.demo.owner), api.session(a.demo.client), api.ownerConsoleSession(a.demo.owner)]);
        setSessions({ owner: owner.token, client: client.token, ownerConsole: ownerConsole.token });
        const e = await api.audit({ limit: 800 });
        if (cancelled) return;
        setHealth(h);
        setActors(a.actors);
        setDemo(a.demo);
        setEvents(e.events);
        setBackendError(null);
        setReady(true);
        setVersion((v) => v + 1);
        connect(e.events.at(-1)?.seq ?? 0);
      } catch (err) {
        if (cancelled) return;
        setBackendError((err as Error).message);
        setConnected(false);
        retry = window.setTimeout(load, 2500);
      }
    };

    const connect = (since: number) => {
      source?.close();
      source = new EventSource(api.streamUrl(since));
      source.addEventListener('open', () => setConnected(true));
      source.addEventListener('error', () => {
        setConnected(false);
        if (source?.readyState === EventSource.CLOSED) {
          source = null;
          retry = window.setTimeout(load, 2500);
        }
      });
      source.addEventListener('audit', (msg) => {
        const event = JSON.parse((msg as MessageEvent).data) as AuditEvent;
        setEvents((list) => (list.some((x) => x.seq === event.seq) ? list : [...list, event].slice(-1200)));
        scheduleBump();
      });
      source.addEventListener('reset', () => {
        setEvents([]);
        setEpoch((x) => x + 1);
        scheduleBump();
      });
    };

    load();
    return () => {
      cancelled = true;
      source?.close();
      if (retry) window.clearTimeout(retry);
    };
  }, [scheduleBump]);

  return (
    <LiveContext.Provider value={{ ready, events, version, connected, health, backendError, actors, ownerId: demo.owner, clientId: demo.client, resourceId: demo.resource, epoch }}>
      {children}
    </LiveContext.Provider>
  );
}

export function useLive() {
  const ctx = useContext(LiveContext);
  if (!ctx) throw new Error('useLive must be used inside LiveProvider');
  return ctx;
}

/** Fetches data, refetching on every backend event when `live`. Keeps old data on screen while refetching. */
export function useApi<T>(fetcher: (() => Promise<T>) | null, deps: unknown[] = [], { live = true } = {}) {
  const { version, ready } = useLive();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const [nonce, setNonce] = useState(0);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    const f = fetcherRef.current;
    if (!f || !ready) return;
    let cancelled = false;
    setLoading(true);
    f()
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setError(null);
        }
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, ready, live ? version : 0, nonce]);

  return { data, error, loading, refresh, setData };
}

export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (...args: A): Promise<R | undefined> => {
      setPending(true);
      setError(null);
      try {
        return await fn(...args);
      } catch (e) {
        setError((e as Error).message);
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [fn]
  );
  return { run, pending, error, setError };
}
