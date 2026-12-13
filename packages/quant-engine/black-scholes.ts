import type { OptionType } from "./types";

const SQRT_2PI = Math.sqrt(2 * Math.PI);
const MS_PER_DAY = 86_400_000;

/**
 * Standard normal PDF.
 */
export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

/**
 * Full double-precision standard normal CDF (~1e-16 accuracy via Hart 1968 Algorithm 5666 / West 2005).
 */
export function normCdf(x: number): number {
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  const xAbs = Math.abs(x);
  if (xAbs > 37) return x > 0 ? 1 : 0;

  let c: number;
  const expntl = Math.exp(-0.5 * xAbs * xAbs);
  if (xAbs < 7.07106781186547) {
    const build =
      3.52624965998911e-2 * xAbs + 0.700383064443688;
    const build2 =
      ((((((build * xAbs + 6.37396220353165) * xAbs + 33.912866078383) * xAbs +
        112.079291497871) *
        xAbs +
        221.213596169931) *
        xAbs +
        220.206867912376) *
      expntl) /
      (((((((8.83883476483184e-2 * xAbs + 1.75566716318264) * xAbs + 16.064177579207) * xAbs +
        86.7807322029461) *
        xAbs +
        296.564248779674) *
        xAbs +
        637.333633378831) *
        xAbs +
        793.826512519948) *
        xAbs +
        440.413735824752);
    c = build2;
  } else {
    c =
      expntl /
      (xAbs +
        1 / (xAbs + 2 / (xAbs + 3 / (xAbs + 4 / (xAbs + 0.65))))) /
      SQRT_2PI;
  }

  return x > 0 ? 1 - c : c;
}

export interface BlackScholesInput {
  spot: number;
  strike: number;
  timeYears: number;
  iv: number;
  optionType: OptionType;
  rate?: number;
}

export interface BlackScholesOutput {
  price: number;
  intrinsic: number;
  timeValue: number;
  delta: number;
  gamma: number;
  thetaPerDay: number;
  vegaPer1Pct: number;
  probItm: number;
}

export function intrinsicValue(spot: number, strike: number, optionType: OptionType): number {
  if (optionType === "put") {
    return Math.max(strike - spot, 0);
  }
  return Math.max(spot - strike, 0);
}

export function blackScholesPrice(input: BlackScholesInput): BlackScholesOutput {
  const { spot, strike, timeYears, iv, optionType, rate = 0 } = input;
  const intrinsic = intrinsicValue(spot, strike, optionType);

  if (spot <= 0 || strike <= 0 || timeYears <= 1e-8 || iv <= 1e-6) {
    const itm = optionType === "put" ? spot < strike : spot > strike;
    return {
      price: intrinsic,
      intrinsic,
      timeValue: 0,
      delta: itm ? (optionType === "put" ? -1 : 1) : 0,
      gamma: 0,
      thetaPerDay: 0,
      vegaPer1Pct: 0,
      probItm: itm ? 1 : 0,
    };
  }

  const sqrtT = Math.sqrt(timeYears);
  const sigmaSqrtT = iv * sqrtT;
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * iv * iv) * timeYears) / sigmaSqrtT;
  const d2 = d1 - sigmaSqrtT;
  const discount = Math.exp(-rate * timeYears);

  const nd1 = normCdf(d1);
  const nd2 = normCdf(d2);
  const nMinusD1 = normCdf(-d1);
  const nMinusD2 = normCdf(-d2);
  const pdfD1 = normPdf(d1);

  const rawPrice =
    optionType === "call"
      ? spot * nd1 - strike * discount * nd2
      : strike * discount * nMinusD2 - spot * nMinusD1;

  // European option lower bound is discounted (never undiscounted American K - S when r > 0)
  const price = Math.max(rawPrice, 0);
  const delta = optionType === "call" ? nd1 : nd1 - 1;
  const gamma = pdfD1 / (spot * sigmaSqrtT);
  const vegaPer1Pct = (spot * pdfD1 * sqrtT) / 100;
  const thetaAnnual =
    optionType === "call"
      ? -(spot * pdfD1 * iv) / (2 * sqrtT) - rate * strike * discount * nd2
      : -(spot * pdfD1 * iv) / (2 * sqrtT) + rate * strike * discount * nMinusD2;
  const thetaPerDay = thetaAnnual / 365;
  const probItm = optionType === "call" ? nd2 : nMinusD2;

  return {
    price,
    intrinsic,
    timeValue: Math.max(price - intrinsic, 0),
    delta,
    gamma,
    thetaPerDay,
    vegaPer1Pct,
    probItm,
  };
}

/**
 * Default volatility shift when estimating early exit on a sharp move.
 * Sharp downside moves historically expand crypto implied volatility slightly.
 */
export function defaultEarlyExitIvShift(currentSpot: number, targetPrice: number): number {
  if (currentSpot <= 0 || targetPrice <= 0) return 0;
  const movePct = (targetPrice - currentSpot) / currentSpot;
  if (movePct <= -0.25) return 0.08; // +8 vol pts on crash
  if (movePct <= -0.1) return 0.04;
  if (movePct >= 0.25) return 0.03;
  return 0;
}

export interface EarlyExitEstimateInput {
  strike: number;
  targetPrice: number;
  optionType: OptionType;
  expiryTimestampMs: number;
  targetTimestampMs: number;
  markIv: number;
  ivShift?: number;
}

export function estimateOptionValueAtTargetDate(input: EarlyExitEstimateInput): {
  valueUsd: number;
  valuationMode: "expiry_intrinsic" | "bs_early_exit";
  remainingDays: number;
} {
  const {
    strike,
    targetPrice,
    optionType,
    expiryTimestampMs,
    targetTimestampMs,
    markIv,
    ivShift = 0,
  } = input;

  const remainingMs = expiryTimestampMs - targetTimestampMs;
  if (remainingMs <= 0) {
    return {
      valueUsd: intrinsicValue(targetPrice, strike, optionType),
      valuationMode: "expiry_intrinsic",
      remainingDays: 0,
    };
  }

  const remainingDays = remainingMs / MS_PER_DAY;
  const tauYears = remainingDays / 365;
  const adjustedIv = Math.min(4.0, Math.max(0.1, markIv + ivShift));
  const bs = blackScholesPrice({
    spot: targetPrice,
    strike,
    timeYears: tauYears,
    iv: adjustedIv,
    optionType,
  });

  return {
    valueUsd: Math.max(bs.price, intrinsicValue(targetPrice, strike, optionType)),
    valuationMode: "bs_early_exit",
    remainingDays,
  };
}

/**
 * Risk-neutral probability of underlying finishing past breakeven at expiry.
 */
export function probabilityOfProfitAtExpiry(input: {
  spot: number;
  breakevenUsd: number;
  timeYears: number;
  iv: number;
  optionType: OptionType;
}): number {
  const { spot, breakevenUsd, timeYears, iv, optionType } = input;
  if (spot <= 0 || breakevenUsd <= 0 || timeYears <= 1e-8 || iv <= 1e-6) {
    return optionType === "put" ? (spot < breakevenUsd ? 1 : 0) : spot > breakevenUsd ? 1 : 0;
  }
  const sigmaSqrtT = iv * Math.sqrt(timeYears);
  const d2 = (Math.log(spot / breakevenUsd) - 0.5 * iv * iv * timeYears) / sigmaSqrtT;
  return optionType === "call" ? normCdf(d2) : normCdf(-d2);
}
