// registry: approved metadata only. Resource owners publish descriptions, schemas,
// algorithm descriptions, synthetic previews and policy summaries. The registry
// refuses anything that looks like raw records.
import { policyHash } from '../permissions/index.js';
import { findIdentifierLeaks } from '../audit/index.js';

export const MAX_PREVIEW_ROWS = 10;

export function assertMetadataOnly(meta) {
  const problems = [];
  if (!meta?.id || !meta?.ownerId || !meta?.nodeId) problems.push('id, ownerId and nodeId are required');
  if (!meta?.dataset?.schema?.length) problems.push('a dataset schema is required');
  for (const key of ['rows', 'records', 'data']) if (meta?.[key] || meta?.dataset?.[key]) problems.push(`"${key}" is not allowed in metadata`);
  const sample = meta?.preview?.sample ?? [];
  if (sample.length > MAX_PREVIEW_ROWS) problems.push(`previews are limited to ${MAX_PREVIEW_ROWS} synthetic rows`);
  if (sample.some((r) => r.synthetic !== true)) problems.push('every preview row must be marked synthetic');
  const leaks = findIdentifierLeaks({ ...meta, preview: null }, meta?.dataset?.identifierPatterns ?? []);
  if (leaks.length) problems.push('metadata contains identifier-shaped values');
  if (problems.length) throw Object.assign(new Error(`Registry accepts approved metadata only: ${problems.join('; ')}.`), { status: 400, code: 'not_metadata' });
}

export class Registry {
  constructor({ state } = {}) {
    this.resources = new Map((state?.resources ?? []).map((r) => [r.id, r]));
  }

  publish(meta) {
    assertMetadataOnly(meta);
    const existing = this.resources.get(meta.id);
    const resource = {
      ...structuredClone(meta),
      status: meta.status ?? 'published',
      publishedAt: existing?.publishedAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      policyHash: policyHash(meta.policy),
    };
    this.resources.set(meta.id, resource);
    return resource;
  }

  setStatus(id, status) {
    const r = this.resources.get(id);
    if (r) r.status = status;
    return r;
  }

  get(id) {
    return this.resources.get(id) ?? null;
  }

  list({ client, includeDrafts = false, ownerId } = {}) {
    return [...this.resources.values()].filter((r) => {
      if (ownerId) return r.ownerId === ownerId;
      if (!includeDrafts && r.status !== 'published') return false;
      if (r.policy.operations?.research_discovery?.mode === 'deny') return false;
      if (r.policy.visibility === 'private') return false;
      if (r.policy.visibility === 'credentialed' && client?.credential?.status !== 'verified') return false;
      return true;
    });
  }

  /**
   * Ranks visible resources against a structured intent. Explains every match.
   * @param {{attributes: string[], keywords?: string[], purpose?: string, client?: object}} intent
   */
  discover({ attributes = [], keywords = [], purpose, client }) {
    const tokens = new Set(keywords.map((k) => k.toLowerCase()));
    return this.list({ client })
      .map((r) => {
        const schemaNames = r.dataset.schema.map((a) => a.name);
        const matched = attributes.filter((a) => schemaNames.includes(a));
        const missing = attributes.filter((a) => !schemaNames.includes(a));
        const keywordHits = (r.listing.keywords ?? []).filter((k) => k.split(/\s+/).some((w) => tokens.has(w)));
        const purposeOk = !purpose || r.policy.purposes.includes(purpose);
        const algorithms = r.algorithms.map((a) => ({ id: a.id, name: a.name, version: a.version, covers: attributes.filter((x) => a.inputs.includes(x)) }));
        const bestCover = Math.max(0, ...algorithms.map((a) => a.covers.length));
        const score = matched.length * 3 + bestCover * 2 + keywordHits.length + (purposeOk ? 2 : -4) - missing.length;
        return { resource: r, score, matched, missing, keywordHits, purposeOk, algorithms };
      })
      .filter((x) => x.matched.length || x.keywordHits.length)
      .sort((a, b) => b.score - a.score);
  }

  toJSON() {
    return { resources: [...this.resources.values()] };
  }
}
