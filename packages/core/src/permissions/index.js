// permissions: deterministic, purpose-based authorization. No language model is ever
// consulted. Same request + same policy + same approvals = same decision, and any
// error while evaluating fails closed (prohibited).
import { hashOf } from '../canonical.js';

export const OPERATIONS = {
  research_discovery: { label: 'Research discovery', plain: 'Find and read the research description.' },
  algorithm_view: { label: 'Algorithm viewing', plain: 'See the full algorithm specification.' },
  algorithm_reuse: { label: 'Algorithm reuse', plain: 'Reuse the algorithm in your own environment, with attribution.' },
  compute: { label: 'Local computation', plain: 'Run an approved algorithm where the data lives and receive validated aggregate results.' },
  dataset_access: { label: 'Approved data access', plain: 'Query individual records inside the owner’s environment.' },
  dataset_download: { label: 'Dataset download', plain: 'Copy the raw dataset out of the owner’s environment.' },
};

export const MODES = {
  allow: 'Allowed',
  auto: 'Approved automatically (standing permission)',
  approval: 'Approval required',
  deny: 'Prohibited',
};

export const DECISION = Object.freeze({ AUTHORIZED: 'authorized', APPROVAL_REQUIRED: 'approval_required', PROHIBITED: 'prohibited' });

/** Operations that target an algorithm rather than the dataset. */
export const ALGORITHM_OPERATIONS = ['algorithm_view', 'algorithm_reuse', 'compute'];

export function policyHash(policy) {
  if (!policy) return null;
  const { version, updatedAt, updatedBy, ...rest } = policy;
  return hashOf(rest);
}

/** Fills defaults and guarantees that standing permissions always carry conditions. */
export function normalizePolicy(policy, { resourceId = 'resource' } = {}) {
  const p = structuredClone(policy ?? {});
  p.version ??= 1;
  p.visibility ??= 'credentialed';
  p.purposes ??= [];
  p.accessDurationDays ??= 30;
  p.operations ??= {};
  for (const op of Object.keys(OPERATIONS)) {
    const rule = (p.operations[op] ??= { mode: op === 'research_discovery' ? 'allow' : 'deny' });
    if (!MODES[rule.mode]) throw new Error(`Unknown mode "${rule.mode}" for ${op}`);
    if (rule.mode === 'auto') {
      rule.standingPermissionId ??= `SP-${resourceId.replace(/^res-/, '').slice(0, 6).toUpperCase()}-${op.toUpperCase().slice(0, 4)}`;
      rule.conditions = { credential: 'verified', ...(rule.conditions ?? {}) };
      rule.description ??= `${OPERATIONS[op].label} is approved automatically for verified researchers with a permitted purpose.`;
    }
  }
  p.privacy = { minCohortSize: 10, differencingGuard: 'warn', ...(p.privacy ?? {}) };
  return p;
}

/**
 * @param {object} input
 * @param {object} input.resource  { id, ownerId, status, policy, algorithmIds }
 * @param {object} input.client    { id, credential: { status } }
 * @param {string} input.operation
 * @param {string} [input.target]  algorithm id for algorithm operations
 * @param {string} input.purpose
 * @param {object[]} [input.grants] active/revoked grants for this client
 * @param {object[]} [input.rejections] explicit owner rejections for this client
 * @param {boolean} [input.honourRejections=true] when false (e.g. filing a new request) an earlier rejection does not block
 * @param {Date} [input.now]
 */
export function evaluate(input) {
  try {
    return evaluateUnsafe(input);
  } catch (err) {
    return {
      decision: DECISION.PROHIBITED,
      allowed: false,
      operation: input?.operation ?? null,
      target: input?.target ?? null,
      purpose: input?.purpose ?? null,
      reason: `Authorization could not be completed (${err.message}), so the request was refused.`,
      basis: 'fail_closed',
      ref: null,
      checks: [{ id: 'evaluation', label: 'Evaluation completed', passed: false, detail: err.message }],
      policyVersion: input?.resource?.policy?.version ?? null,
      policyHash: null,
    };
  }
}

function evaluateUnsafe({ resource, client, operation, target = null, purpose, grants = [], rejections = [], honourRejections = true, now = new Date() }) {
  const checks = [];
  const pass = (id, label, detail) => checks.push({ id, label, passed: true, detail });
  const fail = (id, label, detail) => checks.push({ id, label, passed: false, detail });
  const policy = resource?.policy;
  const out = (decision, reason, extra = {}) => ({
    decision,
    allowed: decision === DECISION.AUTHORIZED,
    operation,
    target,
    purpose: purpose ?? null,
    reason,
    basis: extra.basis ?? null,
    ref: extra.ref ?? null,
    expired: !!extra.expired,
    checks,
    policyVersion: policy?.version ?? null,
    policyHash: policyHash(policy),
  });

  if (!resource || !policy) {
    fail('resource', 'Resource and policy found', 'Unknown resource or missing policy.');
    return out(DECISION.PROHIBITED, 'The resource or its policy could not be found.');
  }
  if (!OPERATIONS[operation]) {
    fail('operation', 'Known operation', `"${operation}" is not a recognised operation.`);
    return out(DECISION.PROHIBITED, `"${operation}" is not a recognised operation.`);
  }
  if (resource.status !== 'published') {
    fail('published', 'Resource is published', 'The owner has not published this resource.');
    return out(DECISION.PROHIBITED, 'This resource is not published.');
  }
  pass('published', 'Resource is published', `Published by ${resource.ownerName ?? resource.ownerId}.`);

  if (!client?.id) {
    fail('identity', 'Client identity validated', 'No authenticated client.');
    return out(DECISION.PROHIBITED, 'The client could not be identified.');
  }
  const verified = client.credential?.status === 'verified';
  if (policy.visibility === 'private') {
    fail('visibility', 'Client may see this research', 'The research is private.');
    return out(DECISION.PROHIBITED, 'This research is private.');
  }
  if (policy.visibility === 'credentialed' && !verified) {
    fail('visibility', 'Client may see this research', 'Only verified researchers may use this research.');
    return out(DECISION.PROHIBITED, 'Only clients with a verified credential can use this research.');
  }
  pass('identity', 'Client identity validated', verified ? `Credential ${client.credential.id} verified.` : 'Research is public.');

  if (!purpose || !policy.purposes.includes(purpose)) {
    fail('purpose', 'Purpose is permitted', `"${purpose ?? 'none'}" is not on the owner's permitted list.`);
    return out(DECISION.PROHIBITED, `The purpose "${purpose ?? 'none'}" is not permitted by the owner.`);
  }
  pass('purpose', 'Purpose is permitted', `"${purpose}" is a permitted purpose.`);

  if (ALGORITHM_OPERATIONS.includes(operation)) {
    const allowlist = resource.algorithmIds ?? (resource.algorithms ?? []).map((a) => a.id);
    if (!target || !allowlist.includes(target)) {
      fail('algorithm', 'Algorithm is approved for this resource', `"${target ?? 'none'}" is not on this resource's allowlist.`);
      return out(DECISION.PROHIBITED, 'This algorithm is not approved for the resource, so it cannot be used here.');
    }
    pass('algorithm', 'Algorithm is approved for this resource', `"${target}" is on the allowlist.`);
  }

  const rule = policy.operations?.[operation] ?? { mode: 'deny' };
  if (rule.mode === 'deny') {
    fail('operation_policy', 'Operation is permitted', rule.reason || 'The owner prohibits this operation.');
    return out(DECISION.PROHIBITED, rule.reason || 'The owner prohibits this operation.', { basis: 'policy', ref: `${policy.id ?? resource.id}#${operation}` });
  }
  if (rule.mode === 'allow') {
    pass('operation_policy', 'Operation is permitted', MODES.allow);
    return out(DECISION.AUTHORIZED, 'Allowed by the owner’s policy.', { basis: 'policy', ref: `${policy.id ?? resource.id}#${operation}` });
  }

  const matches = (g) => g.clientId === client.id && g.resourceId === resource.id && g.operation === operation && g.purpose === purpose && (g.target == null || g.target === target);
  const grant = grants.filter((g) => g.status === 'active' && matches(g)).sort((a, b) => (a.issuedAt < b.issuedAt ? 1 : -1))[0];
  if (grant) {
    if (new Date(grant.expiresAt).getTime() <= now.getTime()) {
      fail('approval', 'Approval is current', `Approval ${grant.id} expired on ${grant.expiresAt.slice(0, 10)}.`);
      return out(DECISION.APPROVAL_REQUIRED, `The approval ${grant.id} has expired. A new approval is needed.`, { expired: true });
    }
    pass('approval', 'Approval is current', `Approved by the owner (${grant.id}) until ${grant.expiresAt.slice(0, 10)}.`);
    return out(DECISION.AUTHORIZED, `Approved by the owner (${grant.id}).`, { basis: 'grant', ref: grant.id });
  }

  const revoked = grants.find((g) => g.status === 'revoked' && matches(g));
  const rejection = rejections.filter((r) => r.clientId === client.id && r.resourceId === resource.id && r.operation === operation && r.purpose === purpose && (r.target == null || r.target === target)).at(-1);
  if (honourRejections && rejection) {
    fail('approval', 'Not rejected by the owner', `Rejected by the owner (${rejection.itemId}).`);
    return out(DECISION.PROHIBITED, `The owner rejected this request (${rejection.itemId}).`, { basis: 'rejection', ref: rejection.itemId });
  }

  if (rule.mode === 'auto') {
    const cond = rule.conditions ?? {};
    const unmet = [];
    if (cond.credential === 'verified' && !verified) unmet.push('verified credential');
    if (cond.purposes && !cond.purposes.includes(purpose)) unmet.push('purpose covered by the standing permission');
    if (!unmet.length && !revoked) {
      pass('standing_permission', 'Standing permission applies', `${rule.standingPermissionId}: ${rule.description}`);
      return out(DECISION.AUTHORIZED, `Covered by the owner’s standing permission ${rule.standingPermissionId}.`, { basis: 'standing_permission', ref: rule.standingPermissionId });
    }
    fail('standing_permission', 'Standing permission applies', revoked ? `Revoked approval ${revoked.id} overrides the standing permission.` : `Conditions not met: ${unmet.join(', ')}.`);
  }

  if (revoked) {
    fail('approval', 'Approval is current', `Approval ${revoked.id} was revoked.`);
    return out(DECISION.APPROVAL_REQUIRED, `The owner revoked approval ${revoked.id}.`);
  }
  fail('approval', 'Owner approval', 'No approval from the owner yet.');
  return out(DECISION.APPROVAL_REQUIRED, 'The owner must approve this operation.');
}

/** Deterministic recommendation shown to the owner next to each pending item. */
export function recommend({ operation, purpose, resource, client, sensitiveAttributes = [], recordCount = 0, alternativeAvailable = false }) {
  const reasons = [];
  const verified = client?.credential?.status === 'verified';
  const purposeOk = resource.policy.purposes.includes(purpose);
  reasons.push(verified ? `Credential ${client.credential.id} is verified.` : 'The client credential is not verified.');
  reasons.push(purposeOk ? `Purpose "${purpose}" is on your permitted list.` : `Purpose "${purpose}" is not on your permitted list.`);
  if (!verified || !purposeOk) return { suggestion: 'reject', reasons, summary: 'Reject: the request does not meet your basic conditions.' };
  if (operation === 'algorithm_view' || operation === 'algorithm_reuse') {
    reasons.push('Shares the method only, never records. Attribution is required.');
    return { suggestion: 'approve', reasons, summary: 'Approve: low risk, and it lets others build on your research.' };
  }
  if (operation === 'compute') {
    reasons.push('Runs inside your environment. Only aggregate results that pass your privacy checks are released.');
    return { suggestion: 'approve', reasons, summary: 'Approve: records stay with you and results are privacy-checked.' };
  }
  if (operation === 'dataset_access' || operation === 'dataset_download') {
    reasons.push(`Exposes ${sensitiveAttributes.length} sensitive attribute(s) for ${recordCount.toLocaleString()} people.`);
    if (alternativeAvailable) reasons.push('Local computation can meet the same objective without exposing records.');
    return { suggestion: 'reject', reasons, summary: alternativeAvailable ? 'Reject and offer local computation instead.' : 'Reject: record-level access exposes sensitive data.' };
  }
  return { suggestion: 'review', reasons, summary: 'Review manually.' };
}
