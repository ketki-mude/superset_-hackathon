// audit: append-only, hash-chained, privacy-safe event log.
//
// Every event stores the hash of the previous one, so editing or deleting any past
// event breaks verification. Before an event is written it is scanned for
// identifier-shaped values; if one is found the event is redacted (fail closed).
import { hashOf } from '../canonical.js';

export const GENESIS = 'sha256:genesis';

export function findIdentifierLeaks(value, patterns) {
  if (!patterns?.length) return [];
  const text = JSON.stringify(value ?? null);
  return patterns.filter((p) => new RegExp(p).test(text));
}

export class AuditLog {
  /**
   * @param {{identifierPatterns?: string[], initial?: object[], onAppend?: (event: object) => void, now?: () => Date}} [options]
   */
  constructor({ identifierPatterns = [], initial = [], onAppend = null, now = () => new Date() } = {}) {
    this.identifierPatterns = [...identifierPatterns];
    this.events = [...initial];
    this.seq = this.events.at(-1)?.seq ?? 0;
    this.listeners = new Set();
    this.onAppend = onAppend;
    this.now = now;
  }

  addIdentifierPatterns(patterns = []) {
    for (const p of patterns) if (!this.identifierPatterns.includes(p)) this.identifierPatterns.push(p);
  }

  /** @returns {object} the frozen, hashed event */
  append({ type, actor, status = 'info', title, detail = '', subject = {}, data = null, policy = null, decision = null }) {
    if (!type || !actor || !title) throw new Error('audit events need type, actor and title');
    let body = { type, actor, status, title, detail, subject, data, policy, decision };
    const leaks = findIdentifierLeaks(body, this.identifierPatterns);
    if (leaks.length) {
      body = {
        type,
        actor,
        status: 'warning',
        title: `${title} (redacted)`,
        detail: 'This event contained identifier-shaped content and was redacted before it was recorded.',
        subject,
        data: { redacted: true },
        policy,
        decision,
      };
    }
    this.seq += 1;
    const full = {
      id: `EVT-${String(this.seq).padStart(5, '0')}`,
      seq: this.seq,
      ts: this.now().toISOString(),
      ...body,
      prevHash: this.events.length ? this.events[this.events.length - 1].hash : GENESIS,
    };
    const event = Object.freeze({ ...full, hash: hashOf(full) });
    this.events.push(event);
    this.onAppend?.(event);
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        /* a failing listener never breaks the log */
      }
    }
    return event;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Recomputes every hash and link; reports the first broken event. */
  verify(events = this.events) {
    return verifyChain(events);
  }

  query({ jobId, requestId, planId, resourceId, types, since, limit } = {}) {
    let list = this.events;
    if (since) list = list.filter((e) => e.seq > since);
    if (jobId) list = list.filter((e) => e.subject?.jobId === jobId);
    if (requestId) list = list.filter((e) => e.subject?.requestId === requestId);
    if (planId) list = list.filter((e) => e.subject?.planId === planId);
    if (resourceId) list = list.filter((e) => e.subject?.resourceId === resourceId);
    if (types) list = list.filter((e) => types.includes(e.type));
    if (limit) list = list.slice(-limit);
    return list;
  }
}

export function verifyChain(events) {
  let prev = GENESIS;
  for (const event of events) {
    const { hash, ...body } = event;
    if (body.prevHash !== prev) return { valid: false, count: events.length, brokenAt: event.id, reason: 'link mismatch' };
    if (hashOf(body) !== hash) return { valid: false, count: events.length, brokenAt: event.id, reason: 'content hash mismatch' };
    prev = hash;
  }
  return { valid: true, count: events.length, headHash: prev };
}
