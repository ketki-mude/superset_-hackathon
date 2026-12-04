// Sends authorized jobs to the owner node that holds the data, using a short-lived
// token scoped to exactly one job. The coordinator never reads the dataset.
import { signToken } from '@trustcompute/core';

export class RemoteExecutor {
  constructor({ nodeUrls, nodeSecret, timeoutMs = 45_000, fetchImpl = fetch }) {
    this.nodeUrls = nodeUrls;
    this.nodeSecret = nodeSecret;
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
  }

  urlFor(nodeId) {
    const url = this.nodeUrls[nodeId];
    if (!url) throw new Error(`no address configured for owner node ${nodeId}`);
    return url;
  }

  token(nodeId, claims, ttlMs = 60_000) {
    return signToken({ aud: nodeId, iss: 'coordinator', ...claims }, this.nodeSecret, { ttlMs });
  }

  async execute(job) {
    const token = this.token(job.nodeId, { scope: 'compute', jobId: job.jobId, clientId: job.clientId, resourceId: job.resourceId, algorithmId: job.algorithmId, purpose: job.purpose, policyVersion: job.policyVersion });
    const res = await this.fetch(`${this.urlFor(job.nodeId)}/internal/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(job),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message ?? `owner node returned ${res.status}`);
    return data;
  }

  async algorithmSpec(nodeId, algorithmId) {
    const res = await this.fetch(`${this.urlFor(nodeId)}/internal/algorithms/${encodeURIComponent(algorithmId)}/spec`, {
      headers: { Authorization: `Bearer ${this.token(nodeId, { scope: 'algorithm_view', algorithmId }, 15_000)}` },
      signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message ?? `owner node returned ${res.status}`);
    return data;
  }

  async reset(nodeId) {
    const res = await this.fetch(`${this.urlFor(nodeId)}/internal/reset`, { method: 'POST', headers: { Authorization: `Bearer ${this.token(nodeId, { scope: 'reset' }, 15_000)}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`reset of ${nodeId} failed (${res.status})`);
    return res.json();
  }
}
