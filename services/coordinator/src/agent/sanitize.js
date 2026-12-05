// Everything an LLM sees passes through here. Tool results already contain only
// metadata and validated aggregates; this is a second, independent guard.
import { scanForLeaks } from '@trustcompute/core';

const DROP_KEYS = new Set(['rows', 'records', 'consent', 'subjectId', 'publicKeyPem', 'privateKeyPem', 'value_b64', 'messages', 'checks_raw']);

/**
 * @returns {{ value: unknown, redactions: number }}
 */
export function sanitizeForModel(input, { identifierPatterns = [], attributeNames = [], maxChars = 6000 } = {}) {
  let redactions = 0;
  const res = identifierPatterns.map((p) => new RegExp(p, 'g'));
  const clean = (v, depth = 0) => {
    if (depth > 8) return '[truncated]';
    if (typeof v === 'string') {
      let s = v;
      for (const re of res) s = s.replace(re, () => (redactions++, '[redacted-id]'));
      return s.length > 600 ? s.slice(0, 600) + '…' : s;
    }
    if (Array.isArray(v)) return v.slice(0, 40).map((x) => clean(x, depth + 1));
    if (v && typeof v === 'object') {
      const out = {};
      for (const [k, x] of Object.entries(v)) {
        if (DROP_KEYS.has(k)) {
          redactions++;
          continue;
        }
        if (k === 'signature' && x && typeof x === 'object') {
          out.signature = { algorithm: x.algorithm, signer: x.signer, publicKeyFingerprint: x.publicKeyFingerprint };
          continue;
        }
        out[k] = clean(x, depth + 1);
      }
      return out;
    }
    return v;
  };
  let value = clean(input);
  // Record-shaped objects should never be here; if one is, drop the whole result.
  if (scanForLeaks(value, { identifierPatterns, attributeNames }).some((h) => h.kind === 'record')) {
    redactions++;
    value = { error: 'Result withheld: it contained record-shaped content.' };
  }
  let text = JSON.stringify(value);
  if (text.length > maxChars) text = text.slice(0, maxChars) + '…(truncated)';
  return { value, text, redactions };
}

/** Minimal JSON-schema validation for tool arguments (types, enums, required, no extras). */
export function validateArgs(schema, args, path = 'input') {
  const errors = [];
  const check = (s, v, p) => {
    if (s.type === 'object') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return errors.push(`${p} must be an object`);
      for (const k of s.required ?? []) if (v[k] === undefined) errors.push(`${p}.${k} is required`);
      for (const k of Object.keys(v)) {
        if (!s.properties?.[k]) {
          if (s.additionalProperties === false) errors.push(`${p}.${k} is not an allowed argument`);
          continue;
        }
        check(s.properties[k], v[k], `${p}.${k}`);
      }
    } else if (s.type === 'array') {
      if (!Array.isArray(v)) return errors.push(`${p} must be an array`);
      if (s.maxItems && v.length > s.maxItems) errors.push(`${p} has too many items`);
      v.forEach((x, i) => check(s.items, x, `${p}[${i}]`));
    } else if (s.type === 'string') {
      if (typeof v !== 'string') return errors.push(`${p} must be a string`);
      if (s.enum && !s.enum.includes(v)) errors.push(`${p} must be one of: ${s.enum.join(', ')}`);
      if (s.maxLength && v.length > s.maxLength) errors.push(`${p} is too long`);
    } else if (s.type === 'integer') {
      if (!Number.isInteger(v)) errors.push(`${p} must be an integer`);
    } else if (s.type === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v)) errors.push(`${p} must be a number`);
    } else if (s.type === 'boolean') {
      if (typeof v !== 'boolean') errors.push(`${p} must be true or false`);
    }
  };
  check(schema, args, path);
  return errors;
}
