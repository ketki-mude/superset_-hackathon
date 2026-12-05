// Starts an isolated stack (coordinator + healthcare node + finance node) on random
// ports with in-memory storage. Used by tests and the evaluation suite.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCoordinator } from '../services/coordinator/src/app.js';
import { createOwnerService } from '../services/resource-owner/src/service.js';

const SECRETS = { nodeSecret: 'test-node-secret-0123456789', sessionSecret: 'test-session-secret-0123456789', consoleSecret: 'test-console-secret-0123456789' };

const listen = (app) =>
  new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });

export async function startStack({ provider = null, now, workspaces = ['healthcare', 'finance'] } = {}) {
  const nodeUrls = {};
  const coordinator = createCoordinator({ dbFile: ':memory:', nodeUrls, nodeSecret: SECRETS.nodeSecret, sessionSecret: SECRETS.sessionSecret, provider, now });
  const coord = await listen(coordinator.app);
  const owners = {};
  const servers = [coord.server];
  const dirs = [];
  for (const ws of workspaces) {
    const stateDir = mkdtempSync(join(tmpdir(), `tc-${ws}-`));
    dirs.push(stateDir);
    const svc = await createOwnerService({ workspace: ws, coordinatorUrl: coord.url, nodeSecret: SECRETS.nodeSecret, consoleSecret: SECRETS.consoleSecret, stateDir });
    const l = await listen(svc.app);
    nodeUrls[svc.nodeId] = l.url;
    servers.push(l.server);
    await svc.publishAll();
    owners[ws] = { svc, url: l.url };
  }

  // Every request and response that crosses the coordinator's HTTP boundary is kept,
  // so tests can prove raw records never appear in it.
  const transcript = [];
  async function call(method, path, { token, body, base = coord.url } = {}) {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (base === coord.url) transcript.push({ method, path, status: res.status, body: text });
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }
  const session = async (actorId) => (await call('POST', '/api/session', { body: { actorId } })).data.token;
  const ownerSession = async (ws = 'healthcare') => (await call('POST', '/owner/session', { base: owners[ws].url, body: { ownerId: owners[ws].svc.owner.id } })).data.token;

  return {
    coordinator,
    coordinatorUrl: coord.url,
    owners,
    call,
    session,
    ownerSession,
    transcript,
    async stop() {
      await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
      for (const d of dirs) rmSync(d, { recursive: true, force: true });
    },
  };
}

/** Waits until `fn` returns something truthy. */
export async function until(fn, { timeout = 15000, interval = 50 } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error('timed out');
}
