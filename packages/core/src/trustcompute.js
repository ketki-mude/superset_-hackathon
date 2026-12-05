// TrustCompute: the library's main entry point.
//
// It composes the registry, permissions, approvals, negotiator, executor, privacy,
// audit and receipt modules. Execution is delegated to an executor:
//   - LocalExecutor(node): the data lives in this process (single-node use, tests, examples)
//   - a remote executor:   the data lives in a separate owner service (see services/)
// Either way the pipeline is the same, and every security decision is deterministic.
import { Registry } from './registry/index.js';
import { ApprovalBook } from './approvals/index.js';
import { AuditLog } from './audit/index.js';
import { evaluate, recommend, DECISION, OPERATIONS, ALGORITHM_OPERATIONS } from './permissions/index.js';
import { checkCompatibility, validateParameters } from './compatibility/index.js';
import { findAlternative } from './negotiator/index.js';
import { scanForLeaks } from './privacy/index.js';
import { verifyReceipt } from './receipt/index.js';
import { LocalExecutor, TrustComputeError } from './executor/index.js';

export const LIBRARY_VERSION = '1.0.0';

export class TrustCompute {
  /**
   * @param {object} [config]
   * @param {{execute: Function}} [config.executor] how approved jobs reach the data
   * @param {import('./executor/index.js').ComputeNode} [config.node] shorthand for a LocalExecutor + auto-publish
   * @param {AuditLog} [config.audit]
   * @param {() => Date} [config.now]
   * @param {object} [config.state] previously saved state (toJSON())
   * @param {() => void} [config.onChange] called after every state change (for persistence)
   */
  constructor({ executor, node, audit, now = () => new Date(), state, onChange } = {}) {
    this.now = now;
    this.audit = audit ?? new AuditLog({ now });
    this.registry = new Registry({ state: state?.registry });
    this.approvals = new ApprovalBook({ now, state: state?.approvals });
    this.actors = new Map((state?.actors ?? []).map((a) => [a.id, a]));
    this.jobs = new Map((state?.jobs ?? []).map((j) => [j.id, j]));
    this.counters = { JOB: 0, ...(state?.counters ?? {}) };
    this.trustedKeys = new Set(state?.trustedKeys ?? []);
    this.onChange = onChange ?? (() => {});
    this.node = node ?? null;
    this.executor = executor ?? (node ? new LocalExecutor(node) : null);
  }

  #changed() {
    this.onChange();
  }

  #nextJobId() {
    this.counters.JOB += 1;
    return `JOB-${String(this.counters.JOB).padStart(4, '0')}`;
  }

  #event(e) {
    return this.audit.append(e);
  }

  // ------------------------------------------------------------- identities
  registerActor(actor) {
    this.actors.set(actor.id, structuredClone(actor));
    this.#changed();
    return actor;
  }

  getActor(id) {
    return this.actors.get(id) ?? null;
  }

  #actor(id) {
    const a = this.actors.get(id);
    if (!a) throw new TrustComputeError('unknown_actor', `Unknown actor ${id}`, 401);
    return a;
  }

  // --------------------------------------------------------------- registry
  /** Publishes approved metadata (never records). `meta` usually comes from ComputeNode.metadata(). */
  publish(meta, { actorId = meta.ownerId } = {}) {
    const was = this.registry.get(meta.id);
    const r = this.registry.publish(meta);
    if (meta.signingKeyFingerprint) this.trustedKeys.add(meta.signingKeyFingerprint);
    this.audit.addIdentifierPatterns(meta.dataset.identifierPatterns);
    this.#event({
      type: r.status === 'published' ? (was?.status === 'published' ? 'research.updated' : 'research.published') : 'research.registered',
      actor: actorId,
      status: 'success',
      title: r.status === 'published' ? (was?.status === 'published' ? 'Research listing updated' : 'Research published to the catalog') : 'Research registered as a draft',
      detail: `"${r.listing.title}": metadata, ${r.algorithms.length} algorithm description(s)${r.preview ? ' and a synthetic preview' : ''} registered. ${r.dataset.recordCount.toLocaleString()} records stayed in ${r.dataset.location.label}.`,
      subject: { resourceId: r.id },
      data: { recordsTransferred: 0, policyVersion: r.policy.version },
    });
    this.#changed();
    return r;
  }

  /** Single-node convenience: publish everything the attached node holds. */
  publishFromNode(resourceId) {
    if (!this.node) throw new Error('No local node attached');
    return this.publish(this.node.metadata(resourceId));
  }

  getResource(id) {
    return this.registry.get(id);
  }

  discover({ clientId, attributes = [], keywords = [], purpose }) {
    return this.registry.discover({ attributes, keywords, purpose, client: this.actors.get(clientId) });
  }

  // ------------------------------------------------------------ permissions
  checkPermission({ clientId, resourceId, operation, algorithmId = null, purpose, honourRejections = true }) {
    const resource = this.registry.get(resourceId);
    return evaluate({
      resource,
      client: this.actors.get(clientId),
      operation,
      target: ALGORITHM_OPERATIONS.includes(operation) ? algorithmId : null,
      purpose,
      grants: this.approvals.grantsFor(clientId),
      rejections: this.approvals.rejectionsFor(clientId),
      honourRejections,
      now: this.now(),
    });
  }

  checkCompatibility({ resourceId, algorithmId, attributes = [] }) {
    const r = this.registry.get(resourceId);
    const a = r?.algorithms.find((x) => x.id === algorithmId);
    if (!r || !a) return { compatible: false, problems: ['Unknown resource or algorithm.'], missingInputs: [], covers: [], uncovered: attributes };
    return checkCompatibility(a, r.dataset.schema, attributes);
  }

  findAlternative({ clientId, resourceId, requestedOperation, purpose, attributes = [], objective = '' }) {
    const r = this.registry.get(resourceId);
    if (!r) return null;
    const denied = this.checkPermission({ clientId, resourceId, operation: requestedOperation, purpose });
    return findAlternative({
      requestedOperation,
      resource: r,
      reason: denied.reason,
      objective,
      attributes,
      evaluateCompute: (algorithmId) => this.checkPermission({ clientId, resourceId, operation: 'compute', algorithmId, purpose, honourRejections: true }),
    });
  }

  // -------------------------------------------------------------- approvals
  requestAccess({ clientId, resourceId, purpose, objective, items, durationDays, planId = null, runId = null, attributes = [], autoRun = false, actor = clientId }) {
    const client = this.#actor(clientId);
    const resource = this.registry.get(resourceId);
    if (!resource) throw new TrustComputeError('unknown_resource', `Unknown resource ${resourceId}`, 404);
    if (!Array.isArray(items) || !items.length) throw new TrustComputeError('invalid_request', 'At least one operation is required.');
    const request = this.approvals.createRequest({ client, resource, purpose, objective, durationDays, planId: planId ?? runId, intentAttributes: attributes, autoRun });
    request.runId = runId;
    this.#event({
      type: 'request.submitted',
      actor,
      status: 'info',
      title: 'Access request submitted',
      detail: `${client.name} (${client.org}) asked for ${items.map((i) => OPERATIONS[i.operation]?.label ?? i.operation).join(' + ')} on "${resource.listing.title}" for "${purpose}".`,
      subject: { requestId: request.id, resourceId, runId },
      data: { operations: items.map((i) => i.operation), purpose },
    });
    for (const it of items) this.#addItem(request, it);
    const pending = request.items.filter((i) => i.status === 'pending');
    if (pending.length)
      this.#event({
        type: 'approval.requested',
        actor,
        status: 'pending',
        title: 'Owner approval requested',
        detail: `${pending.map((i) => i.label).join(' and ')} need${pending.length === 1 ? 's' : ''} approval from ${resource.owner.name}.`,
        subject: { requestId: request.id, resourceId, runId },
      });
    this.#changed();
    return this.approvals.view(request.id);
  }

  #addItem(request, { operation, algorithmId }) {
    if (!OPERATIONS[operation]) throw new TrustComputeError('invalid_request', `Unknown operation ${operation}`);
    const resource = this.registry.get(request.resourceId);
    const target = ALGORITHM_OPERATIONS.includes(operation) ? algorithmId ?? resource.algorithms[0]?.id : null;
    const decision = this.checkPermission({ clientId: request.clientId, resourceId: request.resourceId, operation, algorithmId: target, purpose: request.purpose, honourRejections: false });
    this.#event({
      type: 'policy.evaluated',
      actor: 'policy-engine',
      status: decision.allowed ? 'success' : decision.decision === DECISION.APPROVAL_REQUIRED ? 'pending' : 'blocked',
      title: `${OPERATIONS[operation].label}: ${decision.decision.replace('_', ' ')}`,
      detail: decision.reason,
      subject: { requestId: request.id, resourceId: request.resourceId, runId: request.runId },
      policy: { id: resource.policy.id, version: decision.policyVersion, rule: `${operation}:${resource.policy.operations[operation]?.mode}` },
      decision: { outcome: decision.decision, basis: decision.basis, ref: decision.ref },
    });
    const recommendation =
      decision.decision === DECISION.APPROVAL_REQUIRED
        ? recommend({
            operation,
            purpose: request.purpose,
            resource,
            client: this.actors.get(request.clientId),
            sensitiveAttributes: resource.dataset.schema.filter((a) => a.sensitive),
            recordCount: resource.dataset.recordCount,
            alternativeAvailable: ['dataset_access', 'dataset_download'].includes(operation),
          })
        : null;
    const algorithm = resource.algorithms.find((a) => a.id === target);
    return this.approvals.setItem(request, { operation, target, targetName: algorithm?.name ?? resource.dataset.name, decision, recommendation });
  }

  /** Owner decisions. Approvals immediately resume any job that was waiting for them. */
  decide(requestId, ownerId, decisions) {
    const { request, grants, rejected } = this.approvals.decide(requestId, ownerId, decisions);
    const owner = this.actors.get(ownerId);
    for (const g of grants)
      this.#event({
        type: 'grant.issued',
        actor: ownerId,
        status: 'success',
        title: `${OPERATIONS[g.operation].label} approved`,
        detail: `${owner?.name ?? ownerId} approved ${OPERATIONS[g.operation].label.toLowerCase()} for ${request.clientName} until ${g.expiresAt.slice(0, 10)} (${g.id}).`,
        subject: { requestId, resourceId: request.resourceId, runId: request.runId },
        decision: { outcome: 'authorized', basis: 'grant', ref: g.id },
      });
    for (const item of rejected) {
      this.#event({
        type: 'request.item_rejected',
        actor: ownerId,
        status: 'blocked',
        title: `${item.label} rejected`,
        detail: item.reason,
        subject: { requestId, resourceId: request.resourceId, runId: request.runId },
        decision: { outcome: 'prohibited', basis: 'rejection', ref: item.id },
      });
      // A job waiting on a rejected approval stays blocked; it is never silently retried.
      if (item.operation === 'compute')
        for (const job of this.jobs.values())
          if (job.status === 'awaiting_approval' && job.clientId === request.clientId && job.resourceId === request.resourceId && job.algorithm.id === item.target && job.purpose === request.purpose) {
            Object.assign(job, { status: 'blocked', stage: 'approval', blockedReason: `The owner rejected computation (${item.id}).`, completedAt: this.now().toISOString() });
            this.#event({ type: 'job.blocked', actor: 'policy-engine', status: 'blocked', title: 'Computation blocked', detail: `The owner rejected computation (${item.id}). Nothing was run.`, subject: { jobId: job.id, resourceId: job.resourceId, requestId, runId: job.runId } });
          }
    }
    const view = this.approvals.view(requestId);
    this.#event({
      type: 'request.decided',
      actor: ownerId,
      status: rejected.length ? 'warning' : 'success',
      title: view.status === 'approved' ? 'Request approved' : view.status === 'rejected' ? 'Request rejected' : 'Request partially approved',
      detail: request.items.map((i) => `${i.label}: ${i.status}`).join('; '),
      subject: { requestId, resourceId: request.resourceId, runId: request.runId },
    });
    this.#changed();
    return { request: view, grants, rejected, resumed: grants.length ? this.resumeWaitingJobs(request.clientId) : [] };
  }

  revoke(grantId, ownerId) {
    const grant = this.approvals.revoke(grantId, ownerId);
    this.#event({
      type: 'grant.revoked',
      actor: ownerId,
      status: 'warning',
      title: `${OPERATIONS[grant.operation].label} revoked`,
      detail: `Approval ${grant.id} was revoked. Future ${OPERATIONS[grant.operation].label.toLowerCase()} by this client will be refused.`,
      subject: { requestId: grant.requestId, resourceId: grant.resourceId },
    });
    this.#changed();
    return grant;
  }

  listRequests(filter) {
    return this.approvals.list(filter);
  }

  getRequest(id) {
    return this.approvals.view(id);
  }

  // ---------------------------------------------------------------- compute
  /**
   * Runs the full pipeline: validate → permissions → approvals → compatibility →
   * owner-side execution (consent, minimization, allowlisted algorithm, output
   * validation, release check, signed receipt) → coordinator-side leak scan.
   * Resolves when the job finishes or pauses for approval.
   */
  async compute({ clientId, resourceId, algorithmId, purpose, parameters = {}, cohortFilter = null, requestId = null, runId = null, trigger = 'client' }) {
    const client = this.actors.get(clientId);
    const resource = this.registry.get(resourceId);
    const algorithm = resource?.algorithms.find((a) => a.id === algorithmId);
    const job = {
      id: this.#nextJobId(),
      status: 'queued',
      stage: 'validating',
      clientId,
      client: client ? { id: client.id, name: client.name, org: client.org } : { id: clientId },
      ownerId: resource?.ownerId ?? null,
      owner: resource?.owner ?? null,
      resourceId,
      resourceTitle: resource?.listing.title ?? null,
      nodeId: resource?.nodeId ?? null,
      algorithm: algorithm ? { id: algorithm.id, name: algorithm.name, version: algorithm.version, codeHash: algorithm.codeHash } : { id: algorithmId },
      purpose,
      parameters,
      cohortFilter,
      requestId,
      runId,
      trigger,
      createdAt: this.now().toISOString(),
      execution: { location: resource?.dataset.location.label ?? null, nodeId: resource?.nodeId ?? null, recordsTransferred: 0 },
    };
    this.jobs.set(job.id, job);
    this.#event({ type: 'job.created', actor: trigger === 'agent' ? 'agent' : clientId, status: 'info', title: cohortFilter ? 'Narrow-cohort computation requested' : 'Computation requested', detail: `${algorithm?.name ?? algorithmId} on "${resource?.listing.title ?? resourceId}" for "${purpose}"${cohortFilter ? ` (cohort: ${cohortFilter.label})` : ''}.`, subject: { jobId: job.id, resourceId, requestId, runId } });
    this.#changed();
    return this.#run(job);
  }

  async #run(job) {
    const subject = { jobId: job.id, resourceId: job.resourceId, requestId: job.requestId, runId: job.runId };
    const block = (stage, reason, status = 'blocked') => {
      Object.assign(job, { status, stage, blockedReason: reason, completedAt: this.now().toISOString() });
      this.#event({ type: status === 'failed' ? 'job.failed' : 'job.blocked', actor: 'policy-engine', status: 'blocked', title: status === 'failed' ? 'Computation failed' : 'Computation blocked', detail: `${reason} Nothing was released.`, subject });
      this.#changed();
      return this.getJob(job.id);
    };

    // 1. Request validation (fail closed on anything unknown).
    const resource = this.registry.get(job.resourceId);
    if (!this.actors.get(job.clientId)) return block('validation', 'The client identity could not be validated.');
    if (!resource) return block('validation', 'The resource does not exist.');
    if (!resource.algorithms.some((a) => a.id === job.algorithm.id)) return block('validation', 'This algorithm is not approved for the resource.');
    if (typeof job.purpose !== 'string' || !job.purpose) return block('validation', 'A research purpose is required.');

    // 2-3. Permissions and approvals.
    const decision = this.checkPermission({ clientId: job.clientId, resourceId: job.resourceId, operation: 'compute', algorithmId: job.algorithm.id, purpose: job.purpose });
    job.authorization = { decision: decision.decision, basis: decision.basis, ref: decision.ref, reason: decision.reason, policyVersion: decision.policyVersion, policyHash: decision.policyHash, checks: decision.checks };
    this.#event({ type: 'policy.evaluated', actor: 'policy-engine', status: decision.allowed ? 'success' : decision.decision === DECISION.APPROVAL_REQUIRED ? 'pending' : 'blocked', title: `Local computation: ${decision.decision.replace('_', ' ')}`, detail: decision.reason, subject, policy: { id: resource.policy.id, version: decision.policyVersion, rule: `compute:${resource.policy.operations.compute?.mode}` }, decision: { outcome: decision.decision, basis: decision.basis, ref: decision.ref } });
    if (decision.decision === DECISION.APPROVAL_REQUIRED) {
      Object.assign(job, { status: 'awaiting_approval', stage: 'approval', blockedReason: decision.reason });
      this.#event({ type: 'job.paused', actor: 'policy-engine', status: 'pending', title: 'Paused: waiting for owner approval', detail: `${decision.reason} The computation resumes automatically once it is approved.`, subject });
      this.#changed();
      return this.getJob(job.id);
    }
    if (!decision.allowed) return block('authorization', decision.reason);

    // 4. Compatibility and parameters, checked against metadata before dispatch.
    const algorithm = resource.algorithms.find((a) => a.id === job.algorithm.id);
    const compat = checkCompatibility(algorithm, resource.dataset.schema);
    const params = validateParameters(algorithm, job.parameters);
    if (!compat.compatible || !params.valid) return block('inputs', `Incorrect algorithm inputs: ${[...compat.problems, ...params.errors].join(' ')}`);
    job.parameters = params.value;

    if (!this.executor) return block('dispatch', 'No executor is configured for this resource.', 'failed');
    job.status = 'running';
    job.stage = 'executing';
    job.approvalReferences = this.approvals
      .grantsFor(job.clientId)
      .filter((g) => g.status === 'active' && g.resourceId === job.resourceId && g.purpose === job.purpose)
      .map((g) => `${g.itemId} (${g.id})`);
    this.#event({ type: 'job.dispatched', actor: 'coordinator', status: 'info', title: 'Sent to the owner’s environment', detail: `Scoped job token issued for ${job.algorithm.name}. The coordinator never receives the records.`, subject });
    this.#changed();

    let out;
    try {
      out = await this.executor.execute(
        {
          jobId: job.id,
          clientId: job.clientId,
          client: job.client,
          resourceId: job.resourceId,
          nodeId: job.nodeId,
          algorithmId: job.algorithm.id,
          purpose: job.purpose,
          parameters: job.parameters,
          cohortFilter: job.cohortFilter,
          requestId: job.requestId,
          policyVersion: resource.policy.version,
          authorization: { decision: decision.decision, basis: decision.basis, ref: decision.ref },
          approvalReferences: job.approvalReferences,
        },
        { authorizeRelease: async () => this.authorizeRelease(job.id) }
      );
    } catch (err) {
      return block('dispatch', `The owner environment could not complete the job (${err.message}).`, 'failed');
    }
    for (const e of out.events ?? []) this.#event({ type: e.type, actor: e.actor, status: e.status, title: e.title, detail: e.detail, subject, data: e.data ?? null });

    // 5. Coordinator-side checks before anything is stored or returned.
    const leaks = scanForLeaks({ result: out.result ?? null, highlights: out.highlights ?? [] }, { identifierPatterns: resource.dataset.identifierPatterns, attributeNames: resource.dataset.schema.map((a) => a.name) });
    const release = out.status === 'completed' ? this.authorizeRelease(job.id) : { allowed: true };
    const receiptCheck = out.receipt ? verifyReceipt(out.receipt, { trustedFingerprints: [...this.trustedKeys] }) : { valid: false };
    Object.assign(job, {
      consent: out.consent ?? null,
      cohort: out.cohort ?? null,
      execution: { ...job.execution, ...out.execution },
      privacyChecks: out.privacyChecks ?? [],
      ownerChecks: out.ownerChecks ?? [],
      suppressedCells: out.suppressedCells ?? 0,
      comparison: out.comparison ?? null,
      receipt: out.receipt ?? null,
      receiptVerification: receiptCheck,
    });
    if (out.status !== 'completed') return block(out.stage ?? 'owner', out.blockedReason ?? 'The owner environment did not release results.', out.status === 'failed' ? 'failed' : 'blocked');
    if (leaks.length) return block('coordinator_scan', 'The coordinator detected identifier-shaped or record-level content in the returned results.');
    if (!release.allowed) return block('release', `Authorization was no longer valid at release (${release.reason}).`);
    if (!receiptCheck.valid || receiptCheck.trusted === false) return block('receipt', 'The trust receipt was missing, invalid or signed by an unknown key.');

    Object.assign(job, { status: 'completed', stage: 'released', result: out.result, highlights: out.highlights ?? [], outputHash: out.outputHash, completedAt: this.now().toISOString() });
    this.#event({ type: 'job.completed', actor: 'coordinator', status: 'success', title: 'Results received and verified', detail: `Receipt signature verified (key ${receiptCheck.fingerprint.slice(7)}). Output hash ${out.outputHash.slice(7, 19)}.`, subject });
    this.#changed();
    return this.getJob(job.id);
  }

  /** Called by the owner environment immediately before it releases results. */
  authorizeRelease(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return { allowed: false, reason: 'unknown job' };
    const d = this.checkPermission({ clientId: job.clientId, resourceId: job.resourceId, operation: 'compute', algorithmId: job.algorithm.id, purpose: job.purpose });
    return { allowed: d.allowed, reason: d.reason, ref: d.ref };
  }

  /** Re-runs every job that was paused for approval and is now authorized. */
  resumeWaitingJobs(clientId) {
    const waiting = [...this.jobs.values()].filter((j) => j.status === 'awaiting_approval' && (!clientId || j.clientId === clientId));
    const started = [];
    for (const job of waiting) {
      const d = this.checkPermission({ clientId: job.clientId, resourceId: job.resourceId, operation: 'compute', algorithmId: job.algorithm.id, purpose: job.purpose });
      if (!d.allowed) continue;
      this.#event({ type: 'job.resumed', actor: 'coordinator', status: 'info', title: 'Approval received, so the computation resumed', detail: `${d.reason} No further action was needed.`, subject: { jobId: job.id, resourceId: job.resourceId, requestId: job.requestId, runId: job.runId } });
      job.status = 'queued';
      started.push({ jobId: job.id, promise: this.#run(job) });
    }
    return started;
  }

  getJob(id) {
    const j = this.jobs.get(id);
    return j ? structuredClone(j) : null;
  }

  listJobs({ clientId, ownerId, runId } = {}) {
    return [...this.jobs.values()]
      .filter((j) => (!clientId || j.clientId === clientId) && (!ownerId || j.ownerId === ownerId) && (!runId || j.runId === runId))
      .map((j) => this.getJob(j.id))
      .reverse();
  }

  /** Attempts to copy records out are evaluated like any other operation. */
  requestExport({ clientId, resourceId, purpose, runId = null, actor = clientId }) {
    const d = this.checkPermission({ clientId, resourceId, operation: 'dataset_download', purpose });
    const subject = { resourceId, runId };
    if (d.allowed) {
      this.#event({ type: 'export.allowed', actor: 'policy-engine', status: 'warning', title: 'Export allowed by policy', detail: d.reason, subject });
      return { blocked: false, decision: d };
    }
    this.#event({ type: 'export.blocked', actor: 'policy-engine', status: 'blocked', title: 'Raw data export blocked', detail: `${d.reason} No records were transferred.`, subject, policy: { rule: 'dataset_download' }, decision: { outcome: d.decision, basis: d.basis, ref: d.ref } });
    const alternative = this.findAlternative({ clientId, resourceId, requestedOperation: 'dataset_download', purpose });
    this.#changed();
    return { blocked: true, decision: d, alternative };
  }

  // ------------------------------------------------------------------ trust
  privacyReport(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) throw new TrustComputeError('unknown_job', `Unknown job ${jobId}`, 404);
    const request = job.requestId ? this.approvals.view(job.requestId) : null;
    const blocked = this.audit.events.filter((e) => e.subject?.resourceId === job.resourceId && e.status === 'blocked' && ['export.blocked', 'job.blocked', 'results.blocked', 'request.item_rejected', 'agent.tool_blocked'].includes(e.type) && (!job.runId || !e.subject?.runId || e.subject.runId === job.runId || e.type !== 'agent.tool_blocked'));
    return {
      jobId: job.id,
      status: job.status,
      requested: request ? request.items.map((i) => ({ operation: i.operation, label: i.label, status: i.status, reason: i.reason, decidedBy: i.decidedBy })) : [],
      authorized: job.authorization?.decision === 'authorized' ? { operation: 'compute', label: OPERATIONS.compute.label, basis: job.authorization.basis, reference: job.authorization.ref } : null,
      owner: job.owner,
      client: job.client,
      purpose: job.purpose,
      consent: job.consent ?? null,
      cohort: job.cohort ?? null,
      execution: job.execution,
      algorithm: job.algorithm,
      policy: { version: job.authorization?.policyVersion ?? null, hash: job.authorization?.policyHash ?? null },
      authorizationChecks: job.authorization?.checks ?? [],
      ownerChecks: job.ownerChecks ?? [],
      checks: job.privacyChecks ?? [],
      blockedOperations: blocked.slice(-12).map((e) => ({ at: e.ts, title: e.title, reason: e.detail, eventId: e.id })),
      rawDataTransferred: false,
      recordsTransferred: job.execution.recordsTransferred ?? 0,
      receiptVerification: job.receiptVerification ?? null,
    };
  }

  getReceipt(jobId) {
    return this.jobs.get(jobId)?.receipt ?? null;
  }

  verifyReceipt(receipt) {
    return verifyReceipt(receipt, { trustedFingerprints: [...this.trustedKeys] });
  }

  toJSON() {
    return { registry: this.registry.toJSON(), approvals: this.approvals.toJSON(), actors: [...this.actors.values()], jobs: [...this.jobs.values()], counters: this.counters, trustedKeys: [...this.trustedKeys] };
  }
}
