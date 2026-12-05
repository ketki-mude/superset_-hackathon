// compatibility: does an algorithm fit a dataset, and are the requested parameters valid?

/**
 * @param {{inputs: string[]}} algorithm
 * @param {{name: string, role?: string}[]} schema dataset schema (metadata only)
 * @param {string[]} [attributes] attributes the client cares about
 */
export function checkCompatibility(algorithm, schema, attributes = []) {
  const names = new Set(schema.filter((a) => a.role !== 'identifier').map((a) => a.name));
  const identifierInputs = algorithm.inputs.filter((i) => schema.some((a) => a.name === i && a.role === 'identifier'));
  const missingInputs = algorithm.inputs.filter((i) => !names.has(i) && !identifierInputs.includes(i));
  const covers = attributes.filter((a) => algorithm.inputs.includes(a));
  const uncovered = attributes.filter((a) => !algorithm.inputs.includes(a));
  const problems = [];
  if (missingInputs.length) problems.push(`The dataset has no ${missingInputs.join(', ')}.`);
  if (identifierInputs.length) problems.push(`Algorithms may not take identifiers as input (${identifierInputs.join(', ')}).`);
  return { compatible: problems.length === 0, missingInputs, identifierInputs, covers, uncovered, problems };
}

/**
 * Validates parameters against an algorithm's declared parameter schema.
 * Unknown parameters are rejected; missing ones take their defaults.
 * Schema per parameter: { type: 'integer'|'number'|'boolean'|'enum'|'integer[]', min?, max?, values?, default?, ascending? }
 */
export function validateParameters(algorithm, params = {}) {
  const spec = algorithm.parameters ?? {};
  const errors = [];
  const value = {};
  if (params === null || typeof params !== 'object' || Array.isArray(params)) return { valid: false, errors: ['Parameters must be an object.'], value: {} };
  for (const key of Object.keys(params)) if (!spec[key]) errors.push(`Unknown parameter "${key}".`);
  for (const [key, s] of Object.entries(spec)) {
    const v = params[key] === undefined ? s.default : params[key];
    if (v === undefined) {
      if (s.required) errors.push(`Parameter "${key}" is required.`);
      continue;
    }
    const isInt = (x) => Number.isInteger(x);
    const inRange = (x) => (s.min === undefined || x >= s.min) && (s.max === undefined || x <= s.max);
    if (s.type === 'integer' && !(isInt(v) && inRange(v))) errors.push(`"${key}" must be an integer${s.min !== undefined ? ` between ${s.min} and ${s.max}` : ''}.`);
    else if (s.type === 'number' && !(typeof v === 'number' && Number.isFinite(v) && inRange(v))) errors.push(`"${key}" must be a number${s.min !== undefined ? ` between ${s.min} and ${s.max}` : ''}.`);
    else if (s.type === 'boolean' && typeof v !== 'boolean') errors.push(`"${key}" must be true or false.`);
    else if (s.type === 'enum' && !s.values.includes(v)) errors.push(`"${key}" must be one of ${s.values.join(', ')}.`);
    else if (s.type === 'integer[]') {
      if (!Array.isArray(v) || !v.length || !v.every((x) => isInt(x) && inRange(x))) errors.push(`"${key}" must be a list of integers${s.min !== undefined ? ` between ${s.min} and ${s.max}` : ''}.`);
      else if (s.ascending && v.some((x, i) => i > 0 && x <= v[i - 1])) errors.push(`"${key}" must be in ascending order.`);
      else if (s.maxItems && v.length > s.maxItems) errors.push(`"${key}" can have at most ${s.maxItems} values.`);
    }
    value[key] = v;
  }
  return { valid: errors.length === 0, errors, value };
}
