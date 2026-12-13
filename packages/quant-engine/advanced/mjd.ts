import { blackScholesPrice, normCdf } from "../black-scholes";
import type { OptionType } from "../types";

export interface MjdParams {
  spot: number;
  strike: number;
  timeYears: number;
  /**
   * Either pass totalVol (variance-matched diffusionVol computed automatically)
   * OR explicit diffusionVol.
   */
  totalVol?: number;
  diffusionVol?: number;
  lambda: number; // Jumps per year (e.g. 4)
  muJ: number; // Mean log-jump size (e.g. -0.18)
  sigmaJ: number; // Std dev of log-jump size (e.g. 0.18)
  rate?: number;
  nMax?: number; // Default 20 (double precision)
}

export interface MjdResult {
  putPrice: number;
  callPrice: number;
  probBelowStrike: number; // Q_MJD(S_T <= K)
  probAboveStrike: number; // Q_MJD(S_T >= K)
  bsProbBelowStrike: number; // Gaussian BS benchmark at matched totalVol
  bsProbAboveStrike: number;
  tailMultiplierBelow: number; // Q_MJD / Q_BS
  tailMultiplierAbove: number;
  diffusionVolUsed: number;
  totalVolUsed: number;
}

export interface JumpTailSanityResult {
  isFalseEdge: boolean;
  bsProbPct: number;
  mjdProbPct: number;
  pmYesPricePct: number;
  tailMultiplier: number;
  warning: string | null;
}

function resolveDiffusionVol(params: MjdParams): { diffusionVol: number; totalVol: number } {
  const jumpVarPerYear = params.lambda * (params.muJ * params.muJ + params.sigmaJ * params.sigmaJ);
  if (typeof params.diffusionVol === "number" && params.diffusionVol > 0) {
    const totalVar = params.diffusionVol * params.diffusionVol + jumpVarPerYear;
    return { diffusionVol: params.diffusionVol, totalVol: Math.sqrt(totalVar) };
  }
  const targetTotal = params.totalVol ?? 0.705;
  const targetVar = targetTotal * targetTotal;
  const diffVar = Math.max(0.01, targetVar - jumpVarPerYear);
  return {
    diffusionVol: Math.sqrt(diffVar),
    totalVol: Math.sqrt(diffVar + jumpVarPerYear),
  };
}

/**
 * Merton Jump-Diffusion (1976) exact Poisson-weighted mixture (truncated at nMax = 20).
 * Captures fat-tail crash probabilities that Gaussian Black-Scholes severely underestimates.
 */
export function evaluateMertonJumpDiffusion(params: MjdParams): MjdResult {
  const { spot, strike, timeYears, lambda, muJ, sigmaJ, rate = 0, nMax = 20 } = params;
  const { diffusionVol, totalVol } = resolveDiffusionVol(params);

  const kappa = Math.exp(muJ + 0.5 * sigmaJ * sigmaJ) - 1;
  const lambdaPrime = lambda * (1 + kappa);
  const lambdaT = lambda * timeYears;
  const lambdaPrimeT = lambdaPrime * timeYears;

  let putPrice = 0;
  let callPrice = 0;
  let probBelow = 0;

  let poissonPriceWeight = Math.exp(-lambdaPrimeT);
  let poissonProbWeight = Math.exp(-lambdaT);

  for (let n = 0; n <= nMax; n++) {
    if (n > 0) {
      poissonPriceWeight *= lambdaPrimeT / n;
      poissonProbWeight *= lambdaT / n;
    }

    const sigmaN = Math.sqrt(
      diffusionVol * diffusionVol + (n * sigmaJ * sigmaJ) / Math.max(1e-8, timeYears),
    );
    const rN =
      rate - lambda * kappa + (n * Math.log(Math.max(1e-9, 1 + kappa))) / Math.max(1e-8, timeYears);

    const putN = blackScholesPrice({
      spot,
      strike,
      timeYears,
      iv: sigmaN,
      optionType: "put",
      rate: rN,
    }).price;
    const callN = blackScholesPrice({
      spot,
      strike,
      timeYears,
      iv: sigmaN,
      optionType: "call",
      rate: rN,
    }).price;

    putPrice += poissonPriceWeight * putN;
    callPrice += poissonPriceWeight * callN;

    // Risk-neutral log-return conditional on N_T = n:
    // ln(S_T / S_0) ~ N((r - lambda*kappa - 0.5*sigma^2)*T + n*mu_J, sigma^2*T + n*sigma_J^2)
    const condMean =
      (rate - lambda * kappa - 0.5 * diffusionVol * diffusionVol) * timeYears + n * muJ;
    const condStd = Math.sqrt(
      Math.max(1e-12, diffusionVol * diffusionVol * timeYears + n * sigmaJ * sigmaJ),
    );
    const zBelow = (Math.log(strike / spot) - condMean) / condStd;
    probBelow += poissonProbWeight * normCdf(zBelow);
  }

  const bsPut = blackScholesPrice({
    spot,
    strike,
    timeYears,
    iv: totalVol,
    optionType: "put",
    rate,
  });
  const bsProbBelow = bsPut.probItm;
  const bsProbAbove = 1 - bsProbBelow;
  const probAbove = 1 - probBelow;

  return {
    putPrice,
    callPrice,
    probBelowStrike: probBelow,
    probAboveStrike: probAbove,
    bsProbBelowStrike: bsProbBelow,
    bsProbAboveStrike: bsProbAbove,
    tailMultiplierBelow: bsProbBelow > 1e-8 ? probBelow / bsProbBelow : 1,
    tailMultiplierAbove: bsProbAbove > 1e-8 ? probAbove / bsProbAbove : 1,
    diffusionVolUsed: diffusionVol,
    totalVolUsed: totalVol,
  };
}

export function mertonOptionPrice(
  params: MjdParams & { optionType: OptionType },
): number {
  const res = evaluateMertonJumpDiffusion(params);
  return params.optionType === "put" ? res.putPrice : res.callPrice;
}

/**
 * Jump-Tail Sanity Filter: prevents users from selling "overpriced" crash insurance on PM
 * when the PM price actually reflects realistic crypto jump-tail probability (MJD).
 */
export function runJumpTailSanityFilter(input: {
  spot: number;
  strike: number;
  daysToExpiry: number;
  atmIv: number;
  pmYesPrice: number;
  direction: "below" | "above";
  lambda?: number;
  muJ?: number;
  sigmaJ?: number;
}): JumpTailSanityResult {
  const mjd = evaluateMertonJumpDiffusion({
    spot: input.spot,
    strike: input.strike,
    timeYears: Math.max(1, input.daysToExpiry) / 365,
    totalVol: input.atmIv,
    lambda: input.lambda ?? 4,
    muJ: input.muJ ?? -0.18,
    sigmaJ: input.sigmaJ ?? 0.18,
  });

  const bsProb = input.direction === "below" ? mjd.bsProbBelowStrike : mjd.bsProbAboveStrike;
  const mjdProb = input.direction === "below" ? mjd.probBelowStrike : mjd.probAboveStrike;
  const tailMultiplier =
    input.direction === "below" ? mjd.tailMultiplierBelow : mjd.tailMultiplierAbove;

  const looksOverpricedVsBs = input.pmYesPrice > bsProb + 0.01;
  const consistentWithMjd = input.pmYesPrice <= mjdProb * 1.25;
  const isFalseEdge = looksOverpricedVsBs && consistentWithMjd && mjdProb > bsProb * 1.5;

  return {
    isFalseEdge,
    bsProbPct: bsProb * 100,
    mjdProbPct: mjdProb * 100,
    pmYesPricePct: input.pmYesPrice * 100,
    tailMultiplier,
    warning: isFalseEdge
      ? `Ложный перекос: рынок закладывает риск скачка (MJD ${(mjdProb * 100).toFixed(2)}% vs BS ${(bsProb * 100).toFixed(2)}%, ×${tailMultiplier.toFixed(1)})`
      : null,
  };
}
