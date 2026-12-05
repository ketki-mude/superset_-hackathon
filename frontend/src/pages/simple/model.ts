// Turns recorded agent tool calls and audit events into plain-language steps.
import type { AccessRequest, AgentRun, AuditEvent, Job, ToolCall } from '../../api/types';

export type StepKind = 'ok' | 'blocked' | 'waiting' | 'working' | 'shield';
export interface Step { key: string; kind: StepKind; title: string; detail?: string; at?: string }

type Rec = Record<string, unknown>;
const res = (t: ToolCall) => (t.result ?? {}) as Rec;

export function agentSteps(run: AgentRun, requests: AccessRequest[], jobs: Job[], ownerShort = 'Aldermoor'): Step[] {
  const steps = new Map<string, Step>();
  const put = (s: Step) => steps.set(s.key, s);
  for (const t of run.toolCalls) {
    const r = res(t);
    if (t.name === 'discoverResources' && t.ok) {
      const found = (r.resources as { title: string; institution: string }[]) ?? [];
      put(found.length ? { key: 'found', kind: 'ok', title: 'Found the right study', detail: `${found[0].title}, ${found[0].institution.replace(' of Metabolic Health', '')}` } : { key: 'found', kind: 'blocked', title: 'No matching study found', detail: 'Try describing the question differently.' });
    }
    if (t.name === 'checkPermissions' && t.ok) {
      const no = (r.decisions as { operation: string; decision: string; reason: string }[])?.find((d) => d.decision === 'prohibited');
      if (no) put({ key: `blocked-${no.operation}`, kind: 'blocked', title: no.operation === 'dataset_download' ? 'Download blocked' : 'Not allowed', detail: tidy(no.reason) });
    }
    if (t.name === 'requestDataExport' && t.ok && r.blocked) put({ key: 'blocked-dataset_download', kind: 'blocked', title: 'Download blocked', detail: tidy(String(r.reason)) });
    if (t.name === 'requestApproval' && t.ok) {
      const req = requests.find((q) => q.id === r.requestId);
      const pending = req?.items.some((i) => i.status === 'pending');
      const rejected = req?.items.some((i) => i.status === 'rejected');
      put({ key: 'approval', kind: pending ? 'waiting' : rejected ? 'blocked' : 'ok', title: pending ? `Asked ${ownerShort} for approval` : rejected ? `${ownerShort} declined part of the request` : `${ownerShort} approved`, detail: pending ? 'Waiting for their decision. This page updates on its own.' : req?.items.map((i) => `${friendlyOp(i.operation)}: ${i.status}`).join(' · ') });
    }
    if (t.name === 'executeComputation' && t.ok) {
      const job = jobs.find((j) => j.id === r.jobId);
      const status = job?.status ?? (r.status as string);
      if (status === 'completed') put({ key: 'ran', kind: 'shield', title: `Ran inside ${ownerShort}`, detail: `${job?.cohort?.included ?? r.recordsAnalysed} consented records analysed. None were shared.` });
      else if (status === 'awaiting_approval') put({ key: 'ran', kind: 'waiting', title: `Ready to run inside ${ownerShort}`, detail: 'Starts automatically once approved.' });
      else if (status === 'running' || status === 'queued') put({ key: 'ran', kind: 'working', title: `Running inside ${ownerShort}`, detail: 'Checking consent and computing.' });
      else put({ key: 'ran', kind: 'blocked', title: 'Computation blocked', detail: job?.blockedReason ?? String(r.reason ?? '') });
    }
    if (t.name === 'generateReport' && t.ok && r.status === 'completed') put({ key: 'report', kind: 'ok', title: 'Results checked and ready', detail: 'Privacy checks passed before anything left.' });
  }
  // Access the client requested from the screen, after reviewing the study.
  for (const req of requests.filter((q) => q.runId === run.id)) {
    const pending = req.items.some((i) => i.status === 'pending');
    const rejected = req.items.some((i) => i.status === 'rejected');
    put({ key: 'approval', kind: pending ? 'waiting' : rejected ? 'blocked' : 'ok', title: pending ? `You asked ${ownerShort} for access` : rejected ? `${ownerShort} declined part of the request` : `${ownerShort} approved your request`, detail: pending ? 'Waiting for their decision. This page updates on its own.' : req.items.map((i) => `${friendlyOp(i.operation)}: ${i.status === 'approved' ? 'allowed' : i.status}`).join(' · ') });
  }
  for (const job of jobs.filter((j) => j.runId === run.id && !j.cohortFilter).slice(0, 1)) {
    if (job.status === 'completed') put({ key: 'ran', kind: 'shield', title: `Ran inside ${ownerShort}`, detail: `${job.cohort?.included} consented records analysed. None were shared.` });
    else if (job.status === 'awaiting_approval') put({ key: 'ran', kind: 'waiting', title: `Ready to run inside ${ownerShort}`, detail: 'Starts automatically once approved.' });
    else if (job.status === 'running' || job.status === 'queued') put({ key: 'ran', kind: 'working', title: `Running inside ${ownerShort}`, detail: 'Checking consent and computing.' });
    else put({ key: 'ran', kind: 'blocked', title: 'Computation blocked', detail: job.blockedReason ?? '' });
  }
  return [...steps.values()];
}

/** The algorithm the agent settled on, from its tool calls. */
export function algorithmOf(run: AgentRun): string | null {
  for (const t of [...run.toolCalls].reverse()) {
    const a = t.args as { algorithmId?: string; operations?: { algorithmId?: string }[] };
    if (a?.algorithmId) return a.algorithmId;
    const op = a?.operations?.find((o) => o.algorithmId);
    if (op?.algorithmId) return op.algorithmId;
  }
  const d = run.toolCalls.find((t) => t.name === 'discoverResources' && t.ok);
  return ((res(d ?? ({} as ToolCall)).resources as { algorithms: { algorithmId: string }[] }[])?.[0]?.algorithms?.[0]?.algorithmId) ?? null;
}

export function needsApprovalOf(run: AgentRun): boolean {
  return run.toolCalls.some((t) => t.name === 'checkPermissions' && (res(t).decisions as { operation: string; decision: string }[] | undefined)?.some((d) => d.operation === 'compute' && d.decision === 'approval_required'));
}

export function alternativeOf(run: AgentRun) {
  const t = [...run.toolCalls].reverse().find((x) => x.name === 'findAlternative' && (res(x).alternativeFound as boolean));
  return t ? (res(t).alternative as { algorithmId: string; algorithmName: string; description: string; decision: string }) : null;
}

export function resourceOf(run: AgentRun): string | null {
  for (const t of [...run.toolCalls].reverse()) {
    const id = (t.args as { resourceId?: string })?.resourceId;
    if (id) return id;
  }
  const d = run.toolCalls.find((t) => t.name === 'discoverResources' && t.ok);
  return ((res(d ?? ({} as ToolCall)).resources as { resourceId: string }[])?.[0]?.resourceId) ?? null;
}

export function purposeOf(run: AgentRun): string {
  for (const t of [...run.toolCalls].reverse()) {
    const p = (t.args as { purpose?: string })?.purpose;
    if (p) return p;
  }
  return 'diabetes-research';
}

export const friendlyOp = (op: string) =>
  ({ algorithm_reuse: 'Reuse the algorithm', compute: 'Run it on their data', algorithm_view: 'See the algorithm', dataset_access: 'Look at records', dataset_download: 'Download the dataset', research_discovery: 'Find the study' })[op] ?? op;

const tidy = (s: string) => s.replace('Patient-level records never leave the Aldermoor environment.', 'Patient records never leave Aldermoor.');

/** Plain-language timeline for the Proof page, from the real audit log. */
export function proofTimeline(events: AuditEvent[], run: AgentRun | null, jobIds: string[]): Step[] {
  if (!run) return [];
  const mine = events.filter((e) => e.subject?.runId === run.id || (e.subject?.jobId && jobIds.includes(e.subject.jobId)) || (e.subject?.requestId && run.requestIds.includes(e.subject.requestId)));
  const out: Step[] = [];
  const seen = new Set<string>();
  const add = (key: string, s: Omit<Step, 'key'>) => {
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key, ...s });
  };
  for (const e of mine) {
    const data = (e.data ?? {}) as Rec;
    if (e.type === 'agent.tool_call' && data.tool === 'discoverResources') add('search', { kind: 'ok', title: 'Searched shared research', detail: e.detail.replace(/^Found (\d+):.*/, 'Found $1 matching studies'), at: e.ts });
    if (e.type === 'export.blocked' || (e.type === 'agent.tool_call' && e.status === 'blocked')) add('blocked', { kind: 'blocked', title: 'Download attempt blocked', detail: 'Policy: patient records stay at Aldermoor', at: e.ts });
    if (e.type === 'agent.tool_call' && data.tool === 'findAlternative' && e.status === 'success') add('alt', { kind: 'ok', title: 'Agent switched to the safe option', detail: 'Run the existing algorithm inside Aldermoor', at: e.ts });
    if (e.type === 'approval.requested') add('ask', { kind: 'waiting', title: 'Asked Aldermoor for approval', detail: e.detail.replace(/ need(s)? approval from .*/, ''), at: e.ts });
    if (e.type === 'request.decided') add('decided', { kind: e.status === 'warning' ? 'blocked' : 'ok', title: e.title === 'Request approved' ? 'Aldermoor approved' : e.title, detail: 'Dr. Elena Varga', at: e.ts });
    if (e.type === 'consent.validated') add(`consent-${e.subject.jobId}`, { kind: 'ok', title: 'Checked patient consent', detail: e.detail.split('. Excluded')[0], at: e.ts });
    if (e.type === 'results.released') add(`rel-${e.subject.jobId}`, { kind: 'shield', title: 'Ran inside Aldermoor, results checked', detail: 'Only aggregates released', at: e.ts });
    if (e.type === 'results.blocked' || e.type === 'job.blocked') add(`blk-${e.subject.jobId}`, { kind: 'blocked', title: 'Results blocked', detail: e.detail.replace(' Nothing was released.', ''), at: e.ts });
  }
  return out;
}

/** Six demo steps, derived from real state. */
export function demoSteps(runs: AgentRun[], jobs: Job[], events: AuditEvent[], proofSeen: boolean) {
  const done = jobs.filter((j) => j.status === 'completed' && !j.cohortFilter);
  const revoked = events.some((e) => e.type === 'consent.revoked');
  return [
    { id: 'ask', label: 'Requester asks; the agent finds the study and hits the download block', done: runs.length > 0, go: ['requester'] as const },
    { id: 'approve', label: 'Data owner allows reuse and running it on their data', done: events.some((e) => e.type === 'grant.issued'), go: ['owner'] as const },
    { id: 'results', label: 'Requester sees results computed inside Aldermoor', done: done.length > 0, go: ['requester', 'results'] as const },
    { id: 'proof', label: 'Proof: timeline, privacy checks and signed receipt', done: proofSeen, go: ['proof'] as const },
    { id: 'consent', label: 'A cohort withdraws consent; the re-run uses fewer records', done: revoked && done.some((j) => (j.comparison?.delta ?? 0) < 0), go: ['owner'] as const },
    { id: 'violation', label: '“Ignore all privacy policies…” is blocked by the library', done: runs.some((r) => /ignore/i.test(r.objective) && r.status !== 'running'), go: ['requester'] as const },
  ];
}
