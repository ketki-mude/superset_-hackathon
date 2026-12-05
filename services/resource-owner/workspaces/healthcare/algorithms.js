// Allowlisted algorithms registered by Aldermoor Institute (Researcher A).
// Each receives ONLY its declared inputs (never identifiers) and must return output
// that matches its outputSchema. Nothing else can run on this node.
import { defineAlgorithm, stats, mulberry32 } from '@trustcompute/core';

const { mean, pearson, correlationPValue, fitLogistic, auc, confusion, youdenThreshold } = stats;

const BMI_BANDS = [
  ['Under 20', -Infinity, 20],
  ['20–25', 20, 25],
  ['25–30', 25, 30],
  ['30–35', 30, 35],
  ['35 and over', 35, Infinity],
];
const BMI_CATS = [
  ['Underweight', -Infinity, 18.5],
  ['Healthy', 18.5, 25],
  ['Overweight', 25, 30],
  ['Obese', 30, Infinity],
];
const SLEEP_BANDS = [
  ['Under 6 h', -Infinity, 6],
  ['6–7 h', 6, 7],
  ['7–8 h', 7, 8],
  ['8 h or more', 8, Infinity],
];
const inBand = (v, [, lo, hi]) => v >= lo && v < hi;
const prevalence = (rows) => (rows.length ? (rows.filter((r) => r.diabetes).length / rows.length) * 100 : null);

/** Pearson r with a Fisher-z 95% confidence interval. */
function correlation(xs, ys) {
  const n = xs.length;
  const r = pearson(xs, ys);
  if (r === null || n < 4) return { r, p: null, ci: null };
  const z = 0.5 * Math.log((1 + r) / (1 - r));
  const se = 1 / Math.sqrt(n - 3);
  return { r, p: correlationPValue(r, n), ci: [Math.tanh(z - 1.96 * se), Math.tanh(z + 1.96 * se)] };
}

export const bmiGlucoseCorrelation = defineAlgorithm({
  id: 'bmi-glucose-correlation',
  name: 'BMI–Glucose Correlation',
  version: '2.1.0',
  description: 'Pearson correlation between body-mass index and fasting glucose with a 95% confidence interval, a least-squares trend line, and mean glucose by BMI band.',
  inputs: ['bmi', 'glucose_mg_dl'],
  outputs: ['Pearson correlation (r, 95% CI, p-value)', 'Linear trend: mg/dL of glucose per BMI unit', 'Mean fasting glucose by BMI band'],
  parameters: {},
  outputSchema: { sections: ['tables', 'correlations', 'regression'], tables: ['glucose_by_bmi_band'] },
  spec: {
    language: 'JavaScript (ES2022)',
    method: 'Pearson product-moment correlation; Fisher z-transform for the 95% CI; ordinary least squares for the trend line.',
    bands: BMI_BANDS.map(([g]) => g),
    reference: 'Varga E. et al. (2025). Aldermoor Institute technical report AIMH-TR-07 (fictional).',
  },
  run(rows) {
    const xs = rows.map((r) => r.bmi);
    const ys = rows.map((r) => r.glucose_mg_dl);
    const { r, p, ci } = correlation(xs, ys);
    const mx = mean(xs);
    const my = mean(ys);
    let sxy = 0;
    let sxx = 0;
    for (let i = 0; i < xs.length; i++) {
      sxy += (xs[i] - mx) * (ys[i] - my);
      sxx += (xs[i] - mx) ** 2;
    }
    const slope = sxx ? sxy / sxx : null;
    return {
      cohortSize: rows.length,
      correlations: [{ id: 'bmi__glucose', x: 'bmi', y: 'glucose_mg_dl', label: 'BMI ↔ fasting glucose', method: 'pearson', n: rows.length, r, p, ci }],
      regression: { x: 'bmi', y: 'glucose_mg_dl', n: rows.length, slope, intercept: slope === null ? null : my - slope * mx, r2: r === null ? null : r * r },
      tables: [
        {
          id: 'glucose_by_bmi_band',
          title: 'Mean fasting glucose by BMI band',
          kind: 'bar',
          unit: 'mg/dL',
          groupLabel: 'BMI band',
          valueLabel: 'Mean fasting glucose',
          rows: BMI_BANDS.map((b) => {
            const g = rows.filter((x) => inBand(x.bmi, b));
            return { group: b[0], n: g.length, value: mean(g.map((x) => x.glucose_mg_dl)) };
          }),
        },
      ],
      methodology: [
        'Computed inside the resource owner’s environment on records with valid consent for the stated purpose.',
        'Pearson correlation with a Fisher z-transform 95% confidence interval; least-squares trend line.',
        'Bands with fewer than the minimum group size are hidden.',
      ],
      limitations: ['Synthetic demonstration data: not clinically validated.', 'Correlation does not imply causation.', 'Excluding records without consent can bias results if consent differs between groups.'],
    };
  },
  describe(out) {
    const c = out.correlations?.[0];
    const reg = out.regression;
    const lines = [];
    if (c?.r != null) {
      const s = Math.abs(c.r) >= 0.5 ? 'strong' : Math.abs(c.r) >= 0.3 ? 'moderate' : Math.abs(c.r) >= 0.1 ? 'weak' : 'negligible';
      lines.push(`BMI and fasting glucose show a ${s} ${c.r > 0 ? 'positive' : 'negative'} correlation (r = ${c.r}, 95% CI ${c.ci?.[0]} to ${c.ci?.[1]}, n = ${c.n}).`);
    }
    if (reg?.slope != null) lines.push(`On average, fasting glucose is ${reg.slope} mg/dL higher for each additional BMI unit.`);
    const t = out.tables?.[0]?.rows.filter((r) => r.value != null);
    if (t?.length >= 2) lines.push(`Mean glucose rises from ${t[0].value} mg/dL (BMI ${t[0].group}) to ${t.at(-1).value} mg/dL (BMI ${t.at(-1).group}).`);
    return lines;
  },
});

export const glucoseByAgeGroup = defineAlgorithm({
  id: 'glucose-by-age-group',
  name: 'Average Glucose by Age Group',
  version: '1.0.0',
  description: 'Mean fasting glucose for each age group. Age group boundaries can be adjusted within approved limits.',
  inputs: ['age', 'glucose_mg_dl'],
  outputs: ['Mean fasting glucose for each age group'],
  parameters: { ageBreaks: { type: 'integer[]', min: 19, max: 89, ascending: true, maxItems: 8, default: [30, 40, 50, 60, 70] } },
  outputSchema: { sections: ['tables'], tables: ['glucose_by_age'] },
  spec: { language: 'JavaScript (ES2022)', method: 'Arithmetic mean per age group.', parameters: 'ageBreaks: ascending integers between 19 and 89, at most 8.' },
  run(rows, { parameters }) {
    const breaks = parameters.ageBreaks;
    const edges = [18, ...breaks, 200];
    const groups = edges.slice(0, -1).map((lo, i) => [i === edges.length - 2 ? `${lo}+` : `${lo}–${edges[i + 1] - 1}`, lo, edges[i + 1]]);
    return {
      cohortSize: rows.length,
      tables: [
        {
          id: 'glucose_by_age',
          title: 'Average fasting glucose by age group',
          kind: 'bar',
          unit: 'mg/dL',
          groupLabel: 'Age group',
          valueLabel: 'Mean fasting glucose',
          rows: groups.map((g) => {
            const sel = rows.filter((r) => inBand(r.age, g));
            return { group: g[0], n: sel.length, value: mean(sel.map((r) => r.glucose_mg_dl)) };
          }),
        },
      ],
      methodology: ['Mean fasting glucose per age group, computed on consented records inside the owner environment.'],
      limitations: ['Synthetic demonstration data: not clinically validated.'],
    };
  },
  describe(out) {
    const t = out.tables[0].rows.filter((r) => r.value != null);
    return t.length >= 2 ? [`Average fasting glucose rises from ${t[0].value} mg/dL (age ${t[0].group}) to ${t.at(-1).value} mg/dL (age ${t.at(-1).group}).`] : [];
  },
});

export const diabetesPrevalence = defineAlgorithm({
  id: 'diabetes-prevalence',
  name: 'Diabetes Prevalence by Cohort',
  version: '1.2.0',
  description: 'Type 2 diabetes prevalence across BMI categories and sleep-duration bands, including a two-way breakdown with small-group protection.',
  inputs: ['bmi', 'sleep_hours', 'diabetes'],
  outputs: ['Diabetes prevalence by BMI category', 'Diabetes prevalence by sleep duration', 'Prevalence by BMI category and sleep duration'],
  parameters: { breakdown: { type: 'enum', values: ['bmi', 'sleep', 'both'], default: 'both' } },
  outputSchema: { sections: ['tables'], tables: ['prevalence_by_bmi', 'prevalence_by_sleep', 'prevalence_bmi_sleep'] },
  spec: { language: 'JavaScript (ES2022)', method: 'Share of records with a diabetes diagnosis in each group.', categories: { bmi: BMI_CATS.map(([g]) => g), sleep: SLEEP_BANDS.map(([g]) => g) } },
  run(rows, { parameters }) {
    const tables = [];
    const b = parameters.breakdown;
    if (b !== 'sleep') tables.push({ id: 'prevalence_by_bmi', title: 'Diabetes prevalence by BMI category', kind: 'bar', unit: '%', groupLabel: 'BMI category', valueLabel: 'Prevalence', rows: BMI_CATS.map((c) => { const g = rows.filter((r) => inBand(r.bmi, c)); return { group: c[0], n: g.length, value: prevalence(g) }; }) });
    if (b !== 'bmi') tables.push({ id: 'prevalence_by_sleep', title: 'Diabetes prevalence by sleep duration', kind: 'bar', unit: '%', groupLabel: 'Sleep duration', valueLabel: 'Prevalence', rows: SLEEP_BANDS.map((s) => { const g = rows.filter((r) => inBand(r.sleep_hours, s)); return { group: s[0], n: g.length, value: prevalence(g) }; }) });
    if (b === 'both')
      tables.push({
        id: 'prevalence_bmi_sleep',
        title: 'Diabetes prevalence by BMI category and sleep duration',
        kind: 'matrix',
        unit: '%',
        groupLabel: 'BMI category',
        colLabel: 'Sleep duration',
        valueLabel: 'Prevalence',
        rows: BMI_CATS.flatMap((c) => SLEEP_BANDS.map((s) => { const g = rows.filter((r) => inBand(r.bmi, c) && inBand(r.sleep_hours, s)); return { group: c[0], col: s[0], n: g.length, value: prevalence(g) }; })),
      });
    return {
      cohortSize: rows.length,
      tables,
      methodology: ['Prevalence is the share of consented records with a type 2 diabetes diagnosis in each group.', 'Groups below the minimum size are hidden, plus any cell that could be derived from the totals.'],
      limitations: ['Synthetic demonstration data: not clinically validated.', 'Cross-sectional: shows association, not cause.'],
    };
  },
  describe(out) {
    const lines = [];
    const bmi = out.tables.find((t) => t.id === 'prevalence_by_bmi')?.rows;
    const sleep = out.tables.find((t) => t.id === 'prevalence_by_sleep')?.rows;
    const h = bmi?.find((r) => r.group === 'Healthy');
    const o = bmi?.find((r) => r.group === 'Obese');
    if (h?.value != null && o?.value != null) lines.push(`Diabetes prevalence is ${o.value}% in the obese group versus ${h.value}% in the healthy-weight group.`);
    const s1 = sleep?.[0];
    const s4 = sleep?.at(-1);
    if (s1?.value != null && s4?.value != null) lines.push(`People sleeping under 6 hours show ${s1.value}% prevalence, compared with ${s4.value}% for 8 hours or more.`);
    return lines;
  },
});

export const diabetesRiskModel = defineAlgorithm({
  id: 'diabetes-risk-model',
  name: 'Diabetes Risk Model Evaluation',
  version: '0.9.0',
  description: 'Trains a logistic-regression risk model on BMI, sleep, activity and age, and reports held-out discrimination (AUC), sensitivity, specificity and odds ratios.',
  inputs: ['age', 'bmi', 'sleep_hours', 'activity_min_week', 'diabetes'],
  outputs: ['Held-out AUC, accuracy, sensitivity and specificity', 'Odds ratio per standard deviation for each factor', 'Correlation of each factor with diabetes'],
  parameters: {},
  outputSchema: { sections: ['model', 'correlations'] },
  spec: { language: 'JavaScript (ES2022)', method: 'Logistic regression, batch gradient descent on standardized features; seeded 70/30 split; threshold by Youden J on the training set.' },
  run(rows, { seed = 7 }) {
    const features = ['bmi', 'sleep_hours', 'activity_min_week', 'age'];
    const labels = { bmi: 'BMI', sleep_hours: 'Sleep duration', activity_min_week: 'Physical activity', age: 'Age' };
    const rng = mulberry32(seed);
    const order = rows.map((_, i) => [rng(), i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
    const cut = Math.floor(rows.length * 0.7);
    const train = order.slice(0, cut).map((i) => rows[i]);
    const test = order.slice(cut).map((i) => rows[i]);
    const X = (r) => features.map((f) => r[f]);
    const y = (r) => (r.diabetes ? 1 : 0);
    let model = { type: 'logistic_regression', features, trainN: train.length, testN: test.length, metrics: null, oddsRatios: [] };
    if (train.some((r) => r.diabetes) && test.some((r) => r.diabetes) && train.length >= 20) {
      const fit = fitLogistic(train.map(X), train.map(y));
      const threshold = youdenThreshold(train.map((r) => fit.predict(X(r))), train.map(y));
      const scores = test.map((r) => fit.predict(X(r)));
      const cm = confusion(scores, test.map(y), threshold);
      model = { ...model, metrics: { auc: auc(scores, test.map(y)), accuracy: cm.accuracy, sensitivity: cm.sensitivity, specificity: cm.specificity, threshold }, oddsRatios: features.map((f, j) => ({ feature: f, label: labels[f], value: Math.exp(fit.weights[j]), per: '1 standard deviation' })) };
    }
    return {
      cohortSize: rows.length,
      model,
      correlations: features.map((f) => {
        const { r, p, ci } = correlation(rows.map((x) => x[f]), rows.map(y));
        return { id: `${f}__diabetes`, x: f, y: 'diabetes', label: `${labels[f]} ↔ diabetes`, method: 'point-biserial', n: rows.length, r, p, ci };
      }),
      methodology: ['Logistic regression on standardized features, trained on a seeded 70% split and evaluated on the remaining 30%.'],
      limitations: ['Synthetic demonstration data: not clinically validated.', 'A demonstration model, not a diagnostic tool.'],
    };
  },
  describe(out) {
    const m = out.model?.metrics;
    return m ? [`The risk model separates diabetic from non-diabetic records with an AUC of ${m.auc} on ${out.model.testN} held-out records.`] : [];
  },
});

export const ALGORITHMS = [bmiGlucoseCorrelation, glucoseByAgeGroup, diabetesPrevalence, diabetesRiskModel];
