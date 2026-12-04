// privacy: output validation run inside the owner environment BEFORE anything is
// released. Deterministic. A failure in any required check blocks the release.
//
// Aggregate output contract:
// {
//   cohortSize: number,
//   tables:       [{ id, title, kind: 'bar'|'matrix', unit, groupLabel, valueLabel, colLabel?, rows: [{ group, col?, n, value }] }],
//   correlations: [{ id, x, y, label, method, n, r, p, ci }],
//   regression:   { x, y, n, slope, intercept, r2 },
//   model:        { type, features, trainN, testN, metrics, oddsRatios },
//   methodology, limitations: string[]
// }

export const ALLOWED_SECTIONS = ['cohortSize', 'tables', 'correlations', 'regression', 'model', 'methodology', 'limitations'];
const ROW_KEYS = ['group', 'col', 'n', 'value'];
const CORRELATION_KEYS = ['id', 'x', 'y', 'label', 'method', 'n', 'r', 'p', 'ci'];

export const DEFAULT_PRIVACY_RULES = {
  minCohortSize: 10,
  precision: { value: 1, r: 3, metric: 3, coefficient: 3 },
  differencingGuard: 'warn',
};

function walk(value, visit, path = '$') {
  visit(value, path);
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, visit, `${path}[${i}]`));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, visit, `${path}.${k}`);
}

const roundTo = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);

function hideCell(row, reason) {
  if (row.suppressed) return false;
  row.value = null;
  row.n = null;
  row.suppressed = true;
  row.suppressionReason = reason;
  return true;
}

/**
 * @param {object} raw algorithm output
 * @param {object} rules { minCohortSize, precision, differencingGuard, identifierKeys, identifierPatterns, attributeNames }
 * @param {object} ctx { cohortSize, outputSchema, previous?: { cohortSize, jobId } }
 */
export function validateOutput(raw, rules, ctx) {
  const k = rules.minCohortSize ?? DEFAULT_PRIVACY_RULES.minCohortSize;
  const precision = { ...DEFAULT_PRIVACY_RULES.precision, ...(rules.precision ?? {}) };
  const checks = [];
  let blockedReason = null;
  const add = (id, name, plain, result, detail) => checks.push({ id, name, plain, result, detail });
  const block = (reason) => {
    blockedReason ??= reason;
  };

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    add('output_contract', 'Expected output structure', 'Results must follow the declared aggregate structure.', 'failed', 'The algorithm did not return an object.');
    return { released: false, blockedReason: 'The algorithm returned an unexpected output structure.', output: null, checks, suppressedCells: 0 };
  }
  const out = structuredClone(raw);
  const schema = ctx.outputSchema ?? {};

  // 1. Expected structure: only declared sections, tables and fields.
  const problems = [];
  for (const key of Object.keys(out)) {
    if (!ALLOWED_SECTIONS.includes(key)) problems.push(`undeclared section "${key}"`);
    else if (schema.sections && key !== 'cohortSize' && key !== 'methodology' && key !== 'limitations' && !schema.sections.includes(key)) problems.push(`section "${key}" is not in this algorithm's approved schema`);
  }
  for (const t of out.tables ?? []) {
    if (schema.tables && !schema.tables.includes(t.id)) problems.push(`table "${t.id}" is not in the approved schema`);
    for (const row of t.rows ?? []) for (const key of Object.keys(row)) if (!ROW_KEYS.includes(key)) problems.push(`table "${t.id}" has unapproved field "${key}"`);
  }
  for (const c of out.correlations ?? []) for (const key of Object.keys(c)) if (!CORRELATION_KEYS.includes(key)) problems.push(`correlation has unapproved field "${key}"`);
  if (problems.length) {
    add('output_contract', 'Approved output schema', 'Only declared result sections and fields can leave the owner environment.', 'failed', [...new Set(problems)].slice(0, 3).join('; '));
    block('The output did not match the algorithm’s approved schema.');
  } else add('output_contract', 'Approved output schema', 'Only declared result sections and fields can leave the owner environment.', 'passed', 'Every section and field matches the approved schema.');

  // 2. Identifier scan.
  const idHits = [];
  walk(out, (v, path) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) for (const key of Object.keys(v)) if ((rules.identifierKeys ?? []).includes(key)) idHits.push(`${path}.${key}`);
    if (typeof v === 'string' && (rules.identifierPatterns ?? []).some((re) => new RegExp(re).test(v))) idHits.push(path);
  });
  if (idHits.length) {
    add('identifier_scan', 'Identifier scan', 'Results must never contain record identifiers.', 'failed', `${idHits.length} identifier(s) found.`);
    block('The output contained record identifiers.');
  } else add('identifier_scan', 'Identifier scan', 'Results must never contain record identifiers.', 'passed', 'No identifiers or identifier-shaped values found.');

  // 3. Individual-level records.
  const rowHits = [];
  walk(out, (v, path) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && !('n' in v)) {
      const overlap = Object.keys(v).filter((key) => (rules.attributeNames ?? []).includes(key));
      if (overlap.length >= 2) rowHits.push(path);
    }
  });
  if (rowHits.length) {
    add('row_level_scan', 'Individual-level records', 'Results must be aggregates, never individual records.', 'failed', `${rowHits.length} record-shaped object(s) found.`);
    block('The output contained individual-level records.');
  } else add('row_level_scan', 'Individual-level records', 'Results must be aggregates, never individual records.', 'passed', 'Only aggregate rows, each with a group size.');

  // 4. Minimum cohort size.
  if (!(ctx.cohortSize >= k)) {
    add('cohort_threshold', 'Minimum cohort size', `The analysed group must include at least ${k} people.`, 'failed', `Cohort has ${ctx.cohortSize ?? 0} records; the minimum is ${k}.`);
    block(`The selected cohort has fewer than ${k} people, so the results could identify individuals.`);
  } else add('cohort_threshold', 'Minimum cohort size', `The analysed group must include at least ${k} people.`, 'passed', `${ctx.cohortSize} records meet the minimum of ${k}.`);

  // 5 + 6. Small-group suppression, then complementary suppression in two-way tables.
  let suppressed = 0;
  let complementary = 0;
  for (const table of out.tables ?? []) {
    for (const row of table.rows ?? []) if (typeof row.n === 'number' && row.n < k && hideCell(row, `fewer than ${k} people`)) suppressed++;
    if (table.kind !== 'matrix') continue;
    let changed = true;
    while (changed) {
      changed = false;
      for (const dim of ['group', 'col']) {
        const buckets = new Map();
        for (const row of table.rows) buckets.set(row[dim], [...(buckets.get(row[dim]) ?? []), row]);
        for (const cells of buckets.values()) {
          const hidden = cells.filter((c) => c.suppressed);
          const visible = cells.filter((c) => !c.suppressed);
          if (hidden.length === 1 && visible.length) {
            const smallest = visible.reduce((a, b) => ((a.n ?? Infinity) <= (b.n ?? Infinity) ? a : b));
            if (hideCell(smallest, 'hidden so a small group cannot be worked out from totals')) {
              complementary++;
              changed = true;
            }
          }
        }
      }
    }
  }
  add('small_cell_suppression', 'Small-group suppression', `Any group with fewer than ${k} people is hidden.`, suppressed ? 'applied' : 'passed', suppressed ? `${suppressed} small group(s) hidden.` : 'No group was below the threshold.');
  add('complementary_suppression', 'Complementary suppression', 'Extra cells are hidden when a hidden value could be worked out from totals.', complementary ? 'applied' : 'passed', complementary ? `${complementary} more cell(s) hidden.` : 'No hidden value was recoverable from totals.');

  // 7. Statistics need enough records.
  let withheld = 0;
  for (const c of out.correlations ?? []) if (!(c.n >= k)) {
    c.r = null;
    c.p = null;
    c.ci = null;
    withheld++;
  }
  if (out.regression && !(out.regression.n >= k)) {
    out.regression = { ...out.regression, slope: null, intercept: null, r2: null };
    withheld++;
  }
  if (out.model && (!(out.model.testN >= k) || !(out.model.trainN >= k))) {
    out.model.metrics = null;
    out.model.oddsRatios = [];
    withheld++;
  }
  add('statistic_threshold', 'Statistic threshold', 'Correlations and models need enough records to be released.', withheld ? 'applied' : 'passed', withheld ? `${withheld} statistic(s) withheld.` : 'All statistics rest on enough records.');

  // 8. Precision limiting.
  for (const t of out.tables ?? []) for (const row of t.rows ?? []) row.value = roundTo(row.value, precision.value);
  for (const c of out.correlations ?? []) {
    c.r = roundTo(c.r, precision.r);
    if (Array.isArray(c.ci)) c.ci = c.ci.map((x) => roundTo(x, precision.r));
    if (typeof c.p === 'number') c.p = c.p < 0.001 ? '<0.001' : roundTo(c.p, 3);
  }
  if (out.regression) for (const key of ['slope', 'intercept', 'r2']) out.regression[key] = roundTo(out.regression[key], precision.coefficient);
  if (out.model?.metrics) for (const key of Object.keys(out.model.metrics)) out.model.metrics[key] = roundTo(out.model.metrics[key], precision.metric);
  for (const o of out.model?.oddsRatios ?? []) o.value = roundTo(o.value, 2);
  add('precision_limit', 'Precision limit', 'Numbers are rounded so tiny differences cannot single anyone out.', 'applied', `Means and rates to ${precision.value} decimal, correlations to ${precision.r}.`);

  // 9. Differencing guard (cumulative disclosure across releases).
  if (ctx.previous && typeof ctx.previous.cohortSize === 'number') {
    const diff = Math.abs(ctx.previous.cohortSize - ctx.cohortSize);
    if (diff > 0 && diff < k) {
      const detail = `This release differs from ${ctx.previous.jobId} by ${diff} record(s). Comparing the two could reveal information about ${diff === 1 ? 'that person' : 'those people'}.`;
      if (rules.differencingGuard === 'block') {
        add('differencing_guard', 'Repeated-query guard', 'Watches for near-identical releases that could be subtracted.', 'failed', detail);
        block('This release differs from an earlier one by fewer than the minimum group size.');
      } else add('differencing_guard', 'Repeated-query guard', 'Watches for near-identical releases that could be subtracted.', 'warning', `${detail} Recorded for the owner.`);
    } else add('differencing_guard', 'Repeated-query guard', 'Watches for near-identical releases that could be subtracted.', 'passed', diff === 0 ? 'Same cohort as the previous release.' : `Cohort changed by ${diff} records, at or above the minimum.`);
  } else add('differencing_guard', 'Repeated-query guard', 'Watches for near-identical releases that could be subtracted.', 'passed', 'No earlier release to compare with.');

  return { released: !blockedReason, blockedReason, output: blockedReason ? null : out, checks, suppressedCells: suppressed + complementary };
}

/** Second, lighter scan used by the coordinator before it stores or forwards results. */
export function scanForLeaks(value, { identifierPatterns = [], attributeNames = [] } = {}) {
  const hits = [];
  walk(value, (v, path) => {
    if (typeof v === 'string' && identifierPatterns.some((re) => new RegExp(re).test(v))) hits.push({ path, kind: 'identifier' });
    if (v && typeof v === 'object' && !Array.isArray(v) && !('n' in v)) {
      if (Object.keys(v).filter((key) => attributeNames.includes(key)).length >= 2) hits.push({ path, kind: 'record' });
    }
  });
  return hits;
}
