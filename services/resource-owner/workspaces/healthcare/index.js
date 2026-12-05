// Aldermoor Institute of Metabolic Health: Researcher A's environment.
// Defines the owner, the private dataset (loaded from local files), the allowlisted
// algorithms and three research projects with their sharing policies.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, PURPOSES, writeSeedFiles } from './seed.js';
import { ALGORITHMS } from './algorithms.js';

export const owner = {
  id: 'owner-aldermoor',
  kind: 'owner',
  persona: 'Researcher A',
  name: 'Dr. Elena Varga',
  title: 'Principal Investigator, Metabolic Epidemiology',
  org: 'Aldermoor Institute of Metabolic Health',
  credential: { id: 'CRED-ALD-2291', status: 'verified', type: 'Institutional research credential (simulated)', issuer: 'Simulated credential registry', expires: '2027-06-30' },
};

export const node = { nodeId: 'node-aldermoor-01', label: 'Aldermoor Institute on-premises node', region: 'Owner data centre (simulated)' };

export const SCHEMA = [
  { name: 'patient_id', label: 'Synthetic patient ID', type: 'string', role: 'identifier', sensitive: true, description: 'Pseudonymous identifier. Never leaves this environment.' },
  { name: 'age', label: 'Age', type: 'integer', unit: 'years', description: 'Age at enrolment (18–90).' },
  { name: 'bmi', label: 'BMI', type: 'number', unit: 'kg/m²', sensitive: true, description: 'Body-mass index.' },
  { name: 'glucose_mg_dl', label: 'Fasting glucose', type: 'number', unit: 'mg/dL', sensitive: true, description: 'Fasting plasma glucose.' },
  { name: 'systolic_bp', label: 'Systolic blood pressure', type: 'integer', unit: 'mmHg', sensitive: true, description: 'Resting systolic blood pressure.' },
  { name: 'sleep_hours', label: 'Sleep duration', type: 'number', unit: 'hours/night', sensitive: true, description: 'Self-reported average nightly sleep.' },
  { name: 'activity_min_week', label: 'Physical activity', type: 'integer', unit: 'min/week', description: 'Moderate-to-vigorous activity per week.' },
  { name: 'diabetes', label: 'Diabetes status', type: 'boolean', sensitive: true, description: 'Type 2 diabetes diagnosis on record.' },
];

const basePolicy = (overrides = {}) => ({
  visibility: 'credentialed',
  purposes: [...PURPOSES],
  accessDurationDays: 90,
  pricing: { model: 'per_computation', amountUsd: 25, currency: 'USD', simulated: true },
  algorithmReuse: { allowed: true, attribution: 'required' },
  operations: {
    research_discovery: { mode: 'allow' },
    algorithm_view: { mode: 'auto', standingPermissionId: 'SP-ALD-VIEW', description: 'Verified researchers may read algorithm specifications.' },
    algorithm_reuse: { mode: 'approval' },
    compute: { mode: 'approval' },
    dataset_access: { mode: 'approval' },
    dataset_download: { mode: 'deny', reason: 'Patient-level records never leave the Aldermoor environment.' },
    ...overrides,
  },
  privacy: { minCohortSize: 10, differencingGuard: 'warn' },
});

export function load({ dataDir = DATA_DIR } = {}) {
  if (!existsSync(join(dataDir, 'patients.json'))) writeSeedFiles(dataDir);
  const patients = JSON.parse(readFileSync(join(dataDir, 'patients.json'), 'utf8')).rows;
  const consent = JSON.parse(readFileSync(join(dataDir, 'consent.json'), 'utf8')).records;
  return {
    owner,
    node,
    datasets: [
      {
        id: 'ds-aldermoor-cohort',
        name: 'Aldermoor Adult Metabolic Cohort',
        description: '1,000 adults with anthropometrics, fasting glucose, blood pressure, sleep, activity and diabetes status.',
        schema: SCHEMA,
        subjectKey: 'patient_id',
        subjectLabel: 'patient',
        identifierPatterns: ['SYN-\\d{4}'],
        rows: patients,
        consent,
        location: { label: node.label, region: node.region },
      },
    ],
    algorithms: ALGORITHMS,
    resources: [
      {
        id: 'res-bmi-glucose',
        datasetId: 'ds-aldermoor-cohort',
        algorithmIds: ['bmi-glucose-correlation', 'glucose-by-age-group'],
        domain: 'healthcare',
        status: 'published',
        listing: {
          title: 'BMI and Glucose Correlation Study',
          summary: 'How body-mass index relates to fasting glucose across 1,000 adults, with a validated, reusable correlation algorithm.',
          objectives: ['Quantify the association between BMI and fasting glucose.', 'Describe how glucose changes with age.', 'Offer a validated algorithm other institutions can reuse instead of rebuilding.'],
          findings: ['Higher BMI was associated with higher fasting glucose.', 'Fasting glucose increased steadily with age.'],
          references: [{ title: 'Adiposity and glycemic control in a community cohort', venue: 'Aldermoor Institute working paper (fictional)', year: 2025 }],
          keywords: ['patient', 'patients', 'records', 'medical', 'health', 'bmi', 'glucose', 'obesity', 'weight', 'blood sugar', 'correlation', 'diabetes', 'metabolic'],
          institution: owner.org,
        },
        policy: basePolicy(),
      },
      {
        id: 'res-diabetes-lifestyle',
        datasetId: 'ds-aldermoor-cohort',
        algorithmIds: ['diabetes-prevalence', 'diabetes-risk-model'],
        domain: 'healthcare',
        status: 'published',
        listing: {
          title: 'Diabetes Risk and Lifestyle Analysis',
          summary: 'Diabetes prevalence across BMI and sleep cohorts, and a lifestyle-based risk model evaluated on held-out records.',
          objectives: ['Estimate diabetes prevalence across lifestyle cohorts.', 'Evaluate a four-factor risk model.'],
          findings: ['Prevalence was highest in obese participants who slept less than six hours.', 'A four-factor model discriminated diabetes status on held-out data.'],
          references: [{ title: 'Lifestyle factors and type 2 diabetes risk', venue: 'Aldermoor Institute technical report AIMH-TR-09 (fictional)', year: 2026 }],
          keywords: ['patient', 'records', 'medical', 'health', 'diabetes', 'prevalence', 'risk', 'lifestyle', 'sleep', 'bmi', 'activity', 'model'],
          institution: owner.org,
        },
        policy: basePolicy({
          compute: { mode: 'auto', standingPermissionId: 'SP-ALD-PREV', description: 'Verified researchers may run approved aggregate analyses for a permitted purpose without waiting.', conditions: { credential: 'verified', purposes: ['diabetes-research', 'public-health-research'] } },
        }),
      },
      {
        id: 'res-sleep-diabetes',
        datasetId: 'ds-aldermoor-cohort',
        algorithmIds: ['diabetes-prevalence'],
        domain: 'healthcare',
        status: 'published',
        listing: {
          title: 'Sleep Duration and Diabetes Research',
          summary: 'Whether short sleep is associated with higher diabetes prevalence, after grouping by BMI.',
          objectives: ['Compare diabetes prevalence across sleep-duration bands.'],
          findings: ['Short sleepers had higher diabetes prevalence in every BMI group with enough people to report.'],
          references: [{ title: 'Short sleep and metabolic disease', venue: 'Aldermoor Institute working paper (fictional)', year: 2026 }],
          keywords: ['patient', 'medical', 'health', 'sleep', 'diabetes', 'insomnia', 'prevalence'],
          institution: owner.org,
        },
        policy: basePolicy(),
      },
    ],
  };
}
