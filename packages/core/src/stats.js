// Small, dependency-free statistics toolkit used by registered algorithms.

export const round = (x, digits = 2) => {
  if (x === null || x === undefined || Number.isNaN(x)) return null;
  const f = 10 ** digits;
  return Math.round(x * f) / f;
};

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function sd(xs) {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

export function quantile(xs, q) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** Pearson correlation. Booleans are treated as 0/1 (point-biserial). */
export function pearson(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

/** Two-sided p-value approximation for a Pearson r via Fisher z. */
export function correlationPValue(r, n) {
  if (r === null || n < 4) return null;
  const z = 0.5 * Math.log((1 + r) / (1 - r)) * Math.sqrt(n - 3);
  return 2 * (1 - normalCdf(Math.abs(z)));
}

export function normalCdf(z) {
  // Abramowitz-Stegun approximation
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/**
 * Logistic regression via batch gradient descent on standardized features.
 * Returns coefficients on the standardized scale (so exp(beta) = odds ratio per 1 SD).
 */
export function fitLogistic(X, y, { iterations = 3000, learningRate = 0.15, l2 = 0.001 } = {}) {
  const n = X.length;
  const k = X[0].length;
  const means = Array.from({ length: k }, (_, j) => mean(X.map((r) => r[j])));
  const sds = Array.from({ length: k }, (_, j) => sd(X.map((r) => r[j])) || 1);
  const Z = X.map((r) => r.map((v, j) => (v - means[j]) / sds[j]));
  let w = new Array(k).fill(0);
  let b = 0;
  for (let it = 0; it < iterations; it++) {
    const gw = new Array(k).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let z = b;
      for (let j = 0; j < k; j++) z += w[j] * Z[i][j];
      const err = sigmoid(z) - y[i];
      gb += err;
      for (let j = 0; j < k; j++) gw[j] += err * Z[i][j];
    }
    b -= (learningRate * gb) / n;
    w = w.map((wj, j) => wj - learningRate * (gw[j] / n + l2 * wj));
  }
  const predict = (row) => {
    let z = b;
    for (let j = 0; j < k; j++) z += w[j] * ((row[j] - means[j]) / sds[j]);
    return sigmoid(z);
  };
  return { weights: w, bias: b, means, sds, predict };
}

/** Area under the ROC curve via the rank-sum (Mann-Whitney U) formulation. */
export function auc(scores, labels) {
  const pairs = scores.map((s, i) => [s, labels[i]]).sort((a, b) => a[0] - b[0]);
  let rankSum = 0;
  let pos = 0;
  let i = 0;
  while (i < pairs.length) {
    let j = i;
    while (j + 1 < pairs.length && pairs[j + 1][0] === pairs[i][0]) j++;
    const avgRank = (i + j + 2) / 2;
    for (let t = i; t <= j; t++) if (pairs[t][1] === 1) {
      rankSum += avgRank;
      pos++;
    }
    i = j + 1;
  }
  const neg = pairs.length - pos;
  if (!pos || !neg) return null;
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

export function confusion(scores, labels, threshold) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  scores.forEach((s, i) => {
    const pred = s >= threshold ? 1 : 0;
    if (pred === 1 && labels[i] === 1) tp++;
    else if (pred === 1) fp++;
    else if (labels[i] === 1) fn++;
    else tn++;
  });
  const n = scores.length;
  return {
    accuracy: (tp + tn) / n,
    sensitivity: tp + fn ? tp / (tp + fn) : null,
    specificity: tn + fp ? tn / (tn + fp) : null,
  };
}

/** Threshold that maximizes Youden's J (sensitivity + specificity - 1). */
export function youdenThreshold(scores, labels) {
  let best = { threshold: 0.5, j: -Infinity };
  const candidates = [...new Set(scores.map((s) => round(s, 3)))].sort((a, b) => a - b);
  for (const t of candidates) {
    const c = confusion(scores, labels, t);
    const j = (c.sensitivity ?? 0) + (c.specificity ?? 0) - 1;
    if (j > best.j) best = { threshold: t, j };
  }
  return best.threshold;
}
