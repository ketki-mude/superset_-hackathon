// Readable report generated from VALIDATED results only.
const fmt = (v, unit) => (v === null || v === undefined ? 'hidden (small group)' : `${v}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`);

export function renderReport(job) {
  const lines = [`# ${job.algorithm.name} v${job.algorithm.version}`, '', '> SYNTHETIC RESEARCH DEMONSTRATION. Findings come from fictional data and are not clinically validated.', ''];
  lines.push(`- **Research:** ${job.resourceTitle}`);
  lines.push(`- **Algorithm by:** ${job.owner?.name}, ${job.owner?.org} (code ${job.algorithm.codeHash?.slice(7, 19)})`);
  lines.push(`- **Requested by:** ${job.client.name}, ${job.client.org}`);
  lines.push(`- **Purpose:** ${job.purpose}`);
  lines.push(`- **Status:** ${job.status}${job.blockedReason ? `: ${job.blockedReason}` : ''}`);
  lines.push(`- **Computed in:** ${job.execution.location}. Records transferred: 0`);
  if (job.consent) lines.push(`- **Consent:** ${job.consent.eligible} of ${job.consent.total} eligible (excluded ${job.consent.missing} missing, ${job.consent.rejected} declined, ${job.consent.revoked} withdrawn, ${job.consent.expired} expired, ${job.consent.outOfScope} other purpose)`);
  lines.push('');
  const r = job.result;
  if (r) {
    if (job.highlights?.length) lines.push('## Key findings', ...job.highlights.map((h) => `- ${h}`), '');
    for (const c of r.correlations ?? []) lines.push(`**${c.label}:** r = ${c.r}${c.ci ? ` (95% CI ${c.ci[0]} to ${c.ci[1]})` : ''}, p ${c.p === '<0.001' ? '< 0.001' : `= ${c.p}`}, n = ${c.n}`);
    if (r.regression?.slope != null) lines.push(`**Trend:** ${r.regression.slope} mg/dL per BMI unit (R² = ${r.regression.r2})`, '');
    for (const t of r.tables ?? []) {
      lines.push(`## ${t.title}`);
      if (t.kind === 'matrix') {
        const cols = [...new Set(t.rows.map((x) => x.col))];
        const groups = [...new Set(t.rows.map((x) => x.group))];
        lines.push(`| ${t.groupLabel} | ${cols.join(' | ')} |`, `|${' --- |'.repeat(cols.length + 1)}`);
        for (const g of groups) lines.push(`| ${g} | ${cols.map((c) => fmt(t.rows.find((x) => x.group === g && x.col === c)?.value, t.unit)).join(' | ')} |`);
      } else {
        lines.push(`| ${t.groupLabel} | People | ${t.valueLabel} |`, '| --- | --- | --- |');
        for (const row of t.rows) lines.push(`| ${row.group} | ${row.n ?? '<10'} | ${fmt(row.value, t.unit)} |`);
      }
      lines.push('');
    }
    if (r.model?.metrics) lines.push('## Risk model (held-out records)', `AUC ${r.model.metrics.auc}, sensitivity ${r.model.metrics.sensitivity}, specificity ${r.model.metrics.specificity}`, '');
    lines.push('## Methodology', ...(r.methodology ?? []).map((m) => `- ${m}`), '', '## Limitations', ...(r.limitations ?? []).map((m) => `- ${m}`), '');
  }
  lines.push('## Privacy checks', ...(job.privacyChecks ?? []).map((c) => `- **${c.name}:** ${c.result}. ${c.detail}`), '');
  if (job.receipt) lines.push('## Trust receipt', `Output hash \`${job.receipt.output.hash ?? 'none'}\`, signed (${job.receipt.signature.algorithm}) by ${job.receipt.signature.signer}, key ${job.receipt.signature.publicKeyFingerprint}.`, '', job.receipt.statement);
  return lines.join('\n') + '\n';
}
