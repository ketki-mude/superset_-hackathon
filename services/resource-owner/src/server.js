// Starts one resource owner node. Each owner runs their own copy, next to their data.
//   OWNER_WORKSPACE=healthcare OWNER_PORT=8790 node src/server.js
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOwnerService } from './service.js';

const here = dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile(join(here, '..', '..', '..', '.env'));
} catch {
  /* optional */
}
const workspace = process.env.OWNER_WORKSPACE ?? 'healthcare';
const port = Number(process.env.OWNER_PORT ?? (workspace === 'finance' ? 8791 : 8790));
const host = process.env.HOST ?? '127.0.0.1';

const service = await createOwnerService({
  workspace,
  coordinatorUrl: process.env.COORDINATOR_URL ?? 'http://127.0.0.1:8787',
  nodeSecret: process.env.NODE_SHARED_SECRET ?? 'dev-only-node-secret-change-me',
  consoleSecret: process.env.OWNER_CONSOLE_SECRET ?? 'dev-only-console-secret-change-me',
  stateDir: process.env.OWNER_STATE_DIR ?? join(here, '..', '.state', workspace),
  stepDelayMs: Number(process.env.STEP_DELAY_MS ?? 400),
});

service.app.listen(port, host, async () => {
  console.log(`Owner node ${service.nodeId} (${service.owner.org}) on http://${host}:${port}`);
  // Publish metadata; retry until the coordinator is up.
  for (let attempt = 0; attempt < 30; attempt++) {
    const sync = await service.publishAll();
    if (sync.connected) {
      console.log(`  registered metadata with the coordinator. Records uploaded: 0. Receipt key ${service.node.fingerprint}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.warn('  coordinator not reachable; metadata will be published on the next owner action.');
});
