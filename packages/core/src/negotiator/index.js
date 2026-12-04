// negotiator: when an operation is refused, find a permitted alternative that still
// serves the client's stated objective. It only proposes. It never grants anything,
// never changes the objective, and the client must accept before anything runs.
import { OPERATIONS } from '../permissions/index.js';

const NEGOTIABLE = ['dataset_download', 'dataset_access', 'algorithm_reuse'];

/**
 * @param {object} input
 * @param {string} input.requestedOperation
 * @param {object} input.resource   published metadata (algorithms, policy summary)
 * @param {(algorithmId: string) => {decision: string, ref: string|null, reason: string}} input.evaluateCompute
 * @param {string} input.objective
 * @param {string[]} [input.attributes]
 */
export function findAlternative({ requestedOperation, resource, evaluateCompute, objective, attributes = [], reason }) {
  if (!NEGOTIABLE.includes(requestedOperation)) return null;
  const minCohort = resource.policy?.privacy?.minCohortSize ?? resource.policySummary?.minCohortSize ?? 10;
  const ranked = (resource.algorithms ?? [])
    .map((a) => ({ a, cover: attributes.filter((x) => a.inputs.includes(x)).length }))
    .sort((x, y) => y.cover - x.cover);
  for (const { a, cover } of ranked) {
    const decision = evaluateCompute(a.id);
    if (decision.decision === 'prohibited') continue;
    const auto = decision.decision === 'authorized';
    return {
      operation: 'compute',
      algorithmId: a.id,
      algorithmName: a.name,
      algorithmVersion: a.version,
      covers: attributes.filter((x) => a.inputs.includes(x)),
      coverage: attributes.length ? `${cover} of ${attributes.length} attributes you asked about` : null,
      decision: decision.decision,
      approval: auto ? `Already authorized (${decision.ref})` : 'Needs the owner’s approval. Your agent can request it for you.',
      description: `Run “${a.name}” v${a.version} inside ${resource.owner?.org ?? 'the owner'}’s environment and receive privacy-validated findings.`,
      restriction: { operation: requestedOperation, label: OPERATIONS[requestedOperation].label, reason },
      permissionsRequired: [
        `${OPERATIONS.compute.label} for ${a.name}${auto ? ` (covered by ${decision.ref})` : ' (owner approval)'}`,
        'A purpose the owner permits',
        'Valid consent for that purpose (checked at run time; other records are excluded)',
      ],
      youWillReceive: [...(a.outputs ?? []), 'Methodology, limitations and a signed trust receipt'],
      youWillNotReceive: ['Individual records', 'Record identifiers', `Results for any group smaller than ${minCohort} people`],
      objective,
      objectivePreserved: true,
    };
  }
  return null;
}
