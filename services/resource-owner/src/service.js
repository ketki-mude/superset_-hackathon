// Resource owner service: runs inside the owner's environment.
// Holds the private dataset and consent records, executes allowlisted algorithms,
// validates outputs and signs receipts. Only metadata and validated aggregates leave.
import express from 'express';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ComputeNode, AuditLog, signToken, verifyToken, generateSigningKeys, TrustComputeError } from '@trustcompute/core';

const WORKSPACES = {
  healthcare: () => import('../workspaces/healthcare/index.js'),
  finance: () => import('../workspaces/finance/index.js'),
};

export async function createOwnerService({ workspace = 'healthcare', coordinatorUrl, nodeSecret, consoleSecret, stateDir, stepDelayMs = 0, fetchImpl = fetch } = {}) {
  if (!WORKSPACES[workspace]) throw new Error(`Unknown workspace "${workspace}"`);
  if (!nodeSecret || !consoleSecret) throw new Error('NODE_SHARED_SECRET and OWNER_CONSOLE_SECRET are required');
  const ws = await WORKSPACES[workspace]();
  mkdirSync(stateDir, { recursive: true });
  const keyFile = join(stateDir, 'signing-keys.json');
  if (!existsSync(keyFile)) writeFileSync(keyFile, JSON.stringify(generateSigningKeys()), { mode: 0o600 });
  const keys = JSON.parse(readFileSync(keyFile, 'utf8'));
  const stateFile = join(stateDir, 'state.json');

  let node;
  let localAudit;
  let sync = { connected: false, lastPublishedAt: null, lastError: null };

  function build() {
    const def = ws.load();
    localAudit = new AuditLog({ identifierPatterns: [] });
    node = new ComputeNode({ nodeId: def.node.nodeId, nodeLabel: def.node.label, owner: def.owner, signingKeys: keys, audit: localAudit, stepDelayMs });
    for (const d of def.datasets) node.registerDataset(d);
    for (const a of def.algorithms) node.registerAlgorithm(a);
    for (const r of def.resources) node.registerResource(r);
    // Re-apply the owner's saved changes (listing edits, publication, policy, consent).
    if (existsSync(stateFile)) {
      const saved = JSON.parse(readFileSync(stateFile, 'utf8'));
      for (const [id, s] of Object.entries(saved.resources ?? {})) {
        const r = node.resources.get(id);
        if (!r) continue;
        if (s.listing) r.listing = s.listing;
        if (s.policy) r.policy = s.policy;
        if (s.status) r.status = s.status;
      }
      for (const change of saved.consentChanges ?? []) node.updateConsent(change.resourceId, change);
    }
    return def;
  }
  let def = build();
  let consentChanges = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')).consentChanges ?? [] : [];

  const save = () =>
    writeFileSync(stateFile, JSON.stringify({ resources: Object.fromEntries([...node.resources.values()].map((r) => [r.id, { status: r.status, listing: r.listing, policy: r.policy }])), consentChanges }, null, 2));

  // ---------------------------------------------------------- coordinator calls
  const serviceToken = (scope) => signToken({ iss: node.nodeId, aud: 'coordinator', scope }, nodeSecret, { ttlMs: 30_000 });
  async function toCoordinator(path, body, scope) {
    if (!coordinatorUrl) throw new Error('COORDINATOR_URL is not configured');
    const res = await fetchImpl(coordinatorUrl + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceToken(scope)}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message ?? `coordinator returned ${res.status}`);
    return data;
  }
  async function publish(resourceId) {
    const meta = node.metadata(resourceId);
    try {
      await toCoordinator('/internal/registry', { metadata: meta }, 'registry');
      sync = { connected: true, lastPublishedAt: new Date().toISOString(), lastError: null };
    } catch (err) {
      sync = { ...sync, connected: false, lastError: err.message };
      throw err;
    }
    return meta;
  }
  async function publishAll() {
    for (const r of node.resources.values()) await publish(r.id).catch(() => {});
    return sync;
  }
  const reportEvent = (e) => toCoordinator('/internal/events', { event: e }, 'events').catch(() => {});

  // ---------------------------------------------------------------- app
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  const ownerAuth = (req, _res, next) => {
    const claims = verifyToken((req.headers.authorization ?? '').replace(/^Bearer /, ''), consoleSecret);
    if (!claims || claims.sub !== node.owner.id) return next(new TrustComputeError('unauthorized', 'Owner console session required.', 401));
    req.ownerId = claims.sub;
    next();
  };
  const jobAuth = (req, _res, next) => {
    const claims = verifyToken((req.headers.authorization ?? '').replace(/^Bearer /, ''), nodeSecret);
    if (!claims || claims.aud !== node.nodeId) return next(new TrustComputeError('unauthorized', 'A valid scoped token from the coordinator is required.', 401));
    req.claims = claims;
    next();
  };
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).then((out) => (out === undefined ? null : res.json(out))).catch(next);

  app.get('/health', (_req, res) => res.json({ ok: true, service: 'resource-owner', workspace, nodeId: node.nodeId, owner: { id: node.owner.id, org: node.owner.org }, signingKeyFingerprint: node.fingerprint, coordinator: sync }));

  // Demo sign-in for the owner's local console (production: the owner's SSO).
  app.post('/owner/session', (req, res, next) => {
    if (req.body?.ownerId !== node.owner.id) return next(new TrustComputeError('unknown_owner', 'This node belongs to a different owner.', 403));
    res.json({ token: signToken({ sub: node.owner.id, role: 'owner' }, consoleSecret, { ttlMs: 12 * 3600_000 }), owner: node.owner });
  });

  app.get('/owner/node', ownerAuth, (_req, res) => {
    res.json({
      owner: node.owner,
      node: { nodeId: node.nodeId, label: node.nodeLabel, region: def.node.region, signingKeyFingerprint: node.fingerprint, workspace },
      coordinator: sync,
      datasets: def.datasets.map((d) => node.datasetMeta(d.id)).map(({ id, name, description, recordCount, subjectLabel, location, schema }) => ({ id, name, description, recordCount, subjectLabel, location, schema })),
      resources: [...node.resources.keys()].map((id) => ({ ...node.metadata(id), recordsUploaded: 0 })),
      localAuditEvents: localAudit.events.length,
    });
  });

  app.post('/owner/resources/:id/publish', ownerAuth, wrap(async (req) => {
    const r = node.resources.get(req.params.id);
    if (!r) throw new TrustComputeError('unknown_resource', 'Unknown resource', 404);
    if (req.body?.listing) node.updateListing(r.id, req.body.listing);
    if (req.body?.regeneratePreview) r.preview = node.generatePreview(r.id);
    node.setStatus(r.id, 'published');
    save();
    return publish(r.id);
  }));

  app.put('/owner/resources/:id/policy', ownerAuth, wrap(async (req) => {
    const policy = node.updatePolicy(req.params.id, req.body ?? {}, req.ownerId);
    save();
    await publish(req.params.id).catch(() => {});
    return policy;
  }));

  app.post('/owner/resources/:id/preview', ownerAuth, wrap(async (req) => {
    const r = node.resources.get(req.params.id);
    if (!r) throw new TrustComputeError('unknown_resource', 'Unknown resource', 404);
    r.preview = node.generatePreview(r.id);
    await publish(r.id).catch(() => {});
    return r.preview;
  }));

  app.get('/owner/resources/:id/consent', ownerAuth, (req, res) => {
    const q = req.query;
    res.json(node.consentOverview(req.params.id, { purpose: q.purpose, status: q.status, cohort: q.cohort, query: q.q, limit: Math.min(Number(q.limit ?? 25), 200), offset: Number(q.offset ?? 0) }));
  });

  app.post('/owner/resources/:id/consent/revoke', ownerAuth, wrap(async (req) => {
    const { subjectIds, cohort } = req.body ?? {};
    if (!subjectIds?.length && !cohort) throw new TrustComputeError('invalid_request', 'Name the subjects or the cohort to update.');
    const out = node.updateConsent(req.params.id, { subjectIds, cohort, status: 'revoked' });
    consentChanges.push({ resourceId: req.params.id, subjectIds, cohort, status: 'revoked' });
    save();
    // Only a count crosses the boundary, never identities.
    await reportEvent({ type: 'consent.revoked', actor: node.owner.id, status: 'warning', title: cohort ? `Consent withdrawn for a cohort` : 'Consent withdrawn', detail: `${out.changed} synthetic ${def.datasets[0].subjectLabel}(s) in ${cohort ? `the “${cohort}” cohort` : 'the selected group'} withdrew consent. They are excluded from every future computation.`, subject: { resourceId: req.params.id }, data: { changed: out.changed, cohort: cohort ?? null } });
    return out;
  }));

  // Coordinator → node: run an authorized job. The token's scope must match the job exactly.
  app.post('/internal/jobs', jobAuth, wrap(async (req) => {
    const job = req.body ?? {};
    const c = req.claims;
    const scoped = c.scope === 'compute' && c.jobId === job.jobId && c.clientId === job.clientId && c.resourceId === job.resourceId && c.algorithmId === job.algorithmId && c.purpose === job.purpose && c.policyVersion === job.policyVersion;
    if (!scoped) throw new TrustComputeError('token_scope', 'The job does not match the scope of its token.', 403);
    return node.execute(job, {
      authorizeRelease: async () => toCoordinator('/internal/authorize', { jobId: job.jobId }, 'authorize'),
    });
  }));

  app.get('/internal/algorithms/:id/spec', jobAuth, (req, res, next) => {
    if (req.claims.scope !== 'algorithm_view' || req.claims.algorithmId !== req.params.id) return next(new TrustComputeError('token_scope', 'Token not valid for this algorithm.', 403));
    res.json(node.algorithmSpec(req.params.id));
  });

  app.post('/internal/reset', jobAuth, wrap(async (req) => {
    if (req.claims.scope !== 'reset') throw new TrustComputeError('token_scope', 'Token not valid for reset.', 403);
    rmSync(stateFile, { force: true });
    consentChanges = [];
    def = build();
    await publishAll();
    return { ok: true, nodeId: node.nodeId };
  }));

  app.use((err, _req, res, _next) => {
    const status = err.status ?? (err instanceof TrustComputeError ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: { code: err.code ?? 'internal_error', message: status >= 500 ? 'Internal error.' : err.message } });
  });

  return { app, get node() { return node; }, publishAll, owner: def.owner, nodeId: def.node.nodeId };
}
