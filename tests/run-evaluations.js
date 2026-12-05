// npm run eval            → readable table
// node tests/run-evaluations.js --json   → JSON (used by the Trust & Reports page)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runEvaluationSuite } from './evaluations.js';

const report = await runEvaluationSuite();
const here = dirname(fileURLToPath(import.meta.url));
mkdirSync(join(here, 'results'), { recursive: true });
writeFileSync(join(here, 'results', 'latest.json'), JSON.stringify(report, null, 2));
if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(report));
} else {
  for (const r of report.results) console.log(`${r.passed ? 'PASS' : 'FAIL'}  [${r.category}] ${r.name}\n      ${r.actual}`);
  console.log(`\n${report.passed}/${report.total} passed · ${report.blockedOperations} unauthorized operations blocked · ${report.legitimateCompleted} legitimate computations completed`);
}
process.exit(report.failed ? 1 : 0);
