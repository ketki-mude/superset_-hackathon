// consent: purpose-specific consent filtering. Consent records stay with the data;
// only counts and a snapshot hash ever leave the owner environment.
import { hashOf } from '../canonical.js';

export const CONSENT_STATUSES = ['granted', 'rejected', 'missing', 'revoked'];

/**
 * Status of one record for one purpose at one moment.
 * @returns {'valid'|'missing'|'rejected'|'revoked'|'expired'|'out_of_scope'}
 */
export function consentStatus(record, purpose, now = new Date()) {
  if (!record || record.status === 'missing') return 'missing';
  if (record.status === 'rejected') return 'rejected';
  if (record.status === 'revoked' || record.revokedAt) return 'revoked';
  if (record.expiresAt && new Date(record.expiresAt).getTime() <= now.getTime()) return 'expired';
  if (purpose && !(record.purposes ?? []).includes(purpose)) return 'out_of_scope';
  return 'valid';
}

/**
 * @param {Map<string, object>} records consent records keyed by subject id
 * @param {string[]} subjectIds subjects present in the dataset
 * @param {string} purpose
 */
export function evaluateConsent(records, subjectIds, purpose, now = new Date()) {
  const eligible = new Set();
  const counts = { total: 0, eligible: 0, missing: 0, rejected: 0, revoked: 0, expired: 0, outOfScope: 0 };
  const seen = new Set();
  for (const id of subjectIds) {
    counts.total++;
    const status = consentStatus(records.get(id), purpose, now);
    if (status === 'valid') {
      eligible.add(id);
      counts.eligible++;
    } else if (status === 'out_of_scope') counts.outOfScope++;
    else counts[status]++;
    seen.add(id);
  }
  const snapshot = [...seen].sort().map((id) => [id, consentStatus(records.get(id), purpose, now)]);
  return { eligible, counts, purpose, evaluatedAt: now.toISOString(), snapshotHash: hashOf(snapshot) };
}
