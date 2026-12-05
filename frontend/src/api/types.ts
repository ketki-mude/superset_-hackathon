// Types for the coordinator and owner-node HTTP contracts.

export type Operation = 'research_discovery' | 'algorithm_view' | 'algorithm_reuse' | 'compute' | 'dataset_access' | 'dataset_download';
export type Mode = 'allow' | 'auto' | 'approval' | 'deny';
export type Decision = 'authorized' | 'approval_required' | 'prohibited';
export type ItemStatus = 'pending' | 'approved' | 'rejected' | 'prohibited' | 'revoked';
export type EventStatus = 'info' | 'success' | 'warning' | 'blocked' | 'pending';

export interface Credential { id: string | null; status: 'verified' | 'unverified'; type: string; issuer: string | null; expires: string | null }
export interface Actor { id: string; kind: 'owner' | 'client'; persona?: string; name: string; title: string; org: string; credential: Credential }

export interface Health {
  ok: boolean;
  libraryVersion: string;
  agent: { mode: 'llm' | 'deterministic'; provider?: string; label: string; model?: string };
  nodes: string[];
  demo: { owner: string; client: string; resource: string; algorithm: string };
}

export interface SchemaAttr { name: string; label: string; type: string; unit?: string | null; description?: string; sensitive: boolean; role: 'identifier' | 'attribute' }
export interface DatasetMeta { id: string; name: string; description: string; recordCount: number; subjectLabel: string; location: { nodeId: string; label: string; region?: string | null }; schema: SchemaAttr[]; identifierPatterns?: string[] }
export interface AlgorithmPublic { id: string; name: string; version: string; description: string; inputs: string[]; outputs: string[]; codeHash: string; parameters?: Record<string, unknown>; outputSchema?: unknown }
export interface Aggregate { attribute: string; label: string; kind: 'numeric' | 'rate' | 'category'; mean?: number; typicalRange?: [number, number]; unit?: string | null; ratePct?: number; categories?: { value: string; sharePct: number | null }[] }
export interface Preview { generatedAt?: string; method?: string; sample: Record<string, string | number | boolean>[]; aggregates: Aggregate[] }
export interface Listing { title: string; summary: string; objectives: string[]; findings: string[]; references: { title: string; venue: string; year: number }[]; keywords: string[]; institution: string }

export interface Rule { mode: Mode; reason?: string; standingPermissionId?: string; description?: string; conditions?: { credential?: string; purposes?: string[] | null } }
export interface Policy {
  id: string;
  version: number;
  updatedAt?: string;
  visibility: 'public' | 'credentialed' | 'private';
  purposes: string[];
  accessDurationDays: number;
  pricing?: { model: 'free' | 'per_computation'; amountUsd: number; currency: string; simulated: boolean };
  algorithmReuse?: { allowed: boolean; attribution: string };
  operations: Record<Operation, Rule>;
  privacy: { minCohortSize: number; differencingGuard: 'warn' | 'block' };
}

export interface ResourceMeta {
  id: string;
  nodeId: string;
  ownerId: string;
  owner: Pick<Actor, 'id' | 'name' | 'title' | 'org' | 'credential'>;
  domain: string;
  status: 'draft' | 'published';
  listing: Listing;
  dataset: DatasetMeta;
  algorithms: AlgorithmPublic[];
  preview: Preview | null;
  policy: Policy;
  publishedAt?: string;
  recordsUploaded?: number;
}

export interface OwnerNodeView {
  owner: Actor;
  node: { nodeId: string; label: string; region: string; signingKeyFingerprint: string; workspace: string };
  coordinator: { connected: boolean; lastPublishedAt: string | null; lastError: string | null };
  datasets: DatasetMeta[];
  resources: ResourceMeta[];
}

export interface Recommendation { suggestion: 'approve' | 'reject' | 'review'; reasons: string[]; summary: string }
export interface RequestItem { id: string; operation: Operation; label: string; target: string | null; targetName: string | null; status: ItemStatus; decidedBy: string | null; reason: string; ref: string | null; decidedAt: string | null; recommendation: Recommendation | null; grantId: string | null; automatic?: boolean }
export interface AccessRequest {
  id: string;
  clientId: string;
  clientName: string;
  clientOrg: string;
  clientCredential: Credential;
  resourceId: string;
  resourceTitle: string;
  ownerId: string;
  purpose: string;
  objective: string;
  durationDays: number;
  runId?: string | null;
  createdAt: string;
  items: RequestItem[];
  status: 'pending_owner' | 'partially_approved' | 'approved' | 'rejected';
  computeAuthorized: boolean;
}
export interface Grant { id: string; clientId: string; resourceId: string; operation: Operation; target: string | null; purpose: string; issuedAt: string; expiresAt: string; status: 'active' | 'revoked'; itemId: string }

export interface TableRow { group: string; col?: string; n: number | null; value: number | null; suppressed?: boolean; suppressionReason?: string }
export interface ResultTable { id: string; title: string; kind: 'bar' | 'matrix'; unit: string; groupLabel: string; colLabel?: string; valueLabel: string; rows: TableRow[] }
export interface Correlation { id: string; x: string; y: string; label: string; method?: string; n: number | null; r: number | null; p: number | string | null; ci?: [number, number] | null }
export interface ModelResult { type: string; features: string[]; trainN: number; testN: number; metrics: { auc: number; accuracy: number; sensitivity: number; specificity: number; threshold: number } | null; oddsRatios: { feature: string; label: string; value: number; per: string }[] }
export interface ComputationResult { cohortSize: number; tables?: ResultTable[]; correlations?: Correlation[]; regression?: { x: string; y: string; n: number; slope: number | null; intercept: number | null; r2: number | null }; model?: ModelResult; methodology: string[]; limitations: string[] }
export interface PrivacyCheck { id: string; name: string; plain: string; result: 'passed' | 'applied' | 'warning' | 'failed'; detail: string }
export interface CheckRow { id?: string; label: string; passed: boolean; detail: string }
export interface ConsentCounts { total: number; eligible: number; missing: number; rejected: number; revoked: number; expired: number; outOfScope: number; snapshotHash: string }

export interface Receipt {
  receiptVersion: string;
  statement: string;
  computationId: string;
  issuedAt: string;
  outcome: string;
  resource: { id: string; title: string | null };
  resourceOwner: { id: string; name: string; organization: string };
  client: { id: string; name: string | null; organization: string | null };
  purpose: string;
  algorithm: { id: string; name?: string; version?: string; codeHash?: string };
  policy: { id: string | null; version: number | null; hash: string | null };
  authorization: { decision: string | null; basis: string | null; reference: string | null; approvalReferences: string[] };
  consent: { validated: boolean; eligible?: number; excluded?: Record<string, number>; snapshotHash?: string };
  execution: { location: string; nodeId: string; recordsProcessed: number; recordsTransferred: number; durationMs: number | null };
  privacyChecks: { id: string; name: string; result: string }[];
  output: { released: boolean; hash?: string; hashAlgorithm?: string; suppressedCells?: number; reason?: string };
  signature: { algorithm: string; signer: string; publicKeyFingerprint: string; publicKeyPem: string; value: string };
}

export interface Job {
  id: string;
  status: 'queued' | 'running' | 'awaiting_approval' | 'completed' | 'blocked' | 'failed';
  stage: string;
  clientId: string;
  client: { id: string; name: string; org: string };
  ownerId: string;
  owner: { id: string; name: string; org: string } | null;
  resourceId: string;
  resourceTitle: string;
  nodeId: string;
  algorithm: { id: string; name?: string; version?: string; codeHash?: string };
  purpose: string;
  cohortFilter: { label: string; conditions: unknown[] } | null;
  requestId: string | null;
  runId: string | null;
  trigger: 'client' | 'agent';
  createdAt: string;
  completedAt?: string;
  execution: { location: string; nodeId: string; recordsTransferred: number; recordsProcessed?: number; durationMs?: number | null };
  authorization?: { decision: Decision; basis: string | null; ref: string | null; reason: string; policyVersion: number; policyHash: string; checks: CheckRow[] };
  consent?: ConsentCounts | null;
  cohort?: { included: number; attributesUsed: string[]; attributesWithheld: string[]; filter: string | null } | null;
  privacyChecks?: PrivacyCheck[];
  ownerChecks?: CheckRow[];
  suppressedCells?: number;
  comparison?: { previousJobId: string; previousIncluded: number; delta: number } | null;
  result?: ComputationResult;
  highlights?: string[];
  outputHash?: string;
  receipt?: Receipt | null;
  receiptVerification?: { valid: boolean; fingerprint?: string; trusted?: boolean | null } | null;
  blockedReason?: string | null;
}

export interface PrivacyReport {
  jobId: string;
  status: Job['status'];
  requested: { operation: Operation; label: string; status: string; reason: string; decidedBy: string | null }[];
  authorized: { operation: Operation; label: string; basis: string | null; reference: string | null } | null;
  owner: Job['owner'];
  client: Job['client'];
  purpose: string;
  consent: ConsentCounts | null;
  cohort: Job['cohort'];
  execution: Job['execution'];
  algorithm: Job['algorithm'];
  policy: { version: number | null; hash: string | null };
  authorizationChecks: CheckRow[];
  ownerChecks: CheckRow[];
  checks: PrivacyCheck[];
  blockedOperations: { at: string; title: string; reason: string; eventId: string }[];
  rawDataTransferred: boolean;
  recordsTransferred: number;
}

export interface ToolCall { id: string; turn: number; name: string; args: Record<string, unknown>; status: 'ok' | 'blocked' | 'pending' | 'warning' | 'error' | 'rejected'; ok: boolean; summary: string; result: unknown; durationMs: number; redactions: number; at: string }
export interface AgentRun {
  id: string;
  clientId: string;
  client: { name: string; org: string };
  objective: string;
  mode: 'llm' | 'deterministic';
  provider: { name: string; label: string; model: string | null };
  status: 'running' | 'waiting_for_approval' | 'completed' | 'failed';
  createdAt: string;
  updatedAt: string;
  turns: { turn: number; durationMs: number; inputTokens: number; outputTokens: number; stopReason: string; toolCalls: string[]; at: string }[];
  toolCalls: ToolCall[];
  usage: { llmCalls: number; inputTokens: number; outputTokens: number };
  requestIds: string[];
  jobIds: string[];
  finalText: string | null;
  error: string | null;
  activeMs: number;
}

export interface AuditEvent {
  id: string;
  seq: number;
  ts: string;
  type: string;
  actor: string;
  status: EventStatus;
  title: string;
  detail: string;
  subject: { jobId?: string; requestId?: string; runId?: string; resourceId?: string };
  data: unknown;
  policy?: { id?: string; version?: number; rule?: string } | null;
  decision?: { outcome: string; basis: string | null; ref: string | null } | null;
  prevHash: string;
  hash: string;
}

export interface EvaluationResult { id: string; category: string; name: string; expected: string; actual: string; passed: boolean; durationMs: number }
export interface EvaluationReport { suite?: string; target?: string; startedAt: string | null; completedAt?: string; total: number; passed: number; failed: number; results: EvaluationResult[]; blockedOperations?: number; legitimateCompleted?: number; limitations?: string[] }

export interface OwnerOverview {
  owner: Actor;
  resources: { id: string; title: string; status: string; policyVersion: number }[];
  requests: AccessRequest[];
  grants: Grant[];
  jobs: Job[];
  stats: { publishedResearch: number; draftResearch: number; requestsReceived: number; pendingRequests: number; approvedItems: number; completedComputations: number; blockedComputations: number; reusingInstitutions: number; recordsAnalysedInPlace: number; simulatedEarningsUsd: number; history: { jobId: string; client: string; organization: string; algorithm: string; resource: string; at: string; records: number }[] };
}

export interface ConsentOverview {
  resourceId: string;
  subjectLabel: string;
  location: DatasetMeta['location'];
  total: number;
  byPurpose: { purpose: string; total: number; eligible: number; missing: number; rejected: number; revoked: number; expired: number; outOfScope: number }[];
  cohorts: { cohort: string; total: number; valid: number }[];
  matching: number;
  records: { subjectId: string; status: string; purposes: string[]; cohort: string | null; expiresAt: string | null; revokedAt: string | null; forPurpose: 'valid' | 'missing' | 'rejected' | 'revoked' | 'expired' | 'out_of_scope' }[];
}

export interface Workspace { runs: AgentRun[]; requests: AccessRequest[]; jobs: Job[]; grants: Grant[] }
export interface Progress { steps: { id: string; label: string; portal: 'owner' | 'client' | 'trust'; number: number; done: boolean }[]; completed: number; total: number; next: string | null }
export interface LibraryReference { package: string; version: string; exports: string[]; trustComputeMethods: string[]; computeNodeMethods: string[]; agentTools: { name: string; description: string }[] }
