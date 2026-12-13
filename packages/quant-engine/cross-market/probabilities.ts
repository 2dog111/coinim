import { blackScholesPrice, normCdf } from "../black-scholes";
import type { KellySizingResult, ProbabilityBenchmark } from "./types";

/**
 * Engine A1: Breeden-Litzenberger European Close Digital Probability.
 * Approximates Q(S_T <= K) = exp(rT) * dP(K)/dK (or Q(S_T >= K) = -exp(rT) * dC(K)/dK)
 * using a tight centered vertical spread with optional local volatility skew.
 */
export function breedenLitzenbergerProbability(input: {
  spot: number;
  strike: number;
  timeYears: number;
  iv: number;
  direction: "below" | "above";
  rate?: number;
  skewSlope?: number; // e.g. 0.12 increases IV for lower strikes
}): number {
  const { spot, strike, timeYears, iv, direction, rate = 0, skewSlope = 0.08 } = input;
  if (spot <= 0 || strike <= 0 || timeYears <= 1e-8 || iv <= 1e-6) {
    return direction === "below" ? (spot <= strike ? 1 : 0) : spot >= strike ? 1 : 0;
  }

  const dK = Math.max(strike * 0.005, 0.25);
  const kLo = Math.max(1e-4, strike - dK);
  const kHi = strike + dK;

  const ivAt = (k: number) => {
    const moneyness = Math.log(spot / k);
    return Math.min(3.5, Math.max(0.15, iv + skewSlope * moneyness));
  };

  const discount = Math.exp(rate * timeYears);

  if (direction === "below") {
    const pHi = blackScholesPrice({
      spot,
      strike: kHi,
      timeYears,
      iv: ivAt(kHi),
      optionType: "put",
      rate,
    }).price;
    const pLo = blackScholesPrice({
      spot,
      strike: kLo,
      timeYears,
      iv: ivAt(kLo),
      optionType: "put",
      rate,
    }).price;
    const digital = discount * ((pHi - pLo) / (kHi - kLo));
    return Math.min(0.999, Math.max(0.001, digital));
  }

  const cLo = blackScholesPrice({
    spot,
    strike: kLo,
    timeYears,
    iv: ivAt(kLo),
    optionType: "call",
    rate,
  }).price;
  const cHi = blackScholesPrice({
    spot,
    strike: kHi,
    timeYears,
    iv: ivAt(kHi),
    optionType: "call",
    rate,
  }).price;
  const digital = discount * ((cLo - cHi) / (kHi - kLo));
  return Math.min(0.999, Math.max(0.001, digital));
}

/**
 * Engine A2: One-Touch Barrier Probability (GBM Reflection Principle).
 * Strictly distinguishes "touches H at any time <= T" from "closes past K at T".
 */
export function oneTouchBarrierProbability(input: {
  spot: number;
  barrier: number;
  timeYears: number;
  iv: number;
  rate?: number;
}): number {
  const { spot, barrier, timeYears, iv, rate = 0 } = input;
  if (spot <= 0 || barrier <= 0 || timeYears <= 1e-8 || iv <= 1e-6) {
    return 0;
  }
  if (Math.abs(barrier - spot) / spot < 1e-5) {
    return 1;
  }

  const mu = rate - 0.5 * iv * iv;
  const sigmaSqrtT = iv * Math.sqrt(timeYears);
  const power = (2 * mu) / (iv * iv);

  if (barrier < spot) {
    // Lower barrier hit: P(min_{t<=T} S_t <= H)
    const lnRatio = Math.log(barrier / spot);
    const term1 = normCdf((lnRatio - mu * timeYears) / sigmaSqrtT);
    const term2 = Math.pow(barrier / spot, power) * normCdf((lnRatio + mu * timeYears) / sigmaSqrtT);
    return Math.min(0.999, Math.max(0.001, term1 + term2));
  }

  // Upper barrier hit: P(max_{t<=T} S_t >= H)
  const lnRatio = Math.log(spot / barrier);
  const term1 = normCdf((lnRatio + mu * timeYears) / sigmaSqrtT);
  const term2 = Math.pow(barrier / spot, power) * normCdf((lnRatio - mu * timeYears) / sigmaSqrtT);
  return Math.min(0.999, Math.max(0.001, term1 + term2));
}

export function extractProbabilityBenchmark(input: {
  spot: number;
  strike: number;
  daysToExpiry: number;
  atmIv: number;
  direction: "below" | "above";
  skewSlope?: number;
}): ProbabilityBenchmark {
  const timeYears = Math.max(0.25, input.daysToExpiry) / 365;
  const skewSlope = input.skewSlope ?? 0.14;
  const localIv = Math.min(
    3.5,
    Math.max(0.15, input.atmIv + skewSlope * Math.log(input.spot / input.strike)),
  );

  const europeanProb = breedenLitzenbergerProbability({
    spot: input.spot,
    strike: input.strike,
    timeYears,
    iv: input.atmIv,
    direction: input.direction,
    skewSlope,
  });

  const oneTouchProb = oneTouchBarrierProbability({
    spot: input.spot,
    barrier: input.strike,
    timeYears,
    iv: localIv,
  });

  const ratio = europeanProb > 1e-4 ? oneTouchProb / europeanProb : 1;

  return {
    europeanProb,
    oneTouchProb,
    oneTouchToEuropeanRatio: ratio,
    ivUsed: localIv,
    daysToExpiry: input.daysToExpiry,
  };
}

/**
 * Engine F4: Fractional Kelly Position Sizer (Full / Half / Quarter-Kelly).
 * For a binary contract paying $1 at cost c (0 < c < 1) with true probability p:
 * Full Kelly = (p - c) / (1 - c).
 */
export function calculateKellySizing(input: {
  fairProb: number;
  marketCost: number;
  bankrollUsd: number;
}): KellySizingResult {
  const { fairProb, marketCost, bankrollUsd } = input;
  if (marketCost <= 0 || marketCost >= 1 || fairProb <= 0) {
    return {
      fairProb,
      marketCost,
      evPct: 0,
      isPositiveEv: false,
      fullKellyPct: 0,
      halfKellyPct: 0,
      quarterKellyPct: 0,
      recommendedStakeUsd: 0,
    };
  }

  const evPct = (fairProb / marketCost - 1) * 100;
  const rawFull = Math.max(0, (fairProb - marketCost) / (1 - marketCost));
  const fullKellyPct = rawFull * 100;
  const halfKellyPct = fullKellyPct * 0.5;
  const quarterKellyPct = fullKellyPct * 0.25;
  const recommendedStakeUsd = (bankrollUsd * quarterKellyPct) / 100;

  return {
    fairProb,
    marketCost,
    evPct,
    isPositiveEv: fairProb > marketCost,
    fullKellyPct,
    halfKellyPct,
    quarterKellyPct,
    recommendedStakeUsd,
  };
}
