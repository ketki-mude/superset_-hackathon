// Coordination service: registry, identities, requests and approvals, agent
// orchestration, job tracking, privacy-safe audit and trust reports.
// It never receives raw records: owner nodes send metadata and validated aggregates only.
import express from 'express';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from '@trustcompute/core';
import { TrustCompute, AuditLog, signToken, verifyToken, TrustComputeError, OPERATIONS, LIBRARY_VERSION } from '@trustcompute/core';
import { Store } from './store.js';
import { RemoteExecutor } from './remote-executor.js';
import { buildTools } from './agent/tools.js';
import { AgentRunner } from './agent/runner.js';
import { renderReport } from './report.js';

const here = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(here, '..', '..', '..');

export const CLIENTS = [
  { id: 'client-kestrel', kind: 'client', persona: 'Researcher B', name: 'Dr. Tomas Reyes', title: 'Clinical Data Scientist', org: 'Kestrel Valley Research Hospital', credential: { id: 'CRED-KVR-5170', status: 'verified', type: 'Institutional research credential (simulated)', issuer: 'Simulated credential registry', expires: '2027-01-31' } },
  { id: 'client-northgate', kind: 'client', name: 'Sam Okoro', title: 'Fraud Research Lead', org: 'Northgate Payments Risk Lab', credential: { id: 'CRED-NPR-3302', status: 'verified', type: 'Financial research credential (simulated)', issuer: 'Simulated credential registry', expires: '2027-05-31' } },
  { id: 'client-unverified', kind: 'client', name: 'J. Doe', title: 'Independent analyst', org: 'Unverified Analytics Ltd', credential: { id: null, status: 'unverified', type: 'None on file', issuer: null, expires: null } },
];

export const DEMO = { owner: 'owner-aldermoor', client: 'client-kestrel', resource: 'res-bmi-glucose', algorithm: 'bmi-glucose-correlation' };

export function createCoordinator({ dbFile = ':memory:', nodeUrls, nodeSecret, sessionSecret, provider = null, fetchImpl = fetch, evaluationCommand = null, now } = {}) {
  if (!nodeSecret || !sessionSecret) throw new Error('NODE_SHARED_SECRET and SESSION_SECRET are required');
  const store = new Store(dbFile);
  const executor = new RemoteExecutor({ nodeUrls, nodeSecret, fetchImpl });
  const streams = new Set();
  let tc;
  let runner;
  const uiMarks = new Set();
  let saveTimer = null;

  function build({ fresh = false } = {}) {
    if (fresh) store.clear();
    const state = fresh ? null : store.load('tc');
    const audit = new AuditLog({ initial: fresh ? [] : store.events(), onAppend: (e) => store.appendEvent(e), now });
    tc = new TrustCompute({
      executor,
      audit,
      state,
      now,
      onChange: () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => store.save('tc', tc.toJSON()), 30);
      },
    });
    for (const r of tc.registry.resources.values()) tc.audit.addIdentifierPatterns(r.dataset.identifierPatterns);
    for (const c of CLIENTS) if (!tc.getActor(c.id)) tc.registerActor(c);
    tc.audit.subscribe((e) => {
      const frame = `id: ${e.seq}\nevent: audit\ndata: ${JSON.stringify(e)}\n\n`;
      for (const res of streams) res.write(frame);
    });
    const tools = buildTools({ tc, ownerSpec: specFor });
    runner = new AgentRunner({ tc, tools, provider, persist: (run) => store.saveRun(run) });
    runner.load(fresh ? [] : store.runs());
    if (fresh) uiMarks.clear();
  }

  async function specFor({ clientId, resourceId, algorithmId, purpose }) {
    const d = tc.checkPermission({ clientId, resourceId, operation: 'algorithm_view', algorithmId, purpose });
    if (!d.allowed) throw new TrustComputeError('not_authorized', d.reason, 403, { decision: d.decision });
    const r = tc.getResource(resourceId);
    const spec = await executor.algorithmSpec(r.nodeId, algorithmId);
    return { ...spec, authorizedBy: d.ref };
  }

  build();

  // ----------------------------------------------------------- helpers
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).then((out) => (out === undefined ? null : res.json(out))).catch(next);
  const bearer = (req) => (req.headers.authorization ?? '').replace(/^Bearer /, '') || String(req.query.token ?? '');

  const auth = (kind) => (req, _res, next) => {
    const claims = verifyToken(bearer(req), sessionSecret);
    const actor = claims && tc.getActor(claims.sub);
    if (!actor) return next(new TrustComputeError('unauthorized', 'Sign in with a demo identity first (POST /api/session).', 401));
    if (kind && actor.kind !== kind) return next(new TrustComputeError('forbidden', `This action needs a ${kind} identity.`, 403));
    req.actor = actor;
    next();
  };
  const nodeAuth = (scope) => (req, _res, next) => {
    const claims = verifyToken(bearer(req), nodeSecret);
    if (!claims || claims.aud !== 'coordinator' || claims.scope !== scope || !nodeUrls[claims.iss]) return next(new TrustComputeError('unauthorized', 'A valid owner-node service token is required.', 401));
    req.nodeId = claims.iss;
    next();
  };
  const jobVisible = (job, actor) => job && (job.clientId === actor.id || job.ownerId === actor.id);

  // ------------------------------------------------------------ public
  app.get('/api/health', (_req, res) =>
    res.json({ ok: true, service: 'coordinator', libraryVersion: LIBRARY_VERSION, agent: provider ? { mode: 'llm', provider: provider.name, label: provider.label, model: provider.model } : { mode: 'deterministic', label: 'Deterministic workflow (no LLM configured)' }, nodes: Object.keys(nodeUrls), resources: tc.registry.resources.size, demo: DEMO })
  );
  app.get('/api/actors', (_req, res) => res.json({ actors: [...tc.actors.values()].filter((a) => a.id !== 'client-unverified'), demo: DEMO }));
  app.post('/api/session', (req, res, next) => {
    const actor = tc.getActor(req.body?.actorId);
    if (!actor || actor.id === 'client-unverified') return next(new TrustComputeError('unknown_actor', 'Unknown demo identity.', 404));
    res.json({ token: signToken({ sub: actor.id, kind: actor.kind }, sessionSecret, { ttlMs: 12 * 3600_000 }), actor });
  });

  // Registry
  app.get('/api/resources', auth(), (req, res) => res.json({ resources: req.actor.kind === 'owner' ? tc.registry.list({ ownerId: req.actor.id }) : tc.registry.list({ client: req.actor }) }));
  app.get('/api/resources/:id', auth(), (req, res, next) => {
    const r = tc.getResource(req.params.id);
    const visible = r && (r.ownerId === req.actor.id || tc.registry.list({ client: req.actor }).some((x) => x.id === r.id));
    if (!visible) return next(new TrustComputeError('not_found', 'Unknown resource.', 404));
    res.json(r);
  });
  app.get('/api/resources/:id/algorithms/:algorithmId/spec', auth('client'), wrap((req) => specFor({ clientId: req.actor.id, resourceId: req.params.id, algorithmId: req.params.algorithmId, purpose: req.query.purpose })));
  const registerMetadata = (req) => {
    const meta = req.body?.metadata;
    if (meta?.nodeId !== req.nodeId) throw new TrustComputeError('forbidden', 'A node can only register its own resources.', 403);
    if (!tc.getActor(meta.ownerId)) tc.registerActor({ ...meta.owner, kind: 'owner' });
    const r = tc.publish(meta);
    return { id: r.id, status: r.status, policyVersion: r.policy.version, recordsReceived: 0 };
  };
  app.post('/api/resources', nodeAuth('registry'), wrap(registerMetadata));
  app.post('/internal/registry', nodeAuth('registry'), wrap(registerMetadata));
  app.post('/internal/events', nodeAuth('events'), wrap((req) => {
    const e = req.body?.event ?? {};
    tc.audit.append({ type: String(e.type ?? 'node.event'), actor: String(e.actor ?? req.nodeId), status: e.status ?? 'info', title: String(e.title ?? 'Owner node event'), detail: String(e.detail ?? ''), subject: e.subject ?? {}, data: e.data ?? null });
    return { ok: true };
  }));
  app.post('/internal/authorize', nodeAuth('authorize'), wrap((req) => {
    const job = tc.jobs.get(req.body?.jobId);
    if (!job || job.nodeId !== req.nodeId) return { allowed: false, reason: 'unknown job for this node' };
    return tc.authorizeRelease(job.id);
  }));

  // Agent
  app.post('/api/agent', auth('client'), wrap((req) => runner.start({ clientId: req.actor.id, objective: String(req.body?.objective ?? ''), mode: req.body?.mode })));
  app.get('/api/agent/runs', auth('client'), (req, res) => res.json({ runs: runner.list({ clientId: req.actor.id }) }));
  app.get('/api/agent/runs/:id', auth(), (req, res, next) => {
    const run = runner.get(req.params.id);
    if (!run || (run.clientId !== req.actor.id && req.actor.kind !== 'owner')) return next(new TrustComputeError('not_found', 'Unknown run.', 404));
    res.json(run);
  });

  // Requests and approvals
  app.post('/api/requests', auth('client'), wrap((req) => {
    const b = req.body ?? {};
    return tc.requestAccess({ clientId: req.actor.id, resourceId: b.resourceId, purpose: b.purpose, objective: String(b.objective ?? ''), items: b.items, durationDays: b.durationDays, attributes: b.attributes ?? [], runId: b.runId ?? null });
  }));
  app.get('/api/requests', auth(), (req, res) => res.json({ requests: req.actor.kind === 'owner' ? tc.listRequests({ ownerId: req.actor.id }) : tc.listRequests({ clientId: req.actor.id }) }));
  app.patch('/api/requests/:id', auth('owner'), wrap((req) => {
    const out = tc.decide(req.params.id, req.actor.id, req.body?.decisions ?? []);
    runner.onDecision(req.params.id, out.resumed).catch(() => {});
    return { request: out.request, grants: out.grants, resumedJobs: out.resumed.map((r) => r.jobId) };
  }));
  app.post('/api/grants/:id/revoke', auth('owner'), wrap((req) => tc.revoke(req.params.id, req.actor.id)));

  // Computation
  app.post('/api/compute', auth('client'), wrap(async (req) => {
    const b = req.body ?? {};
    let resourceId = b.resourceId;
    let algorithmId = b.algorithmId;
    let purpose = b.purpose;
    let runId = b.runId ?? null;
    let requestId = b.requestId ?? null;
    if (b.jobId) {
      // A re-run belongs to the same agent run and request as the job it repeats.
      const prev = tc.getJob(b.jobId);
      if (!prev || prev.clientId !== req.actor.id) throw new TrustComputeError('not_found', 'Unknown job.', 404);
      ({ resourceId, purpose } = prev);
      algorithmId = prev.algorithm.id;
      runId ??= prev.runId ?? null;
      requestId ??= prev.requestId ?? null;
    }
    const promise = tc.compute({ clientId: req.actor.id, resourceId, algorithmId, purpose, parameters: b.parameters ?? {}, cohortFilter: b.cohortFilter ?? null, requestId, runId });
    if (b.wait) return promise;
    const id = `JOB-${String(tc.counters.JOB).padStart(4, '0')}`;
    promise.catch(() => {});
    return tc.getJob(id);
  }));
  app.get('/api/jobs', auth(), (req, res) => res.json({ jobs: req.actor.kind === 'owner' ? tc.listJobs({ ownerId: req.actor.id }) : tc.listJobs({ clientId: req.actor.id }) }));
  app.get('/api/jobs/:id', auth(), (req, res, next) => {
    const job = tc.getJob(req.params.id);
    if (!jobVisible(job, req.actor)) return next(new TrustComputeError('not_found', 'Unknown job.', 404));
    res.json(job);
  });
  app.post('/api/exports', auth('client'), wrap((req) => tc.requestExport({ clientId: req.actor.id, resourceId: req.body?.resourceId, purpose: req.body?.purpose })));

  // Audit and reports
  app.get('/api/audit', auth(), (req, res) => res.json({ events: tc.audit.query({ jobId: req.query.jobId, runId: req.query.runId, since: req.query.since ? Number(req.query.since) : undefined, limit: req.query.limit ? Number(req.query.limit) : undefined }).filter((e) => !req.query.runId || e.subject?.runId === req.query.runId) }));
  app.get('/api/audit/verify', auth(), (_req, res) => res.json(tc.audit.verify()));
  app.get('/api/audit/stream', auth(), (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(`retry: 2000\nevent: hello\ndata: ${JSON.stringify({ seq: tc.audit.seq })}\n\n`);
    const since = Number(req.headers['last-event-id'] ?? req.query.since ?? NaN);
    if (Number.isFinite(since)) for (const e of tc.audit.query({ since })) res.write(`id: ${e.seq}\nevent: audit\ndata: ${JSON.stringify(e)}\n\n`);
    streams.add(res);
    const ping = setInterval(() => res.write(': keep-alive\n\n'), 15000);
    req.on('close', () => {
      clearInterval(ping);
      streams.delete(res);
    });
  });
  app.get('/api/reports/:id', auth(), (req, res, next) => {
    const job = tc.getJob(req.params.id);
    if (!jobVisible(job, req.actor)) return next(new TrustComputeError('not_found', 'Unknown job.', 404));
    res.json({ job, privacy: tc.privacyReport(job.id), receipt: job.receipt, run: job.runId ? runner.get(job.runId) : null });
  });
  app.get('/api/reports/:id/download', auth(), (req, res, next) => {
    const job = tc.getJob(req.params.id);
    if (!jobVisible(job, req.actor)) return next(new TrustComputeError('not_found', 'Unknown job.', 404));
    if (req.query.format === 'json') {
      res.setHeader('Content-Disposition', `attachment; filename="${job.id}-report.json"`);
      return res.json({ job, receipt: job.receipt, privacy: tc.privacyReport(job.id) });
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${job.id}-report.md"`);
    res.send(renderReport(job));
  });
  app.post('/api/receipts/verify', (req, res) => res.json(tc.verifyReceipt(req.body?.receipt ?? req.body)));

  // Owner and client views
  app.get('/api/owner/overview', auth('owner'), (req, res) => res.json(ownerOverview(req.actor)));
  app.get('/api/workspace', auth('client'), (req, res) =>
    res.json({ runs: runner.list({ clientId: req.actor.id }), requests: tc.listRequests({ clientId: req.actor.id }), jobs: tc.listJobs({ clientId: req.actor.id }), grants: tc.approvals.grantsFor(req.actor.id) })
  );

  // Evaluations
  app.get('/api/evaluations', auth(), (_req, res) => res.json(store.load('evaluations:latest') ?? { total: 0, passed: 0, failed: 0, results: [], startedAt: null }));
  app.post('/api/evaluations/run', auth(), wrap(async () => {
    const report = await runEvaluations(evaluationCommand);
    store.save('evaluations:latest', report);
    tc.audit.append({ type: 'evaluation.completed', actor: 'evaluator', status: report.failed ? 'warning' : 'success', title: `Reliability evaluation: ${report.passed}/${report.total} passed`, detail: `Ran in isolated, in-memory services. Demo data was not touched.` });
    return report;
  }));

  // Demo helpers
  app.get('/api/demo/progress', (_req, res) => res.json(progress()));
  app.post('/api/demo/progress/:step', (req, res) => {
    if (['trust', 'receipt'].includes(req.params.step)) uiMarks.add(req.params.step);
    res.json(progress());
  });
  app.post('/api/demo/reset', wrap(async () => {
    build({ fresh: true });
    const results = await Promise.allSettled(Object.keys(nodeUrls).map((id) => executor.reset(id)));
    for (const res of streams) res.write(`event: reset\ndata: {}\n\n`);
    return { ok: true, nodes: results.map((r, i) => ({ nodeId: Object.keys(nodeUrls)[i], ok: r.status === 'fulfilled' })) };
  }));
  app.get('/api/developer/reference', (_req, res) =>
    res.json({
      package: '@trustcompute/core',
      version: LIBRARY_VERSION,
      exports: Object.keys(core).sort(),
      trustComputeMethods: Object.getOwnPropertyNames(TrustCompute.prototype).filter((m) => m !== 'constructor'),
      computeNodeMethods: Object.getOwnPropertyNames(core.ComputeNode.prototype).filter((m) => m !== 'constructor'),
      agentTools: buildTools({ tc }).definitions().map((t) => ({ name: t.name, description: t.description })),
      operations: OPERATIONS,
    })
  );

  app.use((err, _req, res, _next) => {
    const status = err.status ?? (err instanceof TrustComputeError ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: { code: err.code ?? 'internal_error', message: status >= 500 ? 'Internal error.' : err.message, details: err.details ?? null } });
  });

  // ---------------------------------------------------------- derived views
  function ownerOverview(owner) {
    const resources = tc.registry.list({ ownerId: owner.id });
    const ids = new Set(resources.map((r) => r.id));
    const jobs = tc.listJobs({ ownerId: owner.id });
    const completed = jobs.filter((j) => j.status === 'completed');
    const requests = tc.listRequests({ ownerId: owner.id });
    const price = (j) => {
      const p = tc.getResource(j.resourceId)?.policy.pricing;
      return p?.model === 'per_computation' ? p.amountUsd ?? 0 : 0;
    };
    return {
      owner,
      resources: resources.map((r) => ({ id: r.id, title: r.listing.title, status: r.status, policyVersion: r.policy.version })),
      requests,
      grants: tc.listRequests({ ownerId: owner.id }).length ? [...tc.approvals.grants.values()].filter((g) => ids.has(g.resourceId)) : [],
      jobs,
      stats: {
        publishedResearch: resources.filter((r) => r.status === 'published').length,
        draftResearch: resources.filter((r) => r.status !== 'published').length,
        requestsReceived: requests.length,
        pendingRequests: requests.filter((r) => r.items.some((i) => i.status === 'pending')).length,
        approvedItems: requests.flatMap((r) => r.items).filter((i) => i.status === 'approved').length,
        completedComputations: completed.length,
        blockedComputations: jobs.filter((j) => j.status === 'blocked').length,
        reusingInstitutions: new Set(completed.map((j) => j.client.org)).size,
        recordsAnalysedInPlace: completed.reduce((a, j) => a + (j.cohort?.included ?? 0), 0),
        simulatedEarningsUsd: completed.reduce((a, j) => a + price(j), 0),
        history: completed.map((j) => ({ jobId: j.id, client: j.client.name, organization: j.client.org, algorithm: `${j.algorithm.name} v${j.algorithm.version}`, resource: j.resourceTitle, at: j.completedAt, records: j.cohort?.included })),
      },
    };
  }

  function progress() {
    const ev = tc.audit.events;
    const has = (type, pred = () => true) => ev.some((e) => e.type === type && pred(e));
    const runs = runner.list({ clientId: DEMO.client });
    const calls = runs.flatMap((r) => r.toolCalls);
    const jobs = tc.listJobs({ clientId: DEMO.client });
    const done = jobs.filter((j) => j.status === 'completed');
    const revokedSeq = ev.find((e) => e.type === 'consent.revoked')?.seq ?? Infinity;
    const steps = [
      ['publish', 'owner', 'Researcher A publishes research and algorithm metadata (no data uploaded)', tc.getResource(DEMO.resource)?.status === 'published'],
      ['objective', 'client', 'Researcher B gives the agent a research objective', runs.length > 0],
      ['discover', 'client', 'The agent discovers the research and its existing algorithm', calls.some((c) => c.name === 'discoverResources' && c.result?.resources?.some((r) => r.resourceId === DEMO.resource))],
      ['prohibited', 'client', 'The library reports that raw dataset download is prohibited', has('export.blocked') || calls.some((c) => c.name === 'checkPermissions' && c.result?.decisions?.some((d) => d.operation === 'dataset_download' && d.decision === 'prohibited'))],
      ['alternative', 'client', 'The agent adapts and proposes local computation instead', calls.some((c) => c.name === 'findAlternative' && c.result?.alternativeFound)],
      ['request', 'client', 'The agent requests approval for algorithm reuse and computation', tc.listRequests({ clientId: DEMO.client }).some((r) => r.items.some((i) => i.operation === 'compute'))],
      ['approve', 'owner', 'Researcher A approves; dataset export stays prohibited', [...tc.approvals.grants.values()].some((g) => g.clientId === DEMO.client && g.operation === 'compute')],
      ['resume', 'client', 'The workflow resumes automatically', has('job.resumed') || has('agent.resumed')],
      ['compute', 'client', 'Consent is validated and the algorithm runs where the data lives', done.length > 0],
      ['results', 'client', 'Validated findings and charts are shown', done.length > 0],
      ['consent', 'owner', 'Consent is withdrawn for a synthetic cohort', Number.isFinite(revokedSeq)],
      ['rerun', 'client', 'The re-run uses fewer records and the results change', done.some((j) => j.comparison && j.comparison.delta < 0)],
      ['blocked', 'client', 'An unauthorized export or unsafe output is blocked', ev.some((e) => ['export.blocked', 'results.blocked', 'job.blocked'].includes(e.type))],
      ['trust', 'trust', 'Trust & Reports shows tool calls, policy decisions and evaluations', uiMarks.has('trust')],
      ['receipt', 'trust', 'The signed computation trust receipt is verified', uiMarks.has('receipt') && done.some((j) => j.receipt)],
    ].map(([id, portal, label, ok], i) => ({ id, portal, label, number: i + 1, done: !!ok }));
    return { steps, completed: steps.filter((s) => s.done).length, total: steps.length, next: steps.find((s) => !s.done)?.id ?? null };
  }

  return {
    app,
    get tc() {
      return tc;
    },
    get runner() {
      return runner;
    },
    store,
    streams,
  };
}

/** Runs the evaluation suite in a child process so it can never touch live demo state. */
export function runEvaluations(command) {
  const [cmd, ...args] = command ?? [process.execPath, join(REPO_ROOT, 'tests', 'run-evaluations.js'), '--json'];
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: REPO_ROOT, env: { ...process.env, LLM_PROVIDER: process.env.EVAL_LLM_PROVIDER ?? 'none' } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const timer = setTimeout(() => child.kill('SIGKILL'), 120_000);
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out.slice(out.indexOf('{'))));
      } catch {
        reject(new Error(`Evaluation run failed: ${err.slice(-300) || 'no output'}`));
      }
    });
  });
}
