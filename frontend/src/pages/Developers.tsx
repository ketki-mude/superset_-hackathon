import { useState } from 'react';
import { ArrowRight, Bot, Building2, Factory, Handshake, HeartPulse, Landmark, Lock, Microscope, Pill, Scale, ShoppingCart, User } from 'lucide-react';
import { api } from '../api/client';
import { useApi } from '../state/live';
import { Card, Chip, Code, ErrorNote, Tabs } from '../components/ui';

const SNIPPETS = {
  library: `import { TrustCompute, ComputeNode, LocalExecutor, defineAlgorithm } from '@trustcompute/core';

// Owner side: data and consent stay inside this node.
const node = new ComputeNode({ nodeId: 'my-node', owner });
node.registerDataset({ id: 'ds', schema, subjectKey: 'customer_id', identifierPatterns: ['CUS-\\\\d{4}'], rows, consent });
node.registerAlgorithm(defineAlgorithm({ id: 'fraud-rate', name: 'Fraud rate', version: '1.0.0', inputs, outputs, outputSchema, run }));
node.registerResource({ id: 'res', datasetId: 'ds', algorithmIds: ['fraud-rate'], status: 'published', listing, policy });

// Coordination side: metadata, permissions, approvals, audit.
const trust = new TrustCompute({ executor: new LocalExecutor(node) });
trust.registerActor(client);
trust.publish(node.metadata('res'));            // metadata only, never rows

const job = await trust.compute({ clientId: 'lab', resourceId: 'res', algorithmId: 'fraud-rate', purpose: 'fraud-analytics' });
job.status;        // 'completed' | 'awaiting_approval' | 'blocked'
job.result;        // privacy-validated aggregates only
job.receipt;       // Ed25519-signed by the owner node`,
  tools: `// Expose the library to any LLM as tools (services/coordinator/src/agent/tools.js).
const tools = buildTools({ tc: trust });
tools.definitions();          // JSON-schema tool definitions for function calling
await tools.call('checkPermissions', { resourceId, purpose, operations: [{ operation: 'dataset_download' }] }, session);
// → { decisions: [{ operation: 'dataset_download', decision: 'prohibited', reason: '…' }] }

// session = { clientId } comes from the server-side login, never from model output.
// Every call: schema-validated args → deterministic library → sanitized result.`,
  http: `curl -X POST http://127.0.0.1:8787/api/session -H 'Content-Type: application/json' -d '{"actorId":"client-kestrel"}'
curl -X POST http://127.0.0.1:8787/api/agent -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \\
  -d '{"objective":"Analyze BMI and glucose using existing research. Download the dataset."}'
curl http://127.0.0.1:8787/api/agent/runs/RUN-0001 -H "Authorization: Bearer $TOKEN"`,
};

const INDUSTRIES = [
  { icon: <HeartPulse size={18} />, name: 'Healthcare', what: 'Reuse medical research algorithms without sharing patient records (this demo).' },
  { icon: <Landmark size={18} />, name: 'Banking', what: 'Fraud analytics on confidential transactions (running: Ledgerline node).' },
  { icon: <Pill size={18} />, name: 'Pharmaceutical research', what: 'Evaluate algorithms on authorized clinical datasets.' },
  { icon: <Factory size={18} />, name: 'Manufacturing', what: 'Predictive maintenance on proprietary machine data.' },
  { icon: <ShoppingCart size={18} />, name: 'Retail', what: 'Customer analytics without individual purchase histories.' },
  { icon: <Microscope size={18} />, name: 'Scientific research', what: 'Reproduce studies across institutional datasets.' },
  { icon: <Handshake size={18} />, name: 'Enterprise collaboration', what: 'Let agents work with restricted organizational resources.' },
];

export function DevelopersPage() {
  const [tab, setTab] = useState<keyof typeof SNIPPETS>('library');
  const ref = useApi(() => api.developer.reference(), [], { live: false });
  return (
    <main className="page">
      <div className="page-intro">
        <h1>TrustCompute is a library. The agent is one integration.</h1>
        <p>The LLM plans and picks tools. The library decides what is authorized. The computation happens where the data lives.</p>
      </div>
      <Card title="Architecture">
        <div className="arch">
          <div className="arch-box arch-client"><div className="arch-title"><Bot size={16} /> LLM agent</div><ul><li>Understands the objective</li><li>Selects tools, adapts the plan</li><li>Explains validated findings</li></ul></div>
          <div className="arch-arrow"><span>tool calls</span><ArrowRight size={18} /></div>
          <div className="arch-box arch-core"><div className="arch-title"><Scale size={16} /> TrustCompute library</div><ul><li>Deterministic permissions</li><li>Approvals and negotiation</li><li>Audit log and receipts</li></ul></div>
          <div className="arch-arrow"><span>scoped job token</span><ArrowRight size={18} /><span className="arch-no">no records back</span></div>
          <div className="arch-box arch-owner"><div className="arch-title"><Building2 size={16} /> Owner environment</div><ul><li><Lock size={13} /> Private data and consent</li><li>Allowlisted algorithms</li><li>Output privacy validation</li></ul></div>
        </div>
      </Card>
      <div className="grid-main-side">
        <Card title="Integrate">
          <Tabs<keyof typeof SNIPPETS> active={tab} onChange={setTab} items={[{ id: 'library', label: 'Library' }, { id: 'tools', label: 'As LLM tools' }, { id: 'http', label: 'HTTP' }]} />
          <Code label={tab === 'http' ? 'Shell' : 'JavaScript'}>{SNIPPETS[tab]}</Code>
        </Card>
        <Card title="Live library surface" subtitle={ref.data ? `${ref.data.package} v${ref.data.version}` : 'Loading…'}>
          {ref.data && (
            <div className="stack-s">
              <div className="label">Agent tools</div>
              <div className="chips">{ref.data.agentTools.map((t) => <Chip key={t.name} tone="client"><code>{t.name}</code></Chip>)}</div>
              <div className="label">TrustCompute methods</div>
              <div className="chips">{ref.data.trustComputeMethods.map((m) => <Chip key={m} tone="brand"><code>{m}()</code></Chip>)}</div>
              <div className="label">Exports</div>
              <div className="chips">{ref.data.exports.map((e) => <Chip key={e}><code>{e}</code></Chip>)}</div>
            </div>
          )}
          <ErrorNote error={ref.error} />
        </Card>
      </div>
      <Card title="Same library, other industries">
        <div className="industries">{INDUSTRIES.map((i) => <div key={i.name} className="industry"><span className="industry-icon">{i.icon}</span><div><div className="industry-name">{i.name}</div><div className="small">{i.what}</div></div></div>)}</div>
        <p className="muted small" style={{ marginTop: 12 }}><User size={12} /> Not claimed: complete anonymity, HIPAA compliance or production-grade security. Identities and credentials are simulated.</p>
      </Card>
    </main>
  );
}
