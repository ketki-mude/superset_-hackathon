// executor: allowlisted algorithms and the owner-side ComputeNode.
//
// The ComputeNode runs inside the resource owner's environment. It holds the private
// rows and consent records (in private fields, never returned), re-validates every
// job on its own, executes only allowlisted algorithms, validates the output, asks
// for a final authorization check before release, and signs a trust receipt.
import { sha256Hex, hashOf } from '../canonical.js';
import { normalizePolicy, policyHash, OPERATIONS } from '../permissions/index.js';
import { evaluateConsent, consentStatus } from '../consent/index.js';
import { checkCompatibility, validateParameters } from '../compatibility/index.js';
import { validateOutput, DEFAULT_PRIVACY_RULES } from '../privacy/index.js';
import { signReceipt, keyFingerprint, generateSigningKeys, hashOutput } from '../receipt/index.js';
import { mulberry32, normal, clamp, seedFromString } from '../rng.js';
import { mean, sd, quantile, round } from '../stats.js';

export { signToken, verifyToken } from './tokens.js';

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export class TrustComputeError extends Error {
  constructor(code, message, status = 400, details = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/**
 * Declares an allowlisted algorithm. Only algorithms defined in the owner's own code
 * can run; jobs reference them by id and may only pass validated parameters.
 */
export function defineAlgorithm(def) {
  for (const key of ['id', 'name', 'version', 'description', 'inputs', 'outputs', 'run', 'outputSchema']) {
    if (def[key] === undefined) throw new Error(`defineAlgorithm: "${key}" is required (${def.id ?? 'unnamed'})`);
  }
  if (typeof def.run !== 'function') throw new Error('defineAlgorithm: run must be a function');
  return Object.freeze({ parameters: {}, spec: null, describe: null, ...def, codeHash: 'sha256:' + sha256Hex(def.run.toString()) });
}

export const publicAlgorithm = ({ run, describe, spec, ...rest }) => rest;

export class ComputeNode {
  #datasets = new Map();
  #privateKeyPem;

  constructor({ nodeId, nodeLabel, owner, signingKeys, audit = null, now = () => new Date(), stepDelayMs = 0 }) {
    if (!nodeId || !owner?.id) throw new Error('ComputeNode needs nodeId and owner');
    this.nodeId = nodeId;
    this.nodeLabel = nodeLabel ?? nodeId;
    this.owner = owner;
    this.audit = audit;
    this.now = now;
    this.stepDelayMs = stepDelayMs;
    this.algorithms = new Map();
    this.resources = new Map();
    this.releases = new Map();
    const keys = signingKeys ?? generateSigningKeys();
    this.#privateKeyPem = keys.privateKeyPem;
    this.publicKeyPem = keys.publicKeyPem;
    this.fingerprint = keyFingerprint(keys.publicKeyPem);
    this.counter = 0;
  }

  // ------------------------------------------------------------ registration
  registerDataset({ id, name, description = '', schema, subjectKey, subjectLabel = 'record', identifierPatterns = [], rows, consent, location = {} }) {
    if (!schema.some((a) => a.name === subjectKey)) throw new Error(`subjectKey "${subjectKey}" must be in the schema`);
    const meta = { id, name, description, schema, subjectKey, subjectLabel, identifierPatterns, recordCount: rows.length, location: { nodeId: this.nodeId, label: location.label ?? this.nodeLabel, region: location.region ?? null } };
    const consentMap = consent instanceof Map ? new Map(consent) : new Map((consent ?? []).map((c) => [c.subjectId, c]));
    this.#datasets.set(id, { meta, rows: rows.map((r) => Object.freeze({ ...r })), consent: consentMap });
    return meta;
  }

  registerAlgorithm(algorithm) {
    if (!algorithm.codeHash) throw new Error('Register algorithms created with defineAlgorithm()');
    this.algorithms.set(algorithm.id, algorithm);
    return publicAlgorithm(algorithm);
  }

  registerResource({ id, datasetId, algorithmIds, domain = 'general', listing, policy, status = 'draft' }) {
    if (!this.#datasets.has(datasetId)) throw new Error(`Unknown dataset ${datasetId}`);
    for (const a of algorithmIds) if (!this.algorithms.has(a)) throw new Error(`Algorithm ${a} is not registered on this node`);
    const resource = { id, datasetId, algorithmIds: [...algorithmIds], domain, listing: structuredClone(listing), status, policy: normalizePolicy({ id: `POL-${id}`, ...policy }, { resourceId: id }), preview: null };
    resource.policy.updatedAt ??= this.now().toISOString();
    this.resources.set(id, resource);
    resource.preview = this.generatePreview(id);
    return resource;
  }

  #resource(id) {
    const r = this.resources.get(id);
    if (!r) throw new TrustComputeError('unknown_resource', `Unknown resource ${id}`, 404);
    return r;
  }

  datasetMeta(id) {
    return this.#datasets.get(id)?.meta ?? null;
  }

  // ----------------------------------------------------------- owner actions
  setStatus(resourceId, status) {
    this.#resource(resourceId).status = status;
  }

  updateListing(resourceId, listing) {
    const r = this.#resource(resourceId);
    r.listing = { ...r.listing, ...structuredClone(listing) };
    if (!r.listing.title?.trim()) throw new TrustComputeError('invalid_listing', 'A research title is required.');
    return r.listing;
  }

  updatePolicy(resourceId, patch, actorId) {
    const r = this.#resource(resourceId);
    const merged = structuredClone(r.policy);
    for (const [key, value] of Object.entries(patch ?? {})) {
      if (key === 'operations') {
        for (const [op, rule] of Object.entries(value)) {
          if (!OPERATIONS[op]) throw new TrustComputeError('invalid_policy', `Unknown operation ${op}`);
          merged.operations[op] = { ...merged.operations[op], ...rule };
        }
      } else if (key === 'privacy') merged.privacy = { ...merged.privacy, ...value };
      else if (['visibility', 'purposes', 'accessDurationDays', 'pricing', 'algorithmReuse'].includes(key)) merged[key] = structuredClone(value);
    }
    if (!(merged.privacy.minCohortSize >= 2)) throw new TrustComputeError('invalid_policy', 'Minimum group size must be at least 2.');
    if (!merged.purposes.length) throw new TrustComputeError('invalid_policy', 'At least one permitted purpose is required.');
    const next = normalizePolicy(merged, { resourceId });
    if (policyHash(next) === policyHash(r.policy)) return r.policy;
    next.version = r.policy.version + 1;
    next.updatedAt = this.now().toISOString();
    next.updatedBy = actorId;
    r.policy = next;
    return next;
  }

  /** Approved aggregates + independent synthetic rows (no row comes from a real record). */
  generatePreview(resourceId, { size = 5 } = {}) {
    const r = this.#resource(resourceId);
    const { meta, rows } = this.#datasets.get(r.datasetId);
    const k = r.policy.privacy.minCohortSize;
    const aggregates = [];
    const fitted = {};
    for (const attr of meta.schema) {
      if (attr.role === 'identifier') continue;
      const values = rows.map((row) => row[attr.name]).filter((v) => v !== null && v !== undefined);
      if (attr.type === 'number' || attr.type === 'integer') {
        fitted[attr.name] = { m: mean(values), s: sd(values), lo: quantile(values, 0.05), hi: quantile(values, 0.95) };
        aggregates.push({ attribute: attr.name, label: attr.label, kind: 'numeric', mean: round(mean(values), 1), typicalRange: [round(quantile(values, 0.1), 0), round(quantile(values, 0.9), 0)], unit: attr.unit ?? null });
      } else if (attr.type === 'boolean') {
        const rate = values.filter(Boolean).length / values.length;
        fitted[attr.name] = { rate };
        aggregates.push({ attribute: attr.name, label: attr.label, kind: 'rate', ratePct: round(rate * 100, 1) });
      } else if (attr.type === 'category') {
        const counts = new Map();
        for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
        fitted[attr.name] = { cats: [...counts].map(([value, n]) => ({ value, p: n / values.length })) };
        aggregates.push({ attribute: attr.name, label: attr.label, kind: 'category', categories: [...counts].map(([value, n]) => ({ value, sharePct: n < k ? null : round((n / values.length) * 100, 1) })) });
      }
    }
    const rng = mulberry32(seedFromString(`preview:${resourceId}`));
    const sample = Array.from({ length: size }, (_, i) => {
      const rec = { [meta.subjectKey]: `PREVIEW-${String(i + 1).padStart(2, '0')}`, synthetic: true };
      for (const attr of meta.schema) {
        const f = fitted[attr.name];
        if (!f) continue;
        if ('m' in f) {
          const v = clamp(normal(rng, f.m, f.s), f.lo, f.hi);
          rec[attr.name] = attr.type === 'integer' ? Math.round(v) : round(v, 1);
        } else if ('rate' in f) rec[attr.name] = rng() < f.rate;
        else {
          let u = rng();
          rec[attr.name] = f.cats.find((c) => (u -= c.p) <= 0)?.value ?? f.cats[0].value;
        }
      }
      return rec;
    });
    return { generatedAt: this.now().toISOString(), method: 'Each attribute is sampled independently from approved aggregates with a seeded generator. No row comes from a real record, and relationships between columns are not preserved.', sample, aggregates };
  }

  /** Everything the coordination layer may hold about a resource: metadata only. */
  metadata(resourceId) {
    const r = this.#resource(resourceId);
    const { meta } = this.#datasets.get(r.datasetId);
    return {
      id: r.id,
      nodeId: this.nodeId,
      ownerId: this.owner.id,
      owner: { id: this.owner.id, name: this.owner.name, title: this.owner.title, org: this.owner.org, credential: this.owner.credential },
      domain: r.domain,
      status: r.status,
      listing: r.listing,
      dataset: { id: meta.id, name: meta.name, description: meta.description, recordCount: meta.recordCount, subjectLabel: meta.subjectLabel, location: meta.location, identifierPatterns: meta.identifierPatterns, schema: meta.schema.map(({ name, label, type, unit, description, sensitive, role }) => ({ name, label, type, unit: unit ?? null, description: description ?? '', sensitive: !!sensitive, role: role ?? 'attribute' })) },
      algorithms: r.algorithmIds.map((a) => publicAlgorithm(this.algorithms.get(a))),
      preview: r.preview,
      policy: r.policy,
      signingKeyFingerprint: this.fingerprint,
    };
  }

  /** Full method specification, released by the coordinator only with algorithm_view access. */
  algorithmSpec(algorithmId) {
    const a = this.algorithms.get(algorithmId);
    if (!a) throw new TrustComputeError('unknown_algorithm', `Unknown algorithm ${algorithmId}`, 404);
    return { ...publicAlgorithm(a), spec: a.spec };
  }

  // ----------------------------------------------------------------- consent
  consentOverview(resourceId, { purpose, status, query, cohort, limit = 25, offset = 0 } = {}) {
    const r = this.#resource(resourceId);
    const { meta, rows, consent } = this.#datasets.get(r.datasetId);
    const ids = [...new Set(rows.map((row) => row[meta.subjectKey]))];
    const now = this.now();
    const byPurpose = r.policy.purposes.map((p) => ({ purpose: p, ...evaluateConsent(consent, ids, p, now).counts }));
    const cohorts = new Map();
    let records = ids.map((id) => {
      const c = consent.get(id);
      const entry = { subjectId: id, status: c?.status ?? 'missing', purposes: c?.purposes ?? [], cohort: c?.cohort ?? null, expiresAt: c?.expiresAt ?? null, revokedAt: c?.revokedAt ?? null, forPurpose: consentStatus(c, purpose ?? r.policy.purposes[0], now) };
      const key = entry.cohort ?? 'Unassigned';
      const agg = cohorts.get(key) ?? { cohort: key, total: 0, valid: 0 };
      agg.total++;
      if (entry.forPurpose === 'valid') agg.valid++;
      cohorts.set(key, agg);
      return entry;
    });
    if (status) records = records.filter((x) => x.forPurpose === status);
    if (cohort) records = records.filter((x) => x.cohort === cohort);
    if (query) records = records.filter((x) => x.subjectId.toLowerCase().includes(query.toLowerCase()));
    return { resourceId, datasetId: meta.id, subjectLabel: meta.subjectLabel, location: meta.location, total: ids.length, byPurpose, cohorts: [...cohorts.values()], matching: records.length, records: records.slice(offset, offset + limit) };
  }

  /** Owner action: change consent for named subjects or a whole cohort. Returns counts only. */
  updateConsent(resourceId, { subjectIds, cohort, status = 'revoked' }) {
    const r = this.#resource(resourceId);
    const { consent } = this.#datasets.get(r.datasetId);
    const targets = subjectIds?.length ? subjectIds : [...consent].filter(([, c]) => cohort && c.cohort === cohort).map(([id]) => id);
    let changed = 0;
    for (const id of targets) {
      const c = consent.get(id);
      if (!c || c.status === status) continue;
      consent.set(id, { ...c, status, revokedAt: status === 'revoked' ? this.now().toISOString() : null, updatedAt: this.now().toISOString() });
      changed++;
    }
    return { changed, scope: subjectIds?.length ? `${subjectIds.length} subject(s)` : `cohort "${cohort}"` };
  }

  exportConsent(datasetId) {
    return [...this.#datasets.get(datasetId).consent.values()];
  }

  // ------------------------------------------------------------------ execute
  /**
   * @param {object} job { jobId, clientId, client, resourceId, algorithmId, purpose, parameters, cohortFilter, policyVersion, authorization: { decision, basis, ref }, approvalReferences }
   * @param {{ authorizeRelease?: () => Promise<boolean|{allowed:boolean, reason?:string}> }} [hooks]
   */
  async execute(job, { authorizeRelease } = {}) {
    const events = [];
    const t0 = this.now();
    const emit = (type, title, detail, status = 'info', data = null) => {
      const e = { type, actor: this.nodeId, status, title, detail, subject: { jobId: job.jobId, resourceId: job.resourceId, requestId: job.requestId ?? null }, data };
      events.push({ ...e, ts: this.now().toISOString() });
      this.audit?.append(e);
    };
    const result = { jobId: job.jobId, status: 'running', stage: 'received', execution: { location: this.nodeLabel, nodeId: this.nodeId, recordsProcessed: 0, recordsTransferred: 0, durationMs: null }, events };
    const finish = (status, stage, reason) => {
      Object.assign(result, { status, stage, blockedReason: reason ?? null });
      emit(status === 'completed' ? 'results.released' : status === 'failed' ? 'computation.failed' : 'results.blocked', status === 'completed' ? 'Privacy-validated results released' : status === 'failed' ? 'Computation failed' : 'Results blocked', status === 'completed' ? `Aggregate findings released. Records transferred: 0. Output hash ${result.outputHash.slice(7, 19)}.` : `${reason} Nothing was released.`, status === 'completed' ? 'success' : 'blocked', { stage });
      result.receipt = this.#receipt(job, result);
      emit('receipt.issued', 'Trust receipt signed by the owner node', `Ed25519 signature with key ${this.fingerprint.slice(7)}.`, 'success');
      return result;
    };

    emit('node.job_received', 'Job received by the owner node', `${this.nodeLabel} received ${job.jobId} with a scoped job token.`);
    await sleep(this.stepDelayMs);

    // 1. Re-validate on the owner's side. The owner node never takes the coordinator's word alone.
    const r = this.resources.get(job.resourceId);
    const algorithm = this.algorithms.get(job.algorithmId);
    const checks = [];
    const check = (ok, label, detail) => {
      checks.push({ label, passed: !!ok, detail });
      return ok;
    };
    const ok =
      check(r, 'Resource exists on this node', r ? job.resourceId : 'unknown resource') &&
      check(r.status === 'published', 'Resource is published', r.status) &&
      check(algorithm && r.algorithmIds.includes(job.algorithmId), 'Algorithm is on the owner allowlist', job.algorithmId) &&
      check(r.policy.operations.compute.mode !== 'deny', 'Local computation is permitted', r.policy.operations.compute.mode) &&
      check(r.policy.purposes.includes(job.purpose), 'Purpose is permitted', job.purpose) &&
      check(job.policyVersion === r.policy.version, 'Policy version matches', `coordinator v${job.policyVersion}, owner v${r.policy.version}`) &&
      check(job.authorization?.decision === 'authorized', 'Coordinator authorization present', job.authorization?.ref ?? 'none');
    result.ownerChecks = checks;
    if (!ok) {
      const failed = checks.find((c) => !c.passed);
      emit('node.authorization_revalidated', 'Owner node refused the job', `${failed.label}: ${failed.detail}.`, 'blocked');
      result.outputHash = null;
      return finish('blocked', 'authorization', `The owner node refused the job (${failed.label.toLowerCase()}).`);
    }
    emit('node.authorization_revalidated', 'Authorization re-validated by the owner node', `Allowlist, purpose and policy v${r.policy.version} confirmed locally. Basis: ${job.authorization.basis} ${job.authorization.ref}.`, 'success');

    const { meta, rows, consent } = this.#datasets.get(r.datasetId);
    const compat = checkCompatibility(algorithm, meta.schema);
    const params = validateParameters(algorithm, job.parameters ?? {});
    if (!compat.compatible || !params.valid) {
      const why = [...compat.problems, ...params.errors].join(' ');
      emit('inputs.rejected', 'Algorithm inputs rejected', why, 'blocked');
      result.outputHash = null;
      return finish('blocked', 'inputs', `Incorrect algorithm inputs: ${why}`);
    }
    await sleep(this.stepDelayMs);

    // 2. Consent, purpose-specific.
    const now = this.now();
    const consentEval = evaluateConsent(consent, rows.map((row) => row[meta.subjectKey]), job.purpose, now);
    let selected = rows.filter((row) => consentEval.eligible.has(row[meta.subjectKey]));
    const c = consentEval.counts;
    result.consent = { ...c, snapshotHash: consentEval.snapshotHash };
    emit('consent.validated', 'Consent validated', `${c.eligible} of ${c.total} ${meta.subjectLabel}s have valid consent for "${job.purpose}". Excluded: ${c.missing} missing, ${c.rejected} declined, ${c.revoked} withdrawn, ${c.expired} expired, ${c.outOfScope} for other purposes.`, 'success', { ...c });

    // 3. Optional cohort filter on approved, non-identifier attributes only.
    if (job.cohortFilter) {
      const allowed = meta.schema.filter((a) => a.role !== 'identifier').map((a) => a.name);
      const conds = job.cohortFilter.conditions ?? [];
      if (!conds.every((x) => allowed.includes(x.attribute) && ['>=', '<=', '='].includes(x.op))) {
        emit('inputs.rejected', 'Cohort filter rejected', 'Filters may only use approved, non-identifying attributes.', 'blocked');
        result.outputHash = null;
        return finish('blocked', 'inputs', 'The cohort filter used an attribute or operator that is not allowed.');
      }
      selected = selected.filter((row) => conds.every(({ attribute, op, value }) => (op === '>=' ? row[attribute] >= value : op === '<=' ? row[attribute] <= value : row[attribute] === value)));
      emit('cohort.filtered', 'Cohort filter applied inside the owner environment', `Filter: ${job.cohortFilter.label}.`);
    }

    // 4. Data minimization: only declared inputs, never identifiers.
    const identifierNames = meta.schema.filter((a) => a.role === 'identifier').map((a) => a.name);
    const used = algorithm.inputs.filter((a) => !identifierNames.includes(a));
    const minimized = selected.map((row) => Object.freeze(Object.fromEntries(used.map((a) => [a, row[a]]))));
    const withheld = meta.schema.map((a) => a.name).filter((n) => !used.includes(n));
    result.cohort = { included: minimized.length, attributesUsed: used, attributesWithheld: withheld, filter: job.cohortFilter?.label ?? null };
    emit('data.minimized', 'Only the required attributes were selected', `${used.length} attribute(s) passed to the algorithm; ${withheld.length} withheld, including all identifiers.`, 'info', { used, withheld, records: minimized.length });
    await sleep(this.stepDelayMs);

    // 5. Execute the allowlisted algorithm locally.
    emit('computation.started', 'Executing inside the owner environment', `${algorithm.name} v${algorithm.version} running on ${this.nodeLabel}.`);
    const started = performance.now();
    let raw;
    try {
      raw = algorithm.run(minimized, { parameters: params.value, seed: 7 });
    } catch (err) {
      result.execution.durationMs = round(performance.now() - started, 1);
      result.outputHash = null;
      return finish('failed', 'execution', `The algorithm stopped with an error (${err.message}).`);
    }
    result.execution.durationMs = round(performance.now() - started, 1);
    result.execution.recordsProcessed = minimized.length;
    emit('computation.completed', 'Computation finished', `Processed ${minimized.length} records in ${result.execution.durationMs} ms.`, 'success');
    await sleep(this.stepDelayMs);

    // 6. Output privacy validation (fail closed if the validator itself fails).
    const releaseKey = `${job.clientId}|${job.resourceId}|${job.algorithmId}|${job.purpose}`;
    const previous = job.cohortFilter ? null : this.releases.get(releaseKey);
    let validation;
    try {
      validation = validateOutput(
        raw,
        { ...DEFAULT_PRIVACY_RULES, ...r.policy.privacy, identifierKeys: identifierNames, identifierPatterns: meta.identifierPatterns, attributeNames: meta.schema.map((a) => a.name) },
        { cohortSize: minimized.length, outputSchema: algorithm.outputSchema, previous }
      );
    } catch (err) {
      result.outputHash = null;
      emit('privacy.validated', 'Privacy validation could not complete', err.message, 'blocked');
      return finish('blocked', 'privacy', 'A required privacy check could not complete, so nothing was released.');
    }
    result.privacyChecks = validation.checks;
    result.suppressedCells = validation.suppressedCells;
    const warn = validation.checks.some((x) => x.result === 'warning');
    emit('privacy.validated', validation.released ? 'Output privacy validated' : 'Output privacy validation failed', validation.released ? `${validation.checks.length} checks ran. ${validation.suppressedCells} small group(s) hidden.${warn ? ' A warning was recorded.' : ''}` : validation.blockedReason, validation.released ? (warn ? 'warning' : 'success') : 'blocked', { checks: validation.checks.map((x) => ({ id: x.id, result: x.result })) });
    if (previous) result.comparison = { previousJobId: previous.jobId, previousIncluded: previous.cohortSize, delta: minimized.length - previous.cohortSize };
    if (!validation.released) {
      result.outputHash = null;
      return finish('blocked', 'privacy', validation.blockedReason);
    }

    // 7. Final authorization check immediately before release.
    if (authorizeRelease) {
      let verdict;
      try {
        verdict = await authorizeRelease();
      } catch (err) {
        verdict = { allowed: false, reason: `the authorization service could not be reached (${err.message})` };
      }
      const allowed = typeof verdict === 'boolean' ? verdict : !!verdict?.allowed;
      if (!allowed) {
        result.outputHash = null;
        emit('release.revalidated', 'Release refused', `Authorization was no longer valid: ${verdict?.reason ?? 'not authorized'}.`, 'blocked');
        return finish('blocked', 'release', `Authorization was withdrawn before release (${verdict?.reason ?? 'not authorized'}).`);
      }
      emit('release.revalidated', 'Authorization re-checked before release', 'The approval was still valid at release time.', 'success');
    }

    result.result = validation.output;
    result.highlights = algorithm.describe ? algorithm.describe(validation.output) : [];
    result.outputHash = hashOutput(result.result);
    result.completedAt = this.now().toISOString();
    if (!job.cohortFilter) this.releases.set(releaseKey, { jobId: job.jobId, cohortSize: minimized.length });
    result.startedAt = t0.toISOString();
    return finish('completed', 'released');
  }

  #receipt(job, out) {
    const r = this.resources.get(job.resourceId);
    const algorithm = this.algorithms.get(job.algorithmId);
    return signReceipt(
      {
        computationId: job.jobId,
        issuedAt: this.now().toISOString(),
        outcome: out.status === 'completed' ? 'released' : out.status,
        resource: { id: job.resourceId, title: r?.listing.title ?? null },
        resourceOwner: { id: this.owner.id, name: this.owner.name, organization: this.owner.org },
        client: { id: job.clientId, name: job.client?.name ?? null, organization: job.client?.org ?? null },
        purpose: job.purpose,
        algorithm: algorithm ? { id: algorithm.id, name: algorithm.name, version: algorithm.version, codeHash: algorithm.codeHash } : { id: job.algorithmId },
        parameters: job.parameters ?? {},
        policy: { id: r?.policy.id ?? null, version: r?.policy.version ?? null, hash: r ? policyHash(r.policy) : null },
        authorization: { decision: job.authorization?.decision ?? null, basis: job.authorization?.basis ?? null, reference: job.authorization?.ref ?? null, approvalReferences: job.approvalReferences ?? [] },
        consent: out.consent ? { validated: true, eligible: out.consent.eligible, excluded: { missing: out.consent.missing, declined: out.consent.rejected, withdrawn: out.consent.revoked, expired: out.consent.expired, otherPurpose: out.consent.outOfScope }, snapshotHash: out.consent.snapshotHash } : { validated: false },
        execution: { ...out.execution },
        privacyChecks: (out.privacyChecks ?? []).map((x) => ({ id: x.id, name: x.name, result: x.result })),
        output: out.status === 'completed' ? { released: true, hash: out.outputHash, hashAlgorithm: 'SHA-256 over canonical JSON', suppressedCells: out.suppressedCells } : { released: false, reason: out.blockedReason },
      },
      { privateKeyPem: this.#privateKeyPem, publicKeyPem: this.publicKeyPem, signer: this.nodeId }
    );
  }
}

/** Executor adapter for single-process use: the coordinator logic and the node share a process. */
export class LocalExecutor {
  constructor(node) {
    this.node = node;
  }
  async execute(job, hooks) {
    return this.node.execute(job, hooks);
  }
}

export { hashOf };
