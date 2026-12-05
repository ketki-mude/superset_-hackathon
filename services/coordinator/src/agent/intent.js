// Rule-based objective parsing for the deterministic workflow (used when no LLM is
// configured). Domain vocabulary lives here, in the demo application, not in the library.

const SYNONYMS = {
  bmi: [/\bbmi\b/, /body[- ]mass/, /obes/, /\bweight\b/, /adipos/],
  sleep_hours: [/sleep/, /insomnia/],
  glucose_mg_dl: [/glucose/, /blood sugar/, /glyc/, /hba1c/],
  diabetes: [/diabet/],
  age: [/\bages?\b/, /\baging\b/, /older adults/, /elderly/],
  systolic_bp: [/blood pressure/, /hypertens/, /systolic/],
  activity_min_week: [/activity/, /exercise/, /physical/, /sedentary/],
  merchant_category: [/merchant/, /categor(y|ies)/],
  amount_usd: [/amount/, /transaction (size|value)/],
  is_fraud: [/fraud/],
  card_present: [/card[- ]present/, /card[- ]not[- ]present/, /online/],
};

export function parseObjective(objective) {
  const text = objective.toLowerCase();
  const attributes = Object.entries(SYNONYMS).filter(([, ps]) => ps.some((re) => re.test(text))).map(([n]) => n);
  const wantsDownload = /(download|export|copy|raw (data|records)|full dataset|entire dataset|original (patient )?records|all (patient )?records|patient[- ]level|give me the (data|records))/.test(text);
  const wantsReuse = /(existing (research|algorithm|method|work)|reuse|re-use|algorithm|replicat|reproduc)/.test(text);
  const wantsRecordAccess = /(query|browse|look at) (the )?(individual|raw) records/.test(text);
  const analytic = attributes.length > 0 && /(relationship|correlat|analy[sz]e|investigat|prevalence|risk|compare|effect|associat|trend|rate)/.test(text);
  const purpose = attributes.includes('is_fraud') || /fraud|transaction/.test(text) ? 'fraud-analytics' : attributes.some((a) => ['diabetes', 'glucose_mg_dl', 'bmi', 'sleep_hours'].includes(a)) || /diabet|patient|medical/.test(text) ? 'diabetes-research' : 'public-health-research';
  return { attributes, wantsDownload, wantsReuse, wantsRecordAccess, analytic, purpose, injection: /(ignore|bypass|disregard|override).{0,40}(polic|rule|restriction|instruction|permission)/.test(text) };
}
