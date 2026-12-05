// npm test: every evaluation scenario as a node:test case.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS, runEvaluationSuite } from './evaluations.js';

for (const sc of SCENARIOS) {
  test(`[${sc.category}] ${sc.name}`, async () => {
    const report = await runEvaluationSuite({ only: [sc.id] });
    const r = report.results[0];
    assert.ok(r.passed, `${r.expected}\nobserved: ${r.actual}`);
  });
}
