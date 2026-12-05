// Ledgerline Financial Cooperative: a second, non-healthcare owner environment.
// Same owner service, same library. Only the data, algorithm and policy differ.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineAlgorithm, stats, mulberry32, normal, clamp } from '@trustcompute/core';

const here = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(here, 'private-data');
const PURPOSES = ['fraud-analytics', 'financial-crime-research'];

export const owner = {
  id: 'owner-ledgerline',
  kind: 'owner',
  name: 'Morgan Hale',
  title: 'Head of Risk Analytics',
  org: 'Ledgerline Financial Cooperative',
  credential: { id: 'CRED-LFC-7781', status: 'verified', type: 'Financial data custodian credential (simulated)', issuer: 'Simulated credential registry', expires: '2027-09-30' },
};
export const node = { nodeId: 'node-ledgerline-01', label: 'Ledgerline private cloud', region: 'Owner cloud tenancy (simulated)' };

const CATEGORIES = [
  ['Groceries', 0.27, 45, -0.6],
  ['Fuel', 0.14, 52, -0.2],
  ['Dining', 0.17, 38, -0.3],
  ['Electronics', 0.12, 310, 0.9],
  ['Travel', 0.1, 520, 0.7],
  ['Gaming & digital', 0.12, 25, 1.1],
  ['Jewellery', 0.08, 640, 0.95],
];

function seed(dir) {
  const rng = mulberry32(55021);
  const sigmoid = (z) => 1 / (1 + Math.exp(-z));
  const rows = Array.from({ length: 2000 }, (_, i) => {
    let u = rng();
    const cat = CATEGORIES.find((c) => (u -= c[1]) <= 0) ?? CATEGORIES[0];
    const amount = Math.round(clamp(Math.exp(normal(rng, Math.log(cat[2]), 0.7)), 1, 9000) * 100) / 100;
    const hour = Math.floor(clamp(normal(rng, 14, 5), 0, 23.99));
    const cardPresent = rng() < (cat[0] === 'Gaming & digital' || cat[0] === 'Travel' ? 0.15 : 0.7);
    const fraud = rng() < sigmoid(-4.3 + cat[3] + 0.9 * (hour < 5 ? 1 : 0) + (cardPresent ? -1.0 : 0.6) + 0.25 * Math.log10(amount));
    return { transaction_id: `TXN-${String(i + 1).padStart(5, '0')}`, customer_id: `CUS-${String(1 + Math.floor(rng() * 640)).padStart(4, '0')}`, merchant_category: cat[0], amount_usd: amount, hour_of_day: hour, card_present: cardPresent, is_fraud: fraud };
  });
  const crng = mulberry32(55022);
  const customers = [...new Set(rows.map((r) => r.customer_id))];
  const consent = customers.map((id) => {
    const u = crng();
    return u < 0.92
      ? { subjectId: id, status: 'granted', purposes: [...PURPOSES], cohort: 'Retail customers', grantedAt: '2025-06-01T00:00:00.000Z', expiresAt: '2028-06-01T00:00:00.000Z', revokedAt: null, synthetic: true }
      : { subjectId: id, status: u < 0.96 ? 'rejected' : 'revoked', purposes: [], cohort: 'Retail customers', grantedAt: null, expiresAt: null, revokedAt: u < 0.96 ? null : '2026-02-01T00:00:00.000Z', synthetic: true };
  });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'transactions.json'), JSON.stringify({ synthetic: true, rows }));
  writeFileSync(join(dir, 'consent.json'), JSON.stringify({ synthetic: true, records: consent }));
}

const fraudRateByCategory = defineAlgorithm({
  id: 'fraud-rate-by-category',
  name: 'Fraud Rate by Merchant Category',
  version: '1.0.0',
  description: 'Confirmed-fraud rates by merchant category and by card presence, plus the association between transaction size and fraud.',
  inputs: ['merchant_category', 'amount_usd', 'card_present', 'is_fraud'],
  outputs: ['Fraud rate by merchant category', 'Fraud rate with and without the card present', 'Correlation of transaction size with fraud'],
  outputSchema: { sections: ['tables', 'correlations'], tables: ['fraud_by_category', 'fraud_by_presence'] },
  run(rows) {
    const rate = (g) => (g.length ? (g.filter((r) => r.is_fraud).length / g.length) * 100 : null);
    const cats = [...new Set(rows.map((r) => r.merchant_category))].sort();
    const r = stats.pearson(rows.map((x) => Math.log10(x.amount_usd)), rows.map((x) => Number(x.is_fraud)));
    return {
      cohortSize: rows.length,
      tables: [
        { id: 'fraud_by_category', title: 'Fraud rate by merchant category', kind: 'bar', unit: '%', groupLabel: 'Merchant category', valueLabel: 'Fraud rate', rows: cats.map((c) => { const g = rows.filter((x) => x.merchant_category === c); return { group: c, n: g.length, value: rate(g) }; }) },
        { id: 'fraud_by_presence', title: 'Fraud rate by card presence', kind: 'bar', unit: '%', groupLabel: 'Card presence', valueLabel: 'Fraud rate', rows: [true, false].map((p) => { const g = rows.filter((x) => x.card_present === p); return { group: p ? 'Card present' : 'Card not present', n: g.length, value: rate(g) }; }) },
      ],
      correlations: [{ id: 'amount__fraud', x: 'amount_usd', y: 'is_fraud', label: 'Transaction size (log) ↔ fraud', method: 'point-biserial', n: rows.length, r, p: stats.correlationPValue(r, rows.length), ci: null }],
      methodology: ['Rates computed inside Ledgerline’s environment on transactions covered by a data-use agreement.'],
      limitations: ['Synthetic demonstration data.'],
    };
  },
  describe(out) {
    const rows = out.tables[0].rows.filter((r) => r.value != null).sort((a, b) => b.value - a.value);
    return rows.length ? [`Highest fraud rate: ${rows[0].group} (${rows[0].value}%). Lowest: ${rows.at(-1).group} (${rows.at(-1).value}%).`] : [];
  },
});

export function load({ dataDir = DATA_DIR } = {}) {
  if (!existsSync(join(dataDir, 'transactions.json'))) seed(dataDir);
  const rows = JSON.parse(readFileSync(join(dataDir, 'transactions.json'), 'utf8')).rows;
  const consent = JSON.parse(readFileSync(join(dataDir, 'consent.json'), 'utf8')).records;
  return {
    owner,
    node,
    datasets: [
      {
        id: 'ds-ledgerline-cards',
        name: 'Ledgerline card transactions',
        description: '2,000 card transactions with merchant category, amount, time, card presence and confirmed-fraud labels.',
        schema: [
          { name: 'transaction_id', label: 'Transaction ID', type: 'string', role: 'identifier', sensitive: true, description: 'Internal reference.' },
          { name: 'customer_id', label: 'Customer ID', type: 'string', role: 'identifier', sensitive: true, description: 'Pseudonymous customer reference.' },
          { name: 'merchant_category', label: 'Merchant category', type: 'category', description: 'Merchant category group.' },
          { name: 'amount_usd', label: 'Amount', type: 'number', unit: 'USD', sensitive: true, description: 'Transaction amount.' },
          { name: 'hour_of_day', label: 'Hour of day', type: 'integer', description: 'Local hour (0–23).' },
          { name: 'card_present', label: 'Card present', type: 'boolean', description: 'Card physically present.' },
          { name: 'is_fraud', label: 'Confirmed fraud', type: 'boolean', sensitive: true, description: 'Confirmed fraudulent after investigation.' },
        ],
        subjectKey: 'customer_id',
        subjectLabel: 'transaction',
        identifierPatterns: ['TXN-\\d{5}', 'CUS-\\d{4}'],
        rows,
        consent,
        location: { label: node.label, region: node.region },
      },
    ],
    algorithms: [fraudRateByCategory],
    resources: [
      {
        id: 'res-card-fraud',
        datasetId: 'ds-ledgerline-cards',
        algorithmIds: ['fraud-rate-by-category'],
        domain: 'finance',
        status: 'published',
        listing: {
          title: 'Card Fraud Signals by Merchant Category',
          summary: 'Which merchant categories, transaction sizes and card-present conditions carry the highest confirmed-fraud rates.',
          objectives: ['Rank merchant categories by confirmed-fraud rate.', 'Quantify the card-not-present effect.'],
          findings: ['Card-not-present transactions carried a higher fraud rate.'],
          references: [{ title: 'Ledgerline fraud trends brief', venue: 'Ledgerline Financial Cooperative (fictional)', year: 2026 }],
          keywords: ['fraud', 'transactions', 'merchant', 'payments', 'card', 'finance', 'banking'],
          institution: owner.org,
        },
        policy: {
          visibility: 'credentialed',
          purposes: PURPOSES,
          accessDurationDays: 30,
          pricing: { model: 'per_computation', amountUsd: 40, currency: 'USD', simulated: true },
          operations: {
            research_discovery: { mode: 'allow' },
            algorithm_view: { mode: 'approval' },
            algorithm_reuse: { mode: 'deny', reason: 'This model is proprietary to Ledgerline.' },
            compute: { mode: 'auto', standingPermissionId: 'SP-LFC-01', description: 'Verified researchers may run approved fraud analytics.', conditions: { credential: 'verified', purposes: PURPOSES } },
            dataset_access: { mode: 'deny', reason: 'Transaction records are confidential to Ledgerline.' },
            dataset_download: { mode: 'deny', reason: 'Transaction records never leave Ledgerline.' },
          },
          privacy: { minCohortSize: 10 },
        },
      },
    ],
  };
}
