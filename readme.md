# TrustCompute

**Bring computation to data, not data to computation.**

TrustCompute is a reusable JavaScript library that lets researchers, organizations and AI agents use private datasets and existing algorithms without moving the data. Approved algorithms run inside the data owner’s environment; only privacy-validated aggregate results leave, with a signed trust receipt.

The demo adds an LLM agent (OpenAI function calling) that discovers research, checks permissions, adapts when an operation is prohibited (for example, a raw dataset download), requests the owner’s approval, and runs the approved computation. The agent plans; the library decides what is allowed.

Built for the super{set} hackathon, Track 2: Reliability in Privacy Agents. All data and institutions are synthetic and fictional.

## Run it

```bash
npm install
cp .env.example .env     # add OPENAI_API_KEY, or set LLM_PROVIDER=none for the labelled no-LLM workflow
npm run dev              # coordinator :8787, owner nodes :8790/:8791, web app :5173
```

Open http://localhost:5173 and press **G** for the demo guide.

```bash
npm test                 # 18 reliability scenarios on isolated, in-memory services
```

## What’s inside

| Path | What it is |
|---|---|
| `packages/core` | The library: registry, permissions, consent, approvals, compatibility, negotiator, executor, privacy, audit, receipts |
| `services/resource-owner` | Owner node: keeps private data and consent local, runs allowlisted algorithms, validates and signs results |
| `services/coordinator` | Coordination service: metadata registry, approvals, agent orchestration, jobs, audit log, reports |
| `frontend` | Researcher portal, Client portal (agent workspace), Trust & Reports, Developers |
| `tests` | Evaluation suite: authorization, consent, privacy, prompt injection, leakage, correctness |
| `presentation/TrustCompute-pitch.html` | Five-slide pitch with speaker notes (open in a browser) |

Details, demo script, architecture and limitations: [PROJECT_LOG.md](PROJECT_LOG.md).

Not claimed: complete anonymity, HIPAA compliance or production-grade security. Identities and credentials are simulated.
