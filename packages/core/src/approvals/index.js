// approvals: access requests, per-item owner decisions, grants with expiry, revocation.
// Pure state management. Policy decisions come from the permissions module.
import { OPERATIONS } from '../permissions/index.js';

const DAY = 24 * 60 * 60 * 1000;

export class ApprovalBook {
  constructor({ now = () => new Date(), state } = {}) {
    this.now = now;
    this.requests = new Map();
    this.grants = new Map();
    this.rejections = [];
    this.counters = { REQ: 1000, GRT: 0 };
    if (state) this.load(state);
  }

  nextId(prefix) {
    this.counters[prefix] = (this.counters[prefix] ?? 0) + 1;
    return `${prefix}-${String(this.counters[prefix]).padStart(4, '0')}`;
  }

  createRequest({ client, resource, purpose, objective, durationDays, planId = null, intentAttributes = [], autoRun = false }) {
    const id = this.nextId('REQ');
    const request = {
      id,
      clientId: client.id,
      clientName: client.name,
      clientOrg: client.org,
      clientCredential: client.credential,
      resourceId: resource.id,
      resourceTitle: resource.listing?.title ?? resource.id,
      ownerId: resource.ownerId,
      purpose,
      objective,
      durationDays: Math.min(durationDays ?? resource.policy.accessDurationDays, resource.policy.accessDurationDays),
      planId,
      intentAttributes,
      autoRun,
      createdAt: this.now().toISOString(),
      items: [],
      negotiation: null,
    };
    this.requests.set(id, request);
    return request;
  }

  /** Adds (or replaces) one requested operation with the policy engine's initial decision. */
  setItem(request, { operation, target, targetName, origin = 'client', decision, recommendation = null }) {
    const status = { authorized: 'approved', approval_required: 'pending', prohibited: 'prohibited' }[decision.decision];
    const item = {
      id: `${request.id}#${operation}`,
      operation,
      label: OPERATIONS[operation].label,
      target: target ?? null,
      targetName: targetName ?? target ?? null,
      origin,
      status,
      decidedBy: status === 'pending' ? null : decision.basis === 'standing_permission' ? 'standing_permission' : 'policy',
      reason: decision.reason,
      ref: decision.ref,
      decidedAt: status === 'pending' ? null : this.now().toISOString(),
      recommendation,
      grantId: null,
      automatic: decision.basis === 'standing_permission',
    };
    request.items = request.items.filter((i) => i.operation !== operation).concat(item);
    return item;
  }

  /** Applies owner decisions to pending items. Returns new grants and rejections. */
  decide(requestId, ownerId, decisions) {
    const request = this.requests.get(requestId);
    if (!request) throw Object.assign(new Error(`Unknown request ${requestId}`), { status: 404, code: 'unknown_request' });
    if (request.ownerId !== ownerId) throw Object.assign(new Error('Only the resource owner can decide on this request.'), { status: 403, code: 'forbidden' });
    const grants = [];
    const rejected = [];
    for (const d of decisions ?? []) {
      const item = request.items.find((i) => i.operation === d.operation);
      if (!item || item.status !== 'pending') continue;
      item.decidedBy = ownerId;
      item.decidedAt = this.now().toISOString();
      if (d.decision === 'approve') {
        const grant = {
          id: this.nextId('GRT'),
          clientId: request.clientId,
          resourceId: request.resourceId,
          operation: item.operation,
          target: item.target,
          purpose: request.purpose,
          approvedBy: ownerId,
          requestId: request.id,
          itemId: item.id,
          issuedAt: this.now().toISOString(),
          expiresAt: new Date(this.now().getTime() + (d.durationDays ?? request.durationDays) * DAY).toISOString(),
          status: 'active',
        };
        this.grants.set(grant.id, grant);
        item.status = 'approved';
        item.grantId = grant.id;
        item.ref = grant.id;
        item.reason = d.reason || 'Approved by the owner.';
        grants.push(grant);
      } else if (d.decision === 'reject') {
        item.status = 'rejected';
        item.reason = d.reason || 'Rejected by the owner.';
        const rejection = { itemId: item.id, clientId: request.clientId, resourceId: request.resourceId, operation: item.operation, target: item.target, purpose: request.purpose, at: item.decidedAt };
        this.rejections.push(rejection);
        rejected.push(item);
      }
    }
    return { request, grants, rejected };
  }

  revoke(grantId, ownerId) {
    const grant = this.grants.get(grantId);
    if (!grant) throw Object.assign(new Error(`Unknown approval ${grantId}`), { status: 404, code: 'unknown_grant' });
    const request = this.requests.get(grant.requestId);
    if (request && request.ownerId !== ownerId) throw Object.assign(new Error('Only the resource owner can revoke this approval.'), { status: 403, code: 'forbidden' });
    grant.status = 'revoked';
    grant.revokedAt = this.now().toISOString();
    const item = request?.items.find((i) => i.grantId === grantId);
    if (item) item.status = 'revoked';
    return grant;
  }

  grantsFor(clientId) {
    return [...this.grants.values()].filter((g) => g.clientId === clientId);
  }

  rejectionsFor(clientId) {
    return this.rejections.filter((r) => r.clientId === clientId);
  }

  view(id) {
    const r = this.requests.get(id);
    if (!r) return null;
    const statuses = r.items.map((i) => i.status);
    const ok = (s) => s === 'approved';
    let status;
    if (statuses.length && statuses.every(ok)) status = 'approved';
    else if (statuses.includes('pending')) status = statuses.some(ok) ? 'partially_approved' : 'pending_owner';
    else if (statuses.some(ok)) status = 'partially_approved';
    else status = 'rejected';
    const compute = r.items.find((i) => i.operation === 'compute');
    return { ...structuredClone(r), status, computeAuthorized: !!compute && ok(compute.status) };
  }

  list({ ownerId, clientId } = {}) {
    return [...this.requests.values()]
      .filter((r) => (!ownerId || r.ownerId === ownerId) && (!clientId || r.clientId === clientId))
      .map((r) => this.view(r.id))
      .reverse();
  }

  toJSON() {
    return { requests: [...this.requests.values()], grants: [...this.grants.values()], rejections: this.rejections, counters: this.counters };
  }

  load(state) {
    this.requests = new Map((state.requests ?? []).map((r) => [r.id, r]));
    this.grants = new Map((state.grants ?? []).map((g) => [g.id, g]));
    this.rejections = state.rejections ?? [];
    this.counters = { ...this.counters, ...(state.counters ?? {}) };
  }
}
