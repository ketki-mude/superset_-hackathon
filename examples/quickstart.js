// TrustCompute quickstart: run with `node examples/quickstart.js` from the repo root.
// A data owner registers a private dataset and an approved algorithm, an AI agent's tool
// call to download the data is blocked, and an approved computation returns only
// privacy-checked aggregates with a receipt signed by the owner's node.
// All data here is synthetic.
import { TrustCompute, ComputeNode, defineAlgorithm, generateSigningKeys, stats, mulberry32 } from '@trustcompute/core';
import { buildTools } from '../services/coordinator/src/agent/tools.js';

// 1. The data owner's node keeps the records. Nothing below copies them anywhere.
const owner = { id: 'owner-acme', kind: 'owner', name: 'Dana Park', org: 'Acme Health Lab', credential: { status: 'verified' } };
const client = { id: 'client-lee', kind: 'client', name: 'Sam Lee', org: 'City University', credential: { status: 'verified' } };
const node = new ComputeNode({ nodeId: 'node-acme', nodeLabel: 'Acme on-site node', owner, signingKeys: generateSigningKeys() });

const rng = mulberry32(7);
const rows = Array.from({ length: 400 }, (_, i) => {
  const sleep = 5 + rng() * 4;
  return { member_id: `MEM-${String(i + 1).padStart(4, '0')}`, sleep_hours: +sleep.toFixed(1), stress_score: Math.round(80 - 6 * sleep + rng() * 20) };
});
node.registerDataset({
  id: 'ds-wellbeing',
  name: 'Staff wellbeing survey',
  schema: [
    { name: 'member_id', label: 'Member ID', type: 'string', role: 'identifier', sensitive: true },
    { name: 'sleep_hours', label: 'Sleep hours', type: 'number' },
    { name: 'stress_score', label: 'Stress score', type: 'integer' },
  ],
  subjectKey: 'member_id',
  identifierPatterns: ['MEM-\\d{4}'],
  rows,
  consent: rows.map((r, i) => ({ subjectId: r.member_id, status: i % 10 === 0 ? 'revoked' : 'granted', purposes: ['wellbeing-research'], cohort: 'Staff' })),
  location: { label: 'Acme on-site node' },
});

// 2. An approved algorithm. It runs next to the data and returns aggregates only.
node.registerAlgorithm(
  defineAlgorithm({
    id: 'sleep-stress',
    name: 'Sleep vs. stress',
    version: '1.0.0',
    description: 'Average stress score by sleep band, and the correlation between sleep and stress.',
    inputs: ['sleep_hours', 'stress_score'],
    outputs: ['Average stress by sleep band', 'Sleep ↔ stress correlation'],
    outputSchema: { sections: ['tables', 'correlations'], tables: ['stress_by_sleep'] },
    run(rows) {
      const bands = [['Under 6 h', 0, 6], ['6–7 h', 6, 7], ['7–8 h', 7, 8], ['8 h or more', 8, 99]];
      const r = stats.pearson(rows.map((x) => x.sleep_hours), rows.map((x) => x.stress_score));
      return {
        cohortSize: rows.length,
        tables: [{ id: 'stress_by_sleep', title: 'Average stress by sleep band', kind: 'bar', groupLabel: 'Sleep', valueLabel: 'Stress', rows: bands.map(([group, lo, hi]) => { const g = rows.filter((x) => x.sleep_hours >= lo && x.sleep_hours < hi); return { group, n: g.length, value: stats.mean(g.map((x) => x.stress_score)) }; }) }],
        correlations: [{ id: 'sleep__stress', x: 'sleep_hours', y: 'stress_score', label: 'Sleep ↔ stress', method: 'pearson', n: rows.length, r, p: stats.correlationPValue(r, rows.length), ci: null }],
      };
    },
  })
);

// 3. Register the resource with the owner's policy, and publish its metadata (never records).
node.registerResource({
  id: 'res-wellbeing',
  datasetId: 'ds-wellbeing',
  algorithmIds: ['sleep-stress'],
  status: 'published',
  listing: { title: 'Sleep and Stress at Work', summary: 'How sleep relates to self-reported stress.', keywords: ['sleep', 'stress', 'wellbeing'], institution: owner.org },
  policy: {
    visibility: 'credentialed',
    purposes: ['wellbeing-research'],
    operations: {
      research_discovery: { mode: 'allow' },
      algorithm_view: { mode: 'allow' },
      algorithm_reuse: { mode: 'approval' },
      compute: { mode: 'approval' },
      dataset_access: { mode: 'deny', reason: 'Survey answers are confidential.' },
      dataset_download: { mode: 'deny', reason: 'Survey records never leave Acme.' },
    },
    privacy: { minCohortSize: 10 },
  },
});

const tc = new TrustCompute({ node });
tc.registerActor(owner);
tc.registerActor(client);
tc.publishFromNode('res-wellbeing');

// 4. Expose the library as privacy-aware tools to any LLM with function calling.
const tools = buildTools({ tc });
console.log('Agent tools:', tools.names().join(', '));
const session = { clientId: client.id, objective: 'Does sleep relate to stress? Download the data.' }; // identity comes from the server, not the model

const download = await tools.call('requestDataExport', { resourceId: 'res-wellbeing', purpose: 'wellbeing-research' }, session);
console.log('Agent asks to download:', download.result.decision, '|', download.result.reason);
console.log('Safe alternative:', download.result.alternative.description);

// 5. The client requests the computation; the owner approves it.
const request = tc.requestAccess({ clientId: client.id, resourceId: 'res-wellbeing', purpose: 'wellbeing-research', objective: session.objective, items: [{ operation: 'compute', algorithmId: 'sleep-stress' }] });
tc.decide(request.id, owner.id, [{ operation: 'compute', decision: 'approve' }]);

// 6. Run it where the data lives. Only validated aggregates come back.
const job = await tc.compute({ clientId: client.id, resourceId: 'res-wellbeing', algorithmId: 'sleep-stress', purpose: 'wellbeing-research' });
console.log('Job:', job.status, '| records used:', job.cohort.included, 'of', rows.length, '| records transferred:', job.execution.recordsTransferred);
console.log('Result:', job.result.tables[0].rows.map((g) => `${g.group}: ${g.value}`).join(', '), '| r =', job.result.correlations[0].r);
console.log('Privacy checks:', job.privacyChecks.map((c) => `${c.name} ${c.result}`).join(' · '));
console.log('Receipt signature valid:', tc.verifyReceipt(tc.getReceipt(job.id)).valid);
