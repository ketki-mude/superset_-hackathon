// Seeded synthetic data for the healthcare demonstration. Every person is fictional.
// Same seed, same files: computations are reproducible on any machine.
//
//   node services/resource-owner/workspaces/healthcare/seed.js   (writes private-data/*.json)
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mulberry32, normal, clamp } from '@trustcompute/core';

const here = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = join(here, 'private-data');
export const HEALTH_SEED = 20261204;
export const PURPOSES = ['diabetes-research', 'public-health-research', 'methods-validation'];
export const COHORTS = ['Main clinic cohort', 'Sleep sub-study', 'Community outreach'];

const r1 = (x) => Math.round(x * 10) / 10;
const sigmoid = (z) => 1 / (1 + Math.exp(-z));

export function generatePatients(n = 1000, seed = HEALTH_SEED) {
  const rng = mulberry32(seed);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const age = Math.round(clamp(normal(rng, 52, 15), 18, 90));
    const activity = Math.round(clamp(Math.exp(normal(rng, Math.log(140), 0.65)), 0, 900));
    const sleep = r1(clamp(normal(rng, 6.9, 1.1), 3.5, 10.5));
    const bmi = r1(clamp(normal(rng, 27.6 + 0.03 * (age - 50) - 0.006 * (activity - 140) - 0.45 * (sleep - 7), 4.6), 16, 52));
    const risk = sigmoid(-2.35 + 0.13 * (bmi - 27) + 0.04 * (age - 50) - 0.42 * (sleep - 7) - 0.004 * (activity - 140));
    const dysregulated = rng() < risk;
    let glucose = 88 + 0.9 * (bmi - 27) + 0.22 * (age - 50) - 2.2 * (sleep - 7) - 0.012 * (activity - 140) + normal(rng, 0, 9);
    if (dysregulated) glucose += 38 + normal(rng, 0, 16);
    glucose = r1(clamp(glucose, 62, 320));
    const diabetes = glucose >= 126 || (dysregulated && glucose >= 112 && rng() < 0.55);
    const systolic = Math.round(clamp(normal(rng, 100 + 0.42 * age + 0.75 * (bmi - 25), 12), 88, 200));
    rows.push({ patient_id: `SYN-${String(i + 1).padStart(4, '0')}`, age, bmi, glucose_mg_dl: glucose, systolic_bp: systolic, sleep_hours: sleep, activity_min_week: activity, diabetes });
  }
  return rows;
}

/** A separate consent registry: purposes, status, expiry, revocation and enrollment cohort. */
export function generateConsent(rows, seed = HEALTH_SEED + 1) {
  const rng = mulberry32(seed);
  return rows.map((row) => {
    const c = rng();
    const cohort = c < 0.7 ? COHORTS[0] : c < 0.88 ? COHORTS[1] : COHORTS[2];
    const u = rng();
    const base = { subjectId: row.patient_id, cohort, synthetic: true };
    if (u < 0.84) {
      const limited = rng() < 0.07;
      const expired = rng() < 0.035;
      return { ...base, status: 'granted', purposes: limited ? ['public-health-research'] : [...PURPOSES], grantedAt: '2025-09-01T09:00:00.000Z', expiresAt: expired ? '2026-06-30T00:00:00.000Z' : '2028-09-01T00:00:00.000Z', revokedAt: null, document: 'Electronic consent form v3 (synthetic)' };
    }
    if (u < 0.88) return { ...base, status: 'rejected', purposes: [], grantedAt: null, expiresAt: null, revokedAt: null, document: 'Declined at enrolment (synthetic)' };
    if (u < 0.94) return { ...base, status: 'missing', purposes: [], grantedAt: null, expiresAt: null, revokedAt: null, document: null };
    return { ...base, status: 'revoked', purposes: [], grantedAt: '2025-09-01T09:00:00.000Z', expiresAt: null, revokedAt: '2026-03-15T14:30:00.000Z', document: 'Withdrawal request (synthetic)' };
  });
}

export function writeSeedFiles(dir = DATA_DIR) {
  mkdirSync(dir, { recursive: true });
  const patients = generatePatients();
  const consent = generateConsent(patients);
  writeFileSync(join(dir, 'patients.json'), JSON.stringify({ synthetic: true, seed: HEALTH_SEED, note: 'Fictional patients for demonstration only.', rows: patients }, null, 0));
  writeFileSync(join(dir, 'consent.json'), JSON.stringify({ synthetic: true, seed: HEALTH_SEED + 1, note: 'Fictional consent records for demonstration only.', records: consent }, null, 0));
  return { patients: patients.length, consent: consent.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Wrote synthetic healthcare data:', writeSeedFiles());
}
