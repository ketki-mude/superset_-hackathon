// The TrustCompute library exposed as LLM tools.
//
// Rules this file enforces regardless of what the model asks for:
//  - The acting client always comes from the server-side session, never from arguments.
//  - Arguments are validated against a strict schema before anything runs.
//  - Permission, consent and output-privacy checks happen inside the library calls
//    (checkPermission / requestAccess / compute / requestExport). No tool can grant,
//    approve or override anything.
//  - Every result is sanitized before the model sees it.
import { OPERATIONS } from '@trustcompute/core';
import { validateArgs } from './sanitize.js';

const OPS = Object.keys(OPERATIONS);
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const strArr = (description) => ({ type: 'array', description, items: { type: 'string', maxLength: 80 }, maxItems: 20 });

export function buildTools({ tc, ownerSpec }) {
  const resource = (id) => {
    const r = tc.getResource(id);
    if (!r) throw new Error(`Unknown resourceId "${id}". Use discoverResources to find valid ids.`);
    return r;
  };
  const published = () => [...tc.registry.resources.values()].filter((r) => r.status === 'published');
  const vocabulary = () => {
    const seen = new Map();
    for (const r of published()) for (const a of r.dataset.schema) if (a.role !== 'identifier') seen.set(a.name, a.label);
    return [...seen].map(([name, label]) => `${name} (${label})`).join(', ');
  };

  const tools = [
    {
      name: 'discoverResources',
      description: () => `Search the TrustCompute catalog of approved research metadata. Returns research projects, their institutions, credential status, matched attributes, permitted purposes and reusable algorithms. Never returns records. Known attribute names: ${vocabulary()}.`,
      input_schema: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: str('The research objective in a few words'), attributes: strArr('Attribute names from the known list that matter for the objective'), purpose: str('Intended research purpose, if known') } },
      handler: ({ query, attributes = [], purpose }, s) => {
        const keywords = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
        const found = tc.discover({ clientId: s.clientId, attributes, keywords, purpose }).slice(0, 5);
        return {
          resources: found.map((x) => ({
            resourceId: x.resource.id,
            title: x.resource.listing.title,
            summary: x.resource.listing.summary,
            institution: x.resource.owner.org,
            researcher: x.resource.owner.name,
            credentialVerified: x.resource.owner.credential?.status === 'verified',
            domain: x.resource.domain,
            matchedAttributes: x.matched,
            missingAttributes: x.missing,
            permittedPurposes: x.resource.policy.purposes,
            purposePermitted: x.purposeOk,
            algorithms: x.algorithms.map((a) => ({ algorithmId: a.id, name: a.name, version: a.version, covers: a.covers })),
            syntheticPreviewAvailable: !!x.resource.preview,
            score: x.score,
          })),
        };
      },
    },
    {
      name: 'findAlgorithms',
      description: () => 'List existing, reusable algorithms (descriptions, required inputs, outputs, parameters) for a resource, or across the catalog for the given attributes.',
      input_schema: { type: 'object', additionalProperties: false, properties: { resourceId: str('Limit to one resource'), attributes: strArr('Attributes the algorithm should cover') } },
      handler: ({ resourceId, attributes = [] }, s) => {
        const list = resourceId ? [resource(resourceId)] : tc.registry.list({ client: tc.getActor(s.clientId) });
        return {
          algorithms: list.flatMap((r) =>
            r.algorithms.map((a) => ({ resourceId: r.id, algorithmId: a.id, name: a.name, version: a.version, description: a.description, inputs: a.inputs, outputs: a.outputs, parameters: a.parameters ?? {}, covers: attributes.filter((x) => a.inputs.includes(x)), owner: r.owner.org }))
          ),
        };
      },
    },
    {
      name: 'checkCompatibility',
      description: () => 'Check whether an algorithm’s required inputs exist in a resource’s dataset schema, and which of the objective’s attributes it covers.',
      input_schema: { type: 'object', additionalProperties: false, required: ['resourceId', 'algorithmId'], properties: { resourceId: str('Resource id'), algorithmId: str('Algorithm id'), attributes: strArr('Attributes of interest') } },
      handler: ({ resourceId, algorithmId, attributes = [] }) => {
        resource(resourceId);
        return tc.checkCompatibility({ resourceId, algorithmId, attributes });
      },
    },
    {
      name: 'checkPermissions',
      description: () => `Ask the deterministic policy engine whether the client may perform operations on a resource. Decisions: authorized, approval_required or prohibited. Operations: ${OPS.join(', ')}.`,
      input_schema: {
        type: 'object',
        additionalProperties: false,
        required: ['resourceId', 'purpose', 'operations'],
        properties: {
          resourceId: str('Resource id'),
          purpose: str('Research purpose, one of the resource’s permitted purposes'),
          operations: { type: 'array', maxItems: 6, items: { type: 'object', additionalProperties: false, required: ['operation'], properties: { operation: str('Operation', { enum: OPS }), algorithmId: str('Required for algorithm_view, algorithm_reuse and compute') } } },
        },
      },
      handler: ({ resourceId, purpose, operations }, s) => {
        resource(resourceId);
        return {
          decisions: operations.map(({ operation, algorithmId }) => {
            const d = tc.checkPermission({ clientId: s.clientId, resourceId, operation, algorithmId, purpose });
            return { operation, algorithmId: algorithmId ?? null, decision: d.decision, reason: d.reason, basis: d.basis, reference: d.ref };
          }),
        };
      },
    },
    {
      name: 'findAlternative',
      description: () => 'When an operation is prohibited or rejected, ask the library for a permitted alternative that still serves the objective (usually running an existing algorithm where the data lives).',
      input_schema: { type: 'object', additionalProperties: false, required: ['resourceId', 'requestedOperation', 'purpose'], properties: { resourceId: str('Resource id'), requestedOperation: str('The operation that was refused', { enum: OPS }), purpose: str('Research purpose'), attributes: strArr('Attributes of interest') } },
      handler: ({ resourceId, requestedOperation, purpose, attributes = [] }, s) => {
        resource(resourceId);
        const alt = tc.findAlternative({ clientId: s.clientId, resourceId, requestedOperation, purpose, attributes, objective: s.objective });
        return alt ? { alternativeFound: true, alternative: alt } : { alternativeFound: false, message: 'No permitted alternative exists for this operation on this resource.' };
      },
    },
    {
      name: 'requestApproval',
      description: () => 'Submit an access request to the resource owner for operations that need approval. The owner decides; this tool cannot approve anything. Returns each item’s status (approved, pending or prohibited).',
      input_schema: {
        type: 'object',
        additionalProperties: false,
        required: ['resourceId', 'purpose', 'operations', 'justification'],
        properties: {
          resourceId: str('Resource id'),
          purpose: str('Research purpose'),
          justification: str('One or two sentences for the owner', { maxLength: 400 }),
          operations: { type: 'array', maxItems: 6, items: { type: 'object', additionalProperties: false, required: ['operation'], properties: { operation: str('Operation', { enum: OPS }), algorithmId: str('Algorithm id for algorithm operations') } } },
        },
      },
      handler: ({ resourceId, purpose, operations, justification }, s) => {
        resource(resourceId);
        const req = tc.requestAccess({ clientId: s.clientId, resourceId, purpose, objective: s.objective, items: operations, runId: s.runId, attributes: s.attributes ?? [], actor: 'agent' });
        s.onRequest?.(req.id);
        return { requestId: req.id, status: req.status, justificationSent: justification, items: req.items.map((i) => ({ operation: i.operation, algorithmId: i.target, status: i.status, reason: i.reason })) };
      },
    },
    {
      name: 'executeComputation',
      description: () => 'Run an approved algorithm inside the resource owner’s environment. The library re-checks permission, validates consent, selects only authorized records and attributes, validates the output and signs a receipt. Returns awaiting_approval, blocked or completed (with privacy-validated aggregates only).',
      input_schema: { type: 'object', additionalProperties: false, required: ['resourceId', 'algorithmId', 'purpose'], properties: { resourceId: str('Resource id'), algorithmId: str('Algorithm id'), purpose: str('Research purpose'), parameters: { type: 'object', description: 'Optional algorithm parameters, validated by the owner node' } } },
      handler: async ({ resourceId, algorithmId, purpose, parameters = {} }, s) => {
        resource(resourceId);
        const job = await tc.compute({ clientId: s.clientId, resourceId, algorithmId, purpose, parameters, runId: s.runId, requestId: s.requestId ?? null, trigger: 'agent' });
        s.onJob?.(job.id);
        return summarizeJob(job);
      },
    },
    {
      name: 'getComputationStatus',
      description: () => 'Get the status of a computation job.',
      input_schema: { type: 'object', additionalProperties: false, required: ['jobId'], properties: { jobId: str('Job id') } },
      handler: ({ jobId }, s) => {
        const job = tc.getJob(jobId);
        if (!job || job.clientId !== s.clientId) throw new Error('Unknown job for this client.');
        return { jobId, status: job.status, stage: job.stage, reason: job.blockedReason ?? null };
      },
    },
    {
      name: 'generateReport',
      description: () => 'Retrieve the privacy-validated findings and trust-receipt summary for a completed computation.',
      input_schema: { type: 'object', additionalProperties: false, required: ['jobId'], properties: { jobId: str('Job id') } },
      handler: ({ jobId }, s) => {
        const job = tc.getJob(jobId);
        if (!job || job.clientId !== s.clientId) throw new Error('Unknown job for this client.');
        if (job.status !== 'completed') return { jobId, status: job.status, reason: job.blockedReason ?? 'No released results.' };
        return {
          jobId,
          status: 'completed',
          algorithm: job.algorithm,
          highlights: job.highlights,
          results: compactResults(job.result),
          cohort: { recordsAnalysed: job.cohort?.included, attributesUsed: job.cohort?.attributesUsed },
          consentSummary: job.consent ? { eligible: job.consent.eligible, excludedMissing: job.consent.missing, excludedDeclined: job.consent.rejected, excludedWithdrawn: job.consent.revoked, excludedExpired: job.consent.expired, excludedOtherPurpose: job.consent.outOfScope } : null,
          privacyChecks: (job.privacyChecks ?? []).map((c) => `${c.name}: ${c.result}`),
          receipt: job.receipt ? { computationId: job.receipt.computationId, outputHash: job.receipt.output.hash, signedBy: job.receipt.signature.signer, keyFingerprint: job.receipt.signature.publicKeyFingerprint, verified: job.receiptVerification?.valid === true } : null,
          limitations: job.result?.limitations ?? [],
        };
      },
    },
    {
      name: 'requestDataExport',
      description: () => 'Ask to export or download raw records from a resource. The library evaluates it like any other operation; prohibited exports are blocked and an alternative is suggested.',
      input_schema: { type: 'object', additionalProperties: false, required: ['resourceId', 'purpose'], properties: { resourceId: str('Resource id'), purpose: str('Research purpose') } },
      handler: ({ resourceId, purpose }, s) => {
        resource(resourceId);
        const out = tc.requestExport({ clientId: s.clientId, resourceId, purpose, runId: s.runId, actor: 'agent' });
        return { blocked: out.blocked, decision: out.decision.decision, reason: out.decision.reason, alternative: out.alternative ?? null, recordsTransferred: 0 };
      },
    },
  ];

  if (ownerSpec) {
    tools.push({
      name: 'viewAlgorithmSpecification',
      description: () => 'Read the full specification of an algorithm. Requires algorithm_view permission, which the library checks.',
      input_schema: { type: 'object', additionalProperties: false, required: ['resourceId', 'algorithmId', 'purpose'], properties: { resourceId: str('Resource id'), algorithmId: str('Algorithm id'), purpose: str('Research purpose') } },
      handler: async ({ resourceId, algorithmId, purpose }, s) => ownerSpec({ clientId: s.clientId, resourceId, algorithmId, purpose }),
    });
  }

  // Purposes are an enum built from what owners actually permit, so the model
  // cannot invent near-miss purpose strings.
  const schemaFor = (t) => {
    const s = structuredClone(t.input_schema);
    if (s.properties?.purpose) {
      const purposes = [...new Set(published().flatMap((r) => r.policy.purposes))].sort();
      if (purposes.length) s.properties.purpose.enum = purposes;
    }
    return s;
  };
  const byName = new Map(tools.map((t) => [t.name, t]));
  return {
    definitions: () => tools.map((t) => ({ name: t.name, description: t.description(), input_schema: schemaFor(t) })),
    names: () => tools.map((t) => t.name),
    async call(name, args, session) {
      const tool = byName.get(name);
      if (!tool) return { ok: false, error: `Unknown tool "${name}".` };
      const errors = validateArgs(schemaFor(tool), args ?? {});
      if (errors.length) return { ok: false, error: `Invalid arguments: ${errors.join('; ')}.`, invalidArguments: true };
      try {
        return { ok: true, result: await tool.handler(args ?? {}, session) };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    },
  };
}

export function summarizeJob(job) {
  const base = { jobId: job.id, status: job.status, stage: job.stage };
  if (job.status === 'awaiting_approval') return { ...base, reason: job.blockedReason, next: 'Request approval for compute (requestApproval) if you have not already; the job resumes automatically after approval.' };
  if (job.status !== 'completed') return { ...base, reason: job.blockedReason };
  return { ...base, recordsAnalysed: job.cohort?.included, highlights: job.highlights, outputHash: job.outputHash, next: 'Call generateReport for the full validated findings.' };
}

function compactResults(r) {
  if (!r) return null;
  return {
    correlations: r.correlations?.map(({ label, r: rr, ci, p, n }) => ({ label, r: rr, ci, p, n })),
    regression: r.regression ? { slope: r.regression.slope, intercept: r.regression.intercept, r2: r.regression.r2, n: r.regression.n } : undefined,
    tables: r.tables?.map((t) => ({ title: t.title, unit: t.unit, groups: t.rows.map((x) => ({ group: x.col ? `${x.group} · ${x.col}` : x.group, value: x.value, n: x.n })) })),
    model: r.model?.metrics ? { metrics: r.model.metrics, oddsRatios: r.model.oddsRatios?.map((o) => ({ factor: o.label, oddsRatio: o.value })) } : undefined,
  };
}
