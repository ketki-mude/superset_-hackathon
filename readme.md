# TrustCompute

**Bring computation to data, not data to computation.**

super{set} Hackathon · Track 2: Reliability in Privacy Agents

🎬 **[Watch the 2-minute demo video](https://drive.google.com/drive/folders/1FdosmIfyAlcezWwdK1lbIQOG7q1gDEgm?usp=sharing)**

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
4. The owner **approves** in one click. The library checks **consent**, runs the algorithm **where the data lives**, and **checks the output** (no identifiers, no individual records, no tiny groups).
5. The client receives the findings with a **signed receipt**. Every step is recorded in a tamper-evident log.

> The AI agent decides what it wants to do. TrustCompute decides what it is allowed to do.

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
| Library | `packages/core` | Permissions, consent, approvals, negotiation, local execution, privacy checks, audit log, receipts. Industry-agnostic. |
| Data owner node | `services/resource-owner` | Keeps the private data and consent on the owner’s side. Runs only approved algorithms and signs the receipt. |
| Coordinator | `services/coordinator` | Catalog, access requests, approvals, the AI agent, job tracking and reports. Never receives raw records. |
| Web app | `frontend` | Requester, Data owner, Proof and Developers screens. |
| Tests | `tests` | 18 automated reliability checks: blocked downloads, consent withdrawal, prompt injection, data leakage, correctness. |

Security decisions are deterministic rules in the library, never the AI model. The model only ever sees descriptions, permission decisions and checked aggregate results.

## Applications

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

Possible business model: open-source library, with paid enterprise governance, managed compute, pay-per-computation and algorithm licensing. Data owners keep their data; nothing is collected or resold.

## Run it locally

```bash
npm install
cp .env.example .env      # add your OPENAI_API_KEY (or set LLM_PROVIDER=none)
npm run dev               # then open http://localhost:5173
npm test                  # 18 reliability checks
```

Slides: open `presentation/TrustCompute-pitch.html` in a browser. More detail: [PROJECT_LOG.md](PROJECT_LOG.md).

All data, people and institutions are synthetic and fictional. Identities and credentials are simulated. Not claimed: complete anonymity, HIPAA compliance or production-grade security.
