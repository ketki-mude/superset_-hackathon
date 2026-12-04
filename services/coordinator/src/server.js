// Starts the coordination service.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCoordinator } from './app.js';
import { providerFromEnv } from './agent/providers.js';

const here = dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(join(here, '..', '..', '..', '.env'));
} catch {
  /* no .env: deterministic workflow unless env vars are set */
}
const port = Number(process.env.COORDINATOR_PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const nodeUrls = process.env.NODE_URLS ? JSON.parse(process.env.NODE_URLS) : { 'node-aldermoor-01': 'http://127.0.0.1:8790', 'node-ledgerline-01': 'http://127.0.0.1:8791' };

const provider = providerFromEnv();
const coordinator = createCoordinator({
  dbFile: process.env.COORDINATOR_DB ?? join(here, '..', '.data', 'coordinator.db'),
  nodeUrls,
  nodeSecret: process.env.NODE_SHARED_SECRET ?? 'dev-only-node-secret-change-me',
  sessionSecret: process.env.SESSION_SECRET ?? 'dev-only-session-secret-change-me',
  provider,
});

coordinator.app.listen(port, host, () => {
  console.log(`TrustCompute coordinator on http://${host}:${port}`);
  console.log(`  agent: ${provider ? provider.label : 'deterministic workflow (no LLM configured; set ANTHROPIC_API_KEY or LLM_PROVIDER=anthropic)'}`);
  console.log(`  owner nodes: ${Object.entries(nodeUrls).map(([k, v]) => `${k} → ${v}`).join(', ')}`);
});
