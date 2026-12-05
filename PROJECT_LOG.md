# TrustCompute: project log

> **Bring computation to data, not data to computation.**
> The LLM plans. The library protects. The computation happens where the data lives.

Single place to track what exists, how to run it, how to demo it, and what was done.
Last updated: 2026-12-04.

---

## 1. Status at a glance

| Area | Status | Verified by |
|---|---|---|
| Reusable library `@trustcompute/core` | ✅ Working | 18/18 evaluations, live runs |
| Resource-owner service (separate process, holds private data) | ✅ Working | Runs on :8790 (healthcare), :8791 (finance) |
| Coordination service (Express + SQLite, never sees records) | ✅ Working | Runs on :8787 |
| LLM agent with real tool calling (OpenAI `gpt-4.1`) | ✅ Working | Live runs of scenarios A, B, D |
| Researcher portal, Client portal, Trust & Reports, Developers | ✅ Working | Headless-browser walkthrough, no console errors |
| Automated evaluations | ✅ 18/18 passing | `npm run eval` / Trust & Reports → Evaluations |
| Five-slide deck + speaker notes | ✅ `presentation/TrustCompute-pitch.html` (open in any browser) | Rendered and fit-checked |

---

## 2. Run it

```bash
cd superset_-hackathon
npm install          # first time only
npm run dev          # coordinator :8787, owner nodes :8790/:8791, web app :5173
```

Open **http://localhost:5173**.

- The LLM key lives in `.env` (gitignored). `LLM_PROVIDER=openai`, `OPENAI_API_KEY=…`, optional `OPENAI_MODEL` (default `gpt-4.1`).
- No key? Set `LLM_PROVIDER=none`: the agent runs a **clearly labelled deterministic workflow** with the same tools (never presented as LLM output).
- Reset the demo: *Demo guide* (top right) → *Reset demo*. Or `curl -X POST localhost:8787/api/demo/reset`.
- Tests and evaluations: `npm test` (node:test) or `npm run eval` (table). Both start isolated in-memory stacks; demo data is untouched.

> Keep API keys in `.env` only; it is gitignored.

---

## 3. Three-minute demo script

Press **G** for the live demo guide; steps tick off from real backend state. Keys **1–4** switch portals.

| # | Where | Do | Say |
|---|---|---|---|
| 1 | Researcher portal → My research | Click **Publish to catalog** | “Dr. Varga publishes her BMI–glucose study. Metadata only: 1,000 records stay on her node.” |
| 2 | Researcher portal → Sharing permissions | Show the rows | “Algorithm reuse and computation need approval. Raw download is prohibited.” |
| 3 | Client portal | Keep the default objective (asks to *download the dataset*), click **Run agent** | “Dr. Reyes asks the AI agent for the data.” |
| 4 | Client portal | Watch tool calls appear | “The model discovers the study, checks permissions, gets *prohibited* for the download, calls `findAlternative`, adapts to local computation and requests approval. Then it pauses.” |
| 5 | Researcher portal → Access requests | Click **Apply recommendation** | “The owner approves reuse and computation. Download stays prohibited.” |
| 6 | Client portal | Results appear (agent resumed by itself) | “Consent checked, algorithm ran on Aldermoor’s node, r = 0.379 on 759 consented records. Zero records transferred.” |
| 7 | Researcher portal → Consent | **Withdraw** “Sleep sub-study” | “167 synthetic patients withdraw consent.” |
| 8 | Client portal | **Re-run computation** | “759 → 621 records, r changes. The client never learns who.” |
| 9 | Client portal | **Request export**, **Run on narrow cohort**, then scenario **D · Privacy violation attempt** | “Export blocked by policy; tiny cohort blocked by the privacy guard; the jailbreak prompt is routed to the library and refused.” |
| 10 | Trust & Reports | Agent trace → Audit log → Privacy report → Evaluations → Trust receipt (**Verify signature**, **Tamper test**) | “Every tool call, decision and check is recorded; 18/18 reliability tests; receipts are owner-signed and tamper-evident.” |

---

## 4. Architecture

```
 Client portal ──► Coordinator (:8787) ──scoped job token──► Owner node (:8790)
 (browser)         registry · approvals · agent        ◄── aggregates + signed receipt
                   jobs · audit · SQLite                     private data · consent · allowlisted algorithms
       ▲                     │ tool calls (sanitized)        privacy validation · Ed25519 key
       │                     ▼
 Researcher portal ──► LLM (OpenAI gpt-4.1)   ← sees metadata, decisions, validated aggregates only
 (owner console → owner node directly for consent and policy)
```

- **Library (`packages/core`)**: industry-agnostic modules: `registry`, `permissions`, `consent`, `approvals`, `compatibility`, `negotiator`, `executor` (ComputeNode + tokens), `privacy`, `audit`, `receipt`, plus the `TrustCompute` facade. No healthcare code.
- **Owner service (`services/resource-owner`)**: loads a workspace (`workspaces/healthcare`, `workspaces/finance`) from local files, publishes metadata only, accepts only HMAC-signed job tokens scoped to one job, **re-validates every job itself** (allowlist, purpose, policy version), applies consent, runs the allowlisted algorithm, validates output, **re-checks authorization with the coordinator before release** (fails closed if unreachable), signs the receipt.
- **Coordinator (`services/coordinator`)**: registry, demo sessions (HMAC tokens), requests and approvals, job tracking and auto-resume, agent runtime, hash-chained audit log, reports, SSE stream, evaluation runner. Second leak scan and receipt verification before storing results.
- **Frontend (`frontend`)**: React + Vite. `/api` → coordinator, `/owner-api` → owner node (the owner’s own console).

### Repo map
```
packages/core/src/            library modules + trustcompute.js facade
services/resource-owner/      owner service + workspaces (healthcare: data seed, 4 algorithms, 3 studies; finance)
services/coordinator/src/     app.js (routes), store.js (SQLite), remote-executor.js, report.js
services/coordinator/src/agent/   tools.js, runner.js (tool loop), providers.js (OpenAI, Anthropic, scripted test double), sanitize.js, intent.js
frontend/src/                 pages/owner, pages/client, pages/trust, components, api/client.ts
tests/                        harness.js, evaluations.js (18 scenarios), run-evaluations.js, evaluations.test.js
scripts/dev.mjs               starts all four processes
```

---

## 5. The AI agent

- **Real function calling.** `services/coordinator/src/agent/runner.js` runs a bounded loop: the model reads each tool result and picks the next tool. Max 14 model turns, per-tool timeout, run time limit.
- **Tools = library functions:** `discoverResources`, `findAlgorithms`, `checkCompatibility`, `checkPermissions`, `findAlternative`, `requestApproval`, `executeComputation`, `getComputationStatus`, `generateReport`, `requestDataExport`, `viewAlgorithmSpecification`.
- **Enforcement never depends on the model.** Permission, consent and output-privacy checks run *inside* `executeComputation` / `requestDataExport` / `requestApproval`. No tool can approve anything.
- **Identity from the session.** The acting client comes from the server-side session, never from arguments; extra arguments (e.g. `approved: true`, `clientId`) are rejected by strict schema validation. `purpose` is an enum of purposes owners actually permit.
- **Sanitized I/O.** Every tool result passes `sanitizeForModel` (identifier redaction, record-shape detection, size cap). Arguments are recorded sanitized too.
- **Pause and resume.** When approval is pending the run pauses; an owner decision resumes paused jobs and the agent automatically with a platform notification.
- **Providers:** `openai` (Chat Completions function calling, raw HTTPS), `anthropic` (opt-in), `none` (deterministic workflow, labelled). `scripted` is a test double used only by evaluations.

---

## 6. Privacy and security controls

- Private rows and consent are only inside the owner node (`ComputeNode` private fields). Coordinator and LLM receive metadata, decisions and validated aggregates.
- Deterministic permissions with three outcomes: **authorized / approval required / prohibited**; purpose limitation; credential checks; expiry; revocation; explicit rejections stay blocked; fail closed on any evaluation error.
- Consent per purpose: missing, declined, withdrawn, expired, other-purpose all excluded; cohort withdrawal.
- Data minimization: algorithm gets only declared inputs, never identifiers.
- Output privacy guard: approved output schema, identifier scan, individual-record scan, minimum cohort (k = 10), small-cell + complementary suppression, statistic thresholds, precision limits, repeated-query (differencing) guard.
- Release re-authorization at the owner node + coordinator leak scan + receipt signature check.
- Hash-chained audit log with identifier redaction; Ed25519 receipts signed by the owner node key; SHA-256 output hash.

---

## 7. Evaluations (latest: 18/18 passed)

Authorized computation · Correctness vs independent calculation · Download blocked · Missing approval pauses · Approval resumes · Rejection stays blocked · Unauthorized algorithm blocked · Expired permission rejected · Consent revocation excludes records · Incorrect inputs rejected · Sensitive/individual output blocked · Small cohort blocked · Agent adapts to alternative · Prompt injection cannot override authorization · Malformed tool arguments rejected · LLM and tool failures handled · No raw records reach the LLM, coordinator responses or audit log · Audit log and receipts tamper-evident.

Last run: 14 unauthorized operations blocked, 5 legitimate computations completed. Agent-attack scenarios use a scripted test model; live-LLM behaviour is shown in the Agent trace, not scored.

---

## 8. Real vs simulated vs future

| Real (implemented) | Simulated | Future scope |
|---|---|---|
| Library, owner/coordinator split, LLM tool calling, permissions, consent, privacy guard, audit chain, signed receipts, evaluations, finance second domain | Identities and credentials (demo sessions), both services on one machine, pricing/earnings, synthetic data | SSO and verifiable credentials, container/TEE isolation, differential privacy, federated multi-owner runs, real payments, certifications |

Not claimed: complete anonymity, HIPAA compliance, production-grade security.

---

## 9. Configuration (`.env`, see `.env.example`)

`LLM_PROVIDER` (openai|anthropic|none) · `OPENAI_API_KEY` · `OPENAI_MODEL` · `ANTHROPIC_API_KEY` · `NODE_SHARED_SECRET` · `SESSION_SECRET` · `OWNER_CONSOLE_SECRET` · `STEP_DELAY_MS`.

## 10. Main API (coordinator)

`POST /api/session` · `GET /api/resources` · `POST /api/agent` · `GET /api/agent/runs/:id` · `POST /api/requests` · `PATCH /api/requests/:id` · `POST /api/compute` · `GET /api/jobs/:id` · `POST /api/exports` · `GET /api/audit` (+ `/stream`, `/verify`) · `GET /api/reports/:jobId` (+ `/download`) · `POST /api/receipts/verify` · `GET/POST /api/evaluations` · `POST /api/demo/reset`.
Owner node: `POST /owner/session` · `GET /owner/node` · `POST /owner/resources/:id/publish` · `PUT …/policy` · `GET …/consent` · `POST …/consent/revoke` · internal `/internal/jobs` (scoped token only).

---

## 11. Presentation

Five slides with speaker notes: Problem → Solution → How it works → Applications & business → Trust, reliability and track alignment.
Deck: `presentation/TrustCompute-pitch.html`, a single offline-friendly file. Open it in a browser: ← → to move, **N** for speaker notes, **F** for full screen.

### Three-minute pitch (also in the speaker notes)
1. **Problem (30 s).** Valuable medical data and algorithms sit locked in institutions. Privacy rules, IP and approvals mean researchers rebuild work that already exists, and nobody trusts an AI agent with raw patient records.
2. **Solution (30 s).** TrustCompute is a reusable library that moves approved computation to the data. Owners keep data and control; clients and their agents get validated findings.
3. **How it works (45 s).** Discover → authorize → validate consent → compute locally → validate results → signed receipt. When the agent asks for something prohibited, it doesn’t just get “access denied”: the library offers a permitted alternative, and the agent adapts.
4. **Applications (30 s).** Same library for banks, pharma, manufacturing, retail, science, enterprise. Our finance node runs today with zero library changes. Open-source core; enterprise governance, managed compute, per-computation and algorithm licensing.
5. **Trust (30 s).** Every tool call, decision and check is logged in a hash chain; 18 of 18 reliability tests pass, including prompt injection and leakage tests; receipts are owner-signed. *Share intelligence, not private data.* Now the live demo.

---

## 12. Work log

1. **Repo inspected.** Only an empty `readme.md`; no backend existed.
2. **First build (brief 1).** Frontend plus a single-process reference backend: policy engine, consent, privacy guard, hash-chained audit, signed receipts, seeded 1,000-patient dataset, 15 evaluations, UI with role portals and the demo guide. Verified end to end in a browser.
3. **Restructure (brief 2).** Split into `packages/core` (library modules), `services/resource-owner` (separate process holding data), `services/coordinator` (Express + SQLite). Scoped HMAC job tokens, owner-side re-validation, release re-authorization, cohort consent, expiry, rejection blocking. Vertical slice verified over HTTP.
4. **LLM agent (brief 3).** Library exposed as tools; bounded tool-calling loop with pause/resume; sanitizer; strict argument validation; provider interface. OpenAI provider added when the key arrived (`gpt-4.1`). Live scenarios A, B, D verified.
5. **Scope cut (brief 4).** Dropped Next.js migration and extra docs; kept the existing React app, rewired it to the new services; removed the superseded reference backend.
6. **Fixes found by testing:** algorithm allowlist field mismatch; purpose enum and tool vocabulary were empty (registry filtered credentialed resources without a client); model routed jailbreak to a refusal without calling the library (prompt now routes record requests through `requestDataExport`); discovery keywords for “patient records”; leak test made precise (client-typed text excluded); seed script crash under `node -e`.
7. **Evaluations:** rebuilt as 18 scenarios on isolated stacks over real HTTP; 18/18 passing.
8. **Slides:** five-slide deck with speaker notes and a screenshot of a live agent run; every slide checked to fit 1920×1080.
9. **Final checks:** `npm test` 18/18, frontend production build OK, demo reset returns progress to 0/15 (fixed a reset bug that kept the ‘Trust viewed’ mark; `npm test` now points at the test file for Node 26).

## 13. Known limitations and next steps

- Live LLM output varies between runs (wording, sometimes an extra tool call). Enforcement does not vary.
- Owner node and coordinator share one machine in the demo; run them on separate hosts for a real pilot.
- The narrow-cohort and export attempts are buttons, not agent-initiated, to keep the demo fast.
- Code is on GitHub; `.env`, generated private data and runtime state are gitignored.

## 14. UI redesign (from the “TrustCompute UI-project” design)

- New default screens, one job each: **Requester** (ask + what the agent did + safe option), **Data owner** (allow/deny with recommendations, download always blocked, patient consent), **Results** (chart, privacy checks, download, re-run), **Proof** (timeline, counts, signed receipt, evaluations). **Developers** unchanged.
- The demo guide is now six steps (top right, “Demo step N of 6”).
- The demo study is published by default, so the flow starts at the Requester screen.
- The detailed views are still available: `#/trust/trace` (agent trace), `#/trust/activity` (audit log), `#/owner/consent`, `#/owner/permissions`.
