// Deterministic JSON + hashing helpers. Every hash in TrustCompute (audit chain,
// policy versions, consent snapshots, output hashes, receipts) is computed over
// canonical JSON so the same value always produces the same hash.
import { createHash } from 'node:crypto';

export function canonicalize(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return 'null';
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  if (value instanceof Set) return canonicalize([...value].sort());
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined && typeof value[k] !== 'function')
    .sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalize(value[k])).join(',') + '}';
}

export const sha256Hex = (text) => createHash('sha256').update(text).digest('hex');
export const hashOf = (value) => 'sha256:' + sha256Hex(canonicalize(value));
export const shortHash = (hash) => (hash ? hash.replace('sha256:', '').slice(0, 12) : '');
