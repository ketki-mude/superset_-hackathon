// The only module that talks to the services. Sessions are demo identities issued
// and validated server-side; the browser never holds API keys or node secrets.
import type { AccessRequest, Actor, AgentRun, AuditEvent, ConsentOverview, EvaluationReport, Grant, Health, Job, LibraryReference, OwnerNodeView, OwnerOverview, Policy, Preview, PrivacyReport, Progress, Receipt, ResourceMeta, Workspace } from './types';

export const API = '/api';
export const OWNER_API = '/owner-api';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, url: string, { token, body }: { token?: string | null; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'The TrustCompute services are not reachable.');
  }
  const data = (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new ApiError(res.status, (data as { error?: { message: string } })?.error?.message ?? `Request failed (${res.status})`);
  return data as T;
}

export interface Sessions { owner: string; client: string; ownerConsole: string }
let sessions: Sessions | null = null;
export const setSessions = (s: Sessions) => (sessions = s);
const tok = (who: keyof Sessions) => sessions?.[who] ?? null;

const q = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString();
  return s ? `?${s}` : '';
};

export const api = {
  health: () => request<Health>('GET', `${API}/health`),
  actors: () => request<{ actors: Actor[]; demo: Health['demo'] }>('GET', `${API}/actors`),
  session: (actorId: string) => request<{ token: string }>('POST', `${API}/session`, { body: { actorId } }),
  ownerConsoleSession: (ownerId: string) => request<{ token: string }>('POST', `${OWNER_API}/owner/session`, { body: { ownerId } }),
  reset: () => request<{ ok: boolean }>('POST', `${API}/demo/reset`),
  progress: () => request<Progress>('GET', `${API}/demo/progress`),
  markProgress: (step: 'trust' | 'receipt') => request<Progress>('POST', `${API}/demo/progress/${step}`),

  audit: (params: { jobId?: string; runId?: string; limit?: number } = {}) => request<{ events: AuditEvent[] }>('GET', `${API}/audit${q(params)}`, { token: tok('client') }),
  verifyAudit: () => request<{ valid: boolean; count: number; headHash?: string; brokenAt?: string }>('GET', `${API}/audit/verify`, { token: tok('client') }),
  streamUrl: (since: number) => `${API}/audit/stream${q({ since, token: tok('client') ?? undefined })}`,

  owner: {
    node: () => request<OwnerNodeView>('GET', `${OWNER_API}/owner/node`, { token: tok('ownerConsole') }),
    publish: (resourceId: string, listing?: Partial<ResourceMeta['listing']>) => request<ResourceMeta>('POST', `${OWNER_API}/owner/resources/${resourceId}/publish`, { token: tok('ownerConsole'), body: { listing } }),
    preview: (resourceId: string) => request<Preview>('POST', `${OWNER_API}/owner/resources/${resourceId}/preview`, { token: tok('ownerConsole'), body: {} }),
    updatePolicy: (resourceId: string, patch: Partial<Policy>) => request<Policy>('PUT', `${OWNER_API}/owner/resources/${resourceId}/policy`, { token: tok('ownerConsole'), body: patch }),
    consent: (resourceId: string, params: { purpose?: string; status?: string; cohort?: string; q?: string; limit?: number; offset?: number }) => request<ConsentOverview>('GET', `${OWNER_API}/owner/resources/${resourceId}/consent${q(params)}`, { token: tok('ownerConsole') }),
    revokeConsent: (resourceId: string, body: { cohort?: string; subjectIds?: string[] }) => request<{ changed: number }>('POST', `${OWNER_API}/owner/resources/${resourceId}/consent/revoke`, { token: tok('ownerConsole'), body }),
    overview: () => request<OwnerOverview>('GET', `${API}/owner/overview`, { token: tok('owner') }),
    decide: (requestId: string, decisions: { operation: string; decision: 'approve' | 'reject' }[]) => request<{ request: AccessRequest }>('PATCH', `${API}/requests/${requestId}`, { token: tok('owner'), body: { decisions } }),
    revokeGrant: (grantId: string) => request<Grant>('POST', `${API}/grants/${grantId}/revoke`, { token: tok('owner'), body: {} }),
  },

  client: {
    workspace: () => request<Workspace>('GET', `${API}/workspace`, { token: tok('client') }),
    resource: (id: string) => request<ResourceMeta>('GET', `${API}/resources/${id}`, { token: tok('client') }),
    startAgent: (objective: string, mode?: 'deterministic') => request<AgentRun>('POST', `${API}/agent`, { token: tok('client'), body: { objective, mode } }),
    run: (id: string) => request<AgentRun>('GET', `${API}/agent/runs/${id}`, { token: tok('client') }),
    rerun: (jobId: string, cohortFilter?: Job['cohortFilter']) => request<Job>('POST', `${API}/compute`, { token: tok('client'), body: { jobId, cohortFilter } }),
    requestAccess: (body: { resourceId: string; purpose: string; objective: string; runId?: string; items: { operation: string; algorithmId?: string }[] }) => request<AccessRequest>('POST', `${API}/requests`, { token: tok('client'), body }),
    compute: (body: { resourceId: string; algorithmId: string; purpose: string; runId?: string }) => request<Job>('POST', `${API}/compute`, { token: tok('client'), body }),
    requestExport: (resourceId: string, purpose: string) => request<{ blocked: boolean; decision: { decision: string; reason: string }; alternative: { description: string } | null }>('POST', `${API}/exports`, { token: tok('client'), body: { resourceId, purpose } }),
  },

  trust: {
    jobs: () => request<{ jobs: Job[] }>('GET', `${API}/jobs`, { token: tok('client') }),
    report: (jobId: string) => request<{ job: Job; privacy: PrivacyReport; receipt: Receipt | null; run: AgentRun | null }>('GET', `${API}/reports/${jobId}`, { token: tok('client') }),
    downloadUrl: (jobId: string, format: 'md' | 'json') => `${API}/reports/${jobId}/download${q({ format, token: tok('client') ?? undefined })}`,
    verifyReceipt: (receipt: Receipt) => request<{ valid: boolean; trusted?: boolean | null; fingerprint?: string }>('POST', `${API}/receipts/verify`, { body: { receipt } }),
    runs: () => request<{ runs: AgentRun[] }>('GET', `${API}/agent/runs`, { token: tok('client') }),
    evaluations: () => request<EvaluationReport>('GET', `${API}/evaluations`, { token: tok('client') }),
    runEvaluations: () => request<EvaluationReport>('POST', `${API}/evaluations/run`, { token: tok('client'), body: {} }),
  },

  developer: { reference: () => request<LibraryReference>('GET', `${API}/developer/reference`) },
};
