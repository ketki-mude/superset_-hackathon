import type { ItemStatus, Mode, Operation, Decision } from '../api/types';

export const num = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? '–' : n.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 }));
export const time = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–');
export const dateTime = (iso?: string | null) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '–');
export const date = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString([], { dateStyle: 'medium' }) : '–');
export const shortHash = (h?: string | null, n = 12) => (h ? h.replace('sha256:', '').slice(0, n) : '–');
export const initials = (name: string) => name.replace(/^(Dr\.|Prof\.)\s*/i, '').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();

export const purposeLabel = (p: string) =>
  ({
    'diabetes-research': 'Diabetes research',
    'public-health-research': 'Public health research',
    'methods-validation': 'Methods validation',
    'fraud-analytics': 'Fraud analytics',
    'financial-crime-research': 'Financial crime research',
    'commercial-research': 'Commercial research',
    marketing: 'Marketing',
  })[p] ?? p;

export const OPERATION_COPY: Record<Operation, { label: string; plain: string }> = {
  research_discovery: { label: 'Research discovery', plain: 'Find and read the research description.' },
  algorithm_view: { label: 'Algorithm viewing', plain: 'See the full algorithm specification.' },
  algorithm_reuse: { label: 'Algorithm reuse', plain: 'Reuse the algorithm in your own environment, with attribution.' },
  compute: { label: 'Local computation', plain: 'Run an approved algorithm where the data lives; receive validated aggregates.' },
  dataset_access: { label: 'Approved data access', plain: 'Query individual records inside the owner’s environment.' },
  dataset_download: { label: 'Dataset download', plain: 'Copy the raw dataset out of the owner’s environment.' },
};

export const MODE_COPY: Record<Mode, { label: string; plain: string }> = {
  allow: { label: 'Allowed', plain: 'Anyone who can see the research can do this.' },
  auto: { label: 'Automatic', plain: 'Approved without you when conditions are met (standing permission).' },
  approval: { label: 'Approval required', plain: 'You decide on each request.' },
  deny: { label: 'Prohibited', plain: 'Always refused.' },
};

export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info' | 'pending' | 'brand' | 'client';

export const DECISION_COPY: Record<Decision, { label: string; tone: Tone }> = {
  authorized: { label: 'Authorized', tone: 'good' },
  approval_required: { label: 'Approval required', tone: 'pending' },
  prohibited: { label: 'Prohibited', tone: 'bad' },
};

export const ITEM_STATUS_COPY: Record<ItemStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Waiting for owner', tone: 'pending' },
  approved: { label: 'Approved', tone: 'good' },
  rejected: { label: 'Rejected', tone: 'bad' },
  prohibited: { label: 'Prohibited', tone: 'bad' },
  revoked: { label: 'Revoked', tone: 'warn' },
};

export const ACTOR_LABEL = (actor: string, names: Record<string, string>) =>
  names[actor] ??
  ({ agent: 'Research agent', 'policy-engine': 'Policy engine', 'privacy-guard': 'Privacy guard', evaluator: 'Evaluator', coordinator: 'Coordinator', 'node-aldermoor-01': 'Aldermoor owner node', 'node-ledgerline-01': 'Ledgerline owner node' } as Record<string, string>)[actor] ??
  actor;

export function downloadText(filename: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
