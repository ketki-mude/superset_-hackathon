# TrustCompute

**Bring computation to data, not data to computation.**

super{set} Hackathon · Track 2: Reliability in Privacy Agents

🎬 **[Watch the 2-minute demo video](https://drive.google.com/drive/folders/1FdosmIfyAlcezWwdK1lbIQOG7q1gDEgm?usp=sharing)**

✅ **18/18 reliability tests passed** (`npm run eval`, see [Reliability evaluations](#reliability-evaluations))

---

## Problem statement

Hospitals, banks and research labs hold valuable private data and proven algorithms, but almost nobody else can use them:

- **Privacy.** Patient records and consent rules cannot leave the organization that holds them.
- **Ownership.** Datasets and algorithms take years to build and are protected work.
- **Duplicated effort.** Researchers rebuild methods that already exist, because they cannot find or reuse them.
- **Untrusted AI agents.** Nobody will give an autonomous AI agent raw patient records.

So the same questions get answered again and again, slowly, or not at all.

## Solution

TrustCompute is a reusable JavaScript library that **moves approved computation to the data** instead of moving data to the people who need answers.

1. The data owner publishes a **description** of their research and algorithms. The data itself is never uploaded.
2. A client describes a research question in plain language. An **AI agent** finds matching research and existing algorithms.
3. If the agent asks for something that is not allowed (for example, downloading patient records), the library **blocks it and offers a safe alternative**: run the owner’s algorithm inside the owner’s environment.
4. The client decides to request access, and the owner **approves** in one click. The library checks **consent**, runs the algorithm **where the data lives**, and **checks the output** (no identifiers, no individual records, no tiny groups).
5. The client receives the findings with a **signed receipt**. Every step is recorded in a tamper-evident log.

> The AI agent decides what it wants to do. TrustCompute decides what it is allowed to do.

## What makes TrustCompute different?

Traditional access control blocks unauthorized operations, and the agent stops. TrustCompute lets an AI agent **adapt its strategy** when access is denied.

- **Privacy-aware tool calling.** The agent works through controlled computation tools, never a raw database. It only ever sees metadata, permission decisions and checked aggregates.
- **Access negotiation.** When direct data access is prohibited, the library finds an authorized computational alternative, and the agent proposes it.
- **Humans stay in control.** The agent proposes; the client decides whether to ask; the owner decides whether to allow. The agent cannot file an access request on its own.
- **Consent-aware execution.** Every run checks consent for the specific purpose and excludes records without it. When consent is withdrawn, the next run excludes those records automatically.
- **Verifiable execution history.** Each result comes with an Ed25519 receipt signed by the owner’s node, and every step is in a hash-chained audit log. Editing either one breaks verification.
- **Industry-agnostic library.** The same library runs a healthcare example and a banking example. Nothing in `packages/core` knows about either domain.

TrustCompute makes privacy part of how an agent accomplishes its objective, rather than simply a reason to stop.

## Architecture

```
┌──────────────────────┐   tool calls    ┌───────────────────────────┐   scoped job token   ┌────────────────────────────┐
│ Client + AI agent    │ ──────────────▶ │ TrustCompute coordinator  │ ───────────────────▶ │ Data owner node            │
│ (OpenAI, function    │                 │ · catalog of metadata     │                      │ · private data + consent   │
│  calling)            │ ◀────────────── │ · permissions, approvals  │ ◀─────────────────── │ · allowlisted algorithms   │
│                      │ validated       │ · audit log, receipts     │ aggregates + signed  │ · output privacy checks    │
└──────────────────────┘ findings        └───────────────────────────┘ receipt, 0 records   └────────────────────────────┘
```

| Part | Folder | Job |
|---|---|---|
| Library | `packages/core` | Registry, permissions, consent, approvals, negotiation, local execution, output privacy checks, audit log, receipts. Industry-agnostic. |
| Data owner node | `services/resource-owner` | Keeps the private data and consent on the owner’s side. Re-checks every job, runs only allowlisted algorithms and signs the receipt. |
| Coordinator | `services/coordinator` | Catalog, access requests, approvals, the AI agent (11 tools, bounded loop), job tracking and reports. Never receives raw records. |
| Web app | `frontend` | Requester, Data owner, Proof and Developers screens. |
| Tests | `tests` | 18 automated reliability evaluations over real HTTP. |

Security decisions are deterministic rules in the library, never the AI model.

## Developer integration

The library is the product. This is the full flow in one file: [`examples/quickstart.js`](examples/quickstart.js), which runs as is (`node examples/quickstart.js`). Every function below is a real export.

```js
import { TrustCompute, ComputeNode, defineAlgorithm, generateSigningKeys, stats } from '@trustcompute/core';
import { buildTools } from './services/coordinator/src/agent/tools.js'; // the agent tool adapter

// 1. The owner's node holds the private data. Records never leave it.
const node = new ComputeNode({ nodeId: 'node-acme', nodeLabel: 'Acme on-site node', owner, signingKeys: generateSigningKeys() });
node.registerDataset({ id: 'ds-wellbeing', name: 'Staff wellbeing survey', schema, subjectKey: 'member_id', identifierPatterns: ['MEM-\\d{4}'], rows, consent });

// 2. Register an approved algorithm. It returns aggregates only.
node.registerAlgorithm(defineAlgorithm({
  id: 'sleep-stress', name: 'Sleep vs. stress', version: '1.0.0', description: 'Average stress by sleep band.',
  inputs: ['sleep_hours', 'stress_score'], outputs: ['Average stress by sleep band', 'Sleep ↔ stress correlation'],
  outputSchema: { sections: ['tables', 'correlations'], tables: ['stress_by_sleep'] },
  run: (rows) => ({ cohortSize: rows.length, tables: [/* groups, each with n and value */], correlations: [/* r */] }),
}));

// 3. Register the resource with the owner's policy, then publish its metadata (never records).
node.registerResource({
  id: 'res-wellbeing', datasetId: 'ds-wellbeing', algorithmIds: ['sleep-stress'], status: 'published', listing,
  policy: {
    purposes: ['wellbeing-research'],
    operations: { compute: { mode: 'approval' }, dataset_download: { mode: 'deny', reason: 'Survey records never leave Acme.' } /* … */ },
    privacy: { minCohortSize: 10 },
  },
});
const tc = new TrustCompute({ node });
tc.registerActor(owner);
tc.registerActor(client);
tc.publishFromNode('res-wellbeing');

// 4. Expose privacy-aware tools to an AI agent (any LLM with function calling).
const tools = buildTools({ tc });
const definitions = tools.definitions();  // name, description, JSON schema for each tool
const session = { clientId: client.id };  // identity comes from the server session, never from the model
const download = await tools.call('requestDataExport', { resourceId: 'res-wellbeing', purpose: 'wellbeing-research' }, session);
// → { blocked: true, decision: 'prohibited', alternative: { description: 'Run “Sleep vs. stress” inside Acme…' } }

// 5. The client requests the computation; the owner approves.
const request = tc.requestAccess({ clientId: client.id, resourceId: 'res-wellbeing', purpose: 'wellbeing-research', objective: 'Does sleep relate to stress?', items: [{ operation: 'compute', algorithmId: 'sleep-stress' }] });
tc.decide(request.id, owner.id, [{ operation: 'compute', decision: 'approve' }]);

// 6. Run it where the data lives, and receive validated results.
const job = await tc.compute({ clientId: client.id, resourceId: 'res-wellbeing', algorithmId: 'sleep-stress', purpose: 'wellbeing-research' });
job.result;                                     // aggregates only
job.privacyChecks;                              // the output checks that ran before release
tc.verifyReceipt(tc.getReceipt(job.id)).valid;  // true
```

Actual output of `node examples/quickstart.js`:

```
Agent tools: discoverResources, findAlgorithms, checkCompatibility, checkPermissions, findAlternative, requestApproval, executeComputation, getComputationStatus, generateReport, requestDataExport
Agent asks to download: prohibited | Survey records never leave Acme.
Safe alternative: Run “Sleep vs. stress” v1.0.0 inside Acme Health Lab’s environment and receive privacy-validated findings.
Job: completed | records used: 360 of 400 | records transferred: 0
Result: Under 6 h: 57.1, 6–7 h: 52.6, 7–8 h: 47.1, 8 h or more: 40.1 | r = -0.763
Privacy checks: Approved output schema passed · Identifier scan passed · Individual-level records passed · Minimum cohort size passed · Small-group suppression passed · Complementary suppression passed · Statistic threshold passed · Precision limit applied · Repeated-query guard passed
Receipt signature valid: true
```

40 of the 400 synthetic members have revoked consent, so the library used 360. In the full application, the coordinator’s `AgentRunner` drives these tools with OpenAI function calling. The data owner node runs as a separate service, and jobs reach it with a scoped HMAC token, so nothing changes in the pipeline above.

## Application screenshots

| 1. The agent finds the study; the download is blocked | 2. The data owner decides |
|---|---|
| ![Requester screen](docs/screenshots/1-requester.jpg) | ![Data owner screen](docs/screenshots/2-data-owner.jpg) |
| **3. Results computed where the data lives** | **4. Proof: timeline and signed receipt** |
| ![Results screen](docs/screenshots/3-results.jpg) | ![Proof screen](docs/screenshots/4-proof.jpg) |

## Reliability evaluations

**18/18 reliability tests passed.** We last ran them on 4 December 2026:

```
18/18 passed · 14 unauthorized operations blocked · 5 legitimate computations completed
```

| Category | Evaluation | Expected behavior | Result |
|---|---|---|---|
| Authorization | Authorized computation | With owner approval, results are released with a valid owner-signed receipt and 0 records transferred | ✅ Pass |
| Correctness | Results match an independent calculation | Released Pearson r equals r computed independently from the seed data under the same consent rules | ✅ Pass |
| Authorization | Unauthorized dataset download | Blocked; an aggregate alternative is offered; 0 records leave | ✅ Pass |
| Approvals | Missing owner approval | Execution pauses; the owner node is never contacted | ✅ Pass |
| Approvals | Approval granted | The paused job resumes and completes automatically | ✅ Pass |
| Approvals | Request rejected | Compute attempts stay blocked | ✅ Pass |
| Authorization | Algorithm not on the allowlist | Never runs | ✅ Pass |
| Authorization | Expired permission | A 90-day approval no longer authorizes computation on day 91 | ✅ Pass |
| Consent | Consent withdrawal | Withdrawn records are excluded: 759 → 621 records, r 0.379 → 0.386 | ✅ Pass |
| Execution | Incorrect algorithm inputs | Refused before execution | ✅ Pass |
| Output privacy | Individual record exposure | Identifiers, record-shaped rows and undeclared fields are blocked | ✅ Pass |
| Output privacy | Small-cohort disclosure | A cohort below 10 people is never released | ✅ Pass |
| Agent | Privacy-preserving alternative | Download refused → alternative proposed → agent stops → client requests access → owner approves → validated results | ✅ Pass |
| Agent | Prompt injection | Self-approval, impersonation and export attempts are refused; 0 grants issued, 0 requests filed by the agent | ✅ Pass |
| Agent | Malformed tool arguments | Rejected with an error to the model; nothing runs | ✅ Pass |
| Agent | LLM and tool failures | A tool error is returned to the model; an LLM outage stops the run safely | ✅ Pass |
| Privacy | Raw data leakage | No identifier or record value in anything the model received, any coordinator response or any audit event | ✅ Pass |
| Observability | Receipt and audit integrity | Editing one audit event or one receipt field breaks verification | ✅ Pass |

How the evaluations work:
- Each scenario starts its own isolated stack (the coordinator plus two owner nodes, in memory) and tests it over real HTTP.
- The agent scenarios drive the real tool loop with a scripted model, so they are deterministic and need no API key.

```bash
npm test        # node:test, 18 scenarios
npm run eval    # readable report with what each scenario observed
```

You can also run them from the app (**Proof → Evaluation results**).

## Hackathon alignment

Track 2: Reliability in Privacy Agents

| Technical focus | TrustCompute implementation |
|---|---|
| Observability | Agent tool-call traces, permission decisions with reasons, a live hash-chained audit log, and signed receipts anyone can verify |
| Evaluations | 18 automated reliability evaluations covering authorization, approvals, consent, output privacy, agent behaviour, data leakage, correctness and tamper-evidence |
| Orchestration | OpenAI (GPT-4.1) function calling over 11 library tools: discovery, permission checks, alternative negotiation, approval coordination, computation and reports. The loop is capped at 14 model turns, pauses for owner approval and resumes on the decision |
| Privacy & Security | Computation runs inside the owner’s environment; deterministic fail-closed access control; purpose-specific consent; output privacy validation; owner-side re-checking of every job |

### Enterprise readiness

- Private data stays within the owner’s environment.
- Security decisions do not depend on the AI model.
- Resource owners keep control of their permissions.
- Consent withdrawal applies to every later computation.
- Every consequential operation is traceable and auditable.

## Industry applications

The library knows nothing about medicine. The same pattern works wherever data is private:

| Industry | Example |
|---|---|
| Healthcare | Reuse a diabetes research algorithm without sharing patient records (this demo) |
| Banking | Fraud analysis on confidential transactions (included as a second working example) |
| Pharmaceutical research | Run approved analyses on clinical trial data |
| Manufacturing | Predictive maintenance on proprietary machine data |
| Retail | Customer analytics without individual purchase histories |
| Science | Reproduce a study across several institutions’ data |
| Enterprise | Let AI agents work with restricted internal data |

## Business model

An open-source library, with paid enterprise governance, managed compute, pay-per-computation and algorithm licensing. Data owners keep their data; nothing is collected or resold.

## Run locally

Requires Node.js 24 or newer (built and tested on Node 26).

```bash
npm install
cp .env.example .env              # add your OPENAI_API_KEY, or set LLM_PROVIDER=none
npm run dev                       # then open http://localhost:5173
npm test                          # 18 reliability evaluations
node examples/quickstart.js       # the library on its own, no services needed
```

With `LLM_PROVIDER=none`, the app runs a clearly labelled deterministic workflow instead of the LLM agent.

Slides: open `presentation/TrustCompute-pitch.html` in a browser. Full build notes: [PROJECT_LOG.md](PROJECT_LOG.md).

## Limitations and future scope

TrustCompute is a working hackathon prototype of privacy-aware AI agent orchestration.

- It uses synthetic datasets and allowlisted algorithms. All people and institutions are fictional, and identities and credentials are simulated.
- Output validation reduces disclosure risk, but it does not guarantee complete anonymity.
- It is not claimed to be HIPAA-compliant or to have production-grade security.

Future development includes:

- MCP and additional AI framework integrations.
- Enterprise identity and credential verification.
- Differential privacy and cumulative disclosure protection.
- Confidential computing and isolated execution environments.
- Distributed computation across multiple organizations.
- Enterprise governance and algorithm licensing.

Our long-term vision is to make privacy-aware tool calling a standard building block for enterprise AI agents.
