export interface DiscreteCVaRResult {
  alpha: number;
  varAtAlpha: number;
  cvarAtAlpha: number;
  sampleCount: number;
}

/**
 * Exact discrete Rockafellar–Uryasev CVaR (Expected Shortfall):
 *   q_alpha = inf { z : P(L <= z) >= alpha }
 *   CVaR_alpha(L) = q_alpha + (1 / (1 - alpha)) * E[max(L - q_alpha, 0)]
 *
 * Correctly handles tied losses at the quantile boundary (e.g. 96 x $0 + 4 x $1,000 at 95%
 * => VaR = $0, exact CVaR = $800.00 — NOT $40 and NOT $1,000!).
 */
export function computeRockafellarUryasevCVaR(
  losses: number[],
  alpha = 0.95,
): DiscreteCVaRResult {
  if (losses.length === 0) {
    throw new Error("Loss vector must not be empty.");
  }
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) {
    throw new Error("alpha must be strictly inside (0, 1).");
  }
  for (const x of losses) {
    if (!Number.isFinite(x)) {
      throw new Error("Non-finite value in loss vector.");
    }
  }

  const sorted = [...losses].sort((a, b) => a - b);
  const n = sorted.length;
  // inf { z : P(L <= z) >= alpha } -> 0-based index ceil(alpha * n) - 1
  const qIdx = Math.min(n - 1, Math.max(0, Math.ceil(alpha * n) - 1));
  const qAlpha = sorted[qIdx];

  let excessSum = 0;
  for (const l of sorted) {
    if (l > qAlpha) {
      excessSum += l - qAlpha;
    }
  }
  const cvar = qAlpha + excessSum / (n * (1 - alpha));

  return {
    alpha,
    varAtAlpha: qAlpha,
    cvarAtAlpha: cvar,
    sampleCount: n,
  };
}

/**
 * Gaussian elimination with partial pivoting for small positive-definite covariance matrices.
 */
function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivotRow][col])) {
        pivotRow = r;
      }
    }
    if (Math.abs(a[pivotRow][col]) < 1e-12) {
      throw new Error("Singular covariance matrix in Multi-Asset Kelly solver.");
    }
    if (pivotRow !== col) {
      const tmp = a[col];
      a[col] = a[pivotRow];
      a[pivotRow] = tmp;
    }
    const pivot = a[col][col];
    for (let j = col; j <= n; j++) {
      a[col][j] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      for (let j = col; j <= n; j++) {
        a[r][j] -= factor * a[col][j];
      }
    }
  }
  return a.map((row) => row[n]);
}

export interface MultiAssetKellyInput {
  assets: Array<{
    name: string;
    expectedReturn: number; // e.g. 0.15 (+15%)
    volatility: number; // e.g. 0.45 (45%)
  }>;
  /** Stress correlation rho (default 0.85 for crypto crisis regime) */
  rhoStress?: number;
  /** Fractional Kelly scalar lambda (default 0.25 = Quarter-Kelly) */
  lambda?: number;
  /** Optional hard cap on portfolio 97.5% Gaussian-equivalent stress CVaR (e.g. 0.25 = 25% of bankroll) */
  maxStressCvar975?: number;
}

export interface MultiAssetKellyResult {
  rhoStress: number;
  lambda: number;
  naiveIndependentWeights: number[];
  naiveTotalAllocationPct: number;
  crisisWeights: number[];
  crisisTotalAllocationPct: number;
  estimatedStressCvar975Pct: number;
  cvarCapApplied: boolean;
  allocations: Array<{
    name: string;
    naiveWeightPct: number;
    crisisWeightPct: number;
  }>;
}

/**
 * Crisis-Adaptive Multi-Asset Fractional Kelly:
 *   w* = lambda * Sigma_stress^{-1} * mu
 * With normal-tail 97.5% Expected Shortfall check (E[Z | Z > z_0.975] = phi(1.96)/0.025 ≈ 2.3378).
 */
export function computeCrisisMultiAssetKelly(
  input: MultiAssetKellyInput,
): MultiAssetKellyResult {
  const n = input.assets.length;
  if (n === 0) {
    throw new Error("Multi-Asset Kelly requires at least one asset.");
  }
  const rhoStress = input.rhoStress ?? 0.85;
  const lambda = input.lambda ?? 0.25;

  const mu = input.assets.map((a) => a.expectedReturn);
  const sigmas = input.assets.map((a) => a.volatility);

  const naiveWeights = input.assets.map((a) =>
    Math.max(0, (lambda * a.expectedReturn) / (a.volatility * a.volatility)),
  );

  const covStress: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) =>
      i === j
        ? sigmas[i] * sigmas[i]
        : rhoStress * sigmas[i] * sigmas[j],
    ),
  );

  let crisisWeights = solveLinearSystem(covStress, mu).map((w) =>
    Math.max(0, lambda * w),
  );

  // Portfolio stress std dev & 97.5% Expected Shortfall multiplier (FRTB standard: 2.337803)
  const ES_975_MULT = 2.337803;
  const calcStressCvar = (weights: number[]) => {
    let portVar = 0;
    let portMu = 0;
    for (let i = 0; i < n; i++) {
      portMu += weights[i] * mu[i];
      for (let j = 0; j < n; j++) {
        portVar += weights[i] * weights[j] * covStress[i][j];
      }
    }
    const portStd = Math.sqrt(Math.max(0, portVar));
    return Math.max(0, ES_975_MULT * portStd - portMu);
  };

  let estCvar = calcStressCvar(crisisWeights);
  let cvarCapApplied = false;
  if (
    input.maxStressCvar975 !== undefined &&
    estCvar > input.maxStressCvar975 &&
    estCvar > 1e-9
  ) {
    const scale = input.maxStressCvar975 / estCvar;
    crisisWeights = crisisWeights.map((w) => w * scale);
    estCvar = calcStressCvar(crisisWeights);
    cvarCapApplied = true;
  }

  const naiveTotal = naiveWeights.reduce((a, b) => a + b, 0);
  const crisisTotal = crisisWeights.reduce((a, b) => a + b, 0);

  return {
    rhoStress,
    lambda,
    naiveIndependentWeights: naiveWeights,
    naiveTotalAllocationPct: Number((naiveTotal * 100).toFixed(2)),
    crisisWeights,
    crisisTotalAllocationPct: Number((crisisTotal * 100).toFixed(2)),
    estimatedStressCvar975Pct: Number((estCvar * 100).toFixed(2)),
    cvarCapApplied,
    allocations: input.assets.map((a, idx) => ({
      name: a.name,
      naiveWeightPct: Number((naiveWeights[idx] * 100).toFixed(2)),
      crisisWeightPct: Number((crisisWeights[idx] * 100).toFixed(2)),
    })),
  };
}
