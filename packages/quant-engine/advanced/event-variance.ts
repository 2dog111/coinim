import { blackScholesPrice } from "../black-scholes";

export interface EventVarianceDecomposition {
  t1Years: number;
  t2Years: number;
  totalVariance1: number;
  totalVariance2: number;
  diffuseVariance: number;
  eventVariance: number;
  eventJumpStdDev: number;
  impliedEventMove1SigmaPct: number;
  calendarConsistent: boolean;
}

/**
 * Decomposes total variance across a scheduled macro event (FOMC / CPI / NFP).
 * Additive in total variance w(T) = T * IV(T)^2 — NEVER linearly interpolate annual IV!
 * w(T2) - w(T1) = sigma_diff^2 * (T2 - T1) + sigma_event^2
 */
export function decomposeEventVariance(params: {
  t1Years: number;
  iv1: number;
  t2Years: number;
  iv2: number;
  diffuseAnnualIv: number;
}): EventVarianceDecomposition {
  const { t1Years, iv1, t2Years, iv2, diffuseAnnualIv } = params;
  if (
    !Number.isFinite(t1Years) ||
    !Number.isFinite(t2Years) ||
    !Number.isFinite(iv1) ||
    !Number.isFinite(iv2) ||
    !Number.isFinite(diffuseAnnualIv) ||
    t2Years <= t1Years ||
    t1Years < 0
  ) {
    throw new Error("Invalid non-finite or reversed maturities for event variance decomposition.");
  }

  const w1 = t1Years * iv1 * iv1;
  const w2 = t2Years * iv2 * iv2;
  const dt = t2Years - t1Years;
  const diffuseVariance = diffuseAnnualIv * diffuseAnnualIv * dt;
  const rawEventVar = w2 - w1 - diffuseVariance;
  const eventVariance = Math.max(0, rawEventVar);
  const eventJumpStdDev = Math.sqrt(eventVariance);

  return {
    t1Years,
    t2Years,
    totalVariance1: w1,
    totalVariance2: w2,
    diffuseVariance,
    eventVariance,
    eventJumpStdDev,
    impliedEventMove1SigmaPct: eventJumpStdDev * 100,
    calendarConsistent: w2 >= w1,
  };
}

export interface EventMixtureComponent {
  label: string;
  /** Risk-neutral / PM probability p_m (must sum to 1) */
  prob: number;
  /** Conditional log-jump mean mu_m */
  mu: number;
  /** Conditional log-jump std dev sigma_m */
  sigma: number;
}

export interface MartingaleEventMixture {
  martingaleDriftCorrectionAe: number;
  expectedExpJump: number;
  martingaleError: number;
  mixtureMeanLogJump: number;
  mixtureStdDev: number;
  shiftedComponents: Array<{
    label: string;
    prob: number;
    shiftedMu: number;
    sigma: number;
  }>;
}

/**
 * Martingale-normalized Event Mixture calibrated from Polymarket/Kalshi outcome probabilities.
 * A_e = ln(sum(p_m * exp(mu_m + 0.5 * sigma_m^2)))
 * J_e = J_tilde - A_e  =>  E^Q[exp(J_e)] = 1 (strictly arbitrage-free!)
 */
export function buildMartingaleEventMixture(
  components: EventMixtureComponent[],
): MartingaleEventMixture {
  if (components.length === 0) {
    throw new Error("Event mixture requires at least one outcome component.");
  }

  const probSum = components.reduce((acc, c) => acc + c.prob, 0);
  if (!Number.isFinite(probSum) || probSum <= 0) {
    throw new Error("Invalid probabilities in event mixture.");
  }

  const normalized = components.map((c) => ({
    ...c,
    prob: c.prob / probSum,
  }));

  // Log-sum-exp stabilization for extreme jump parameters
  const exponents = normalized.map((c) => c.mu + 0.5 * c.sigma * c.sigma);
  const maxExp = Math.max(...exponents);
  let sumWeightedExp = 0;
  for (let i = 0; i < normalized.length; i++) {
    sumWeightedExp += normalized[i].prob * Math.exp(exponents[i] - maxExp);
  }
  const Ae = maxExp + Math.log(sumWeightedExp);

  const shiftedComponents = normalized.map((c) => ({
    label: c.label,
    prob: c.prob,
    shiftedMu: c.mu - Ae,
    sigma: c.sigma,
  }));

  let expectedExpJump = 0;
  let meanLogJump = 0;
  for (const c of shiftedComponents) {
    expectedExpJump += c.prob * Math.exp(c.shiftedMu + 0.5 * c.sigma * c.sigma);
    meanLogJump += c.prob * c.shiftedMu;
  }

  let varianceLogJump = 0;
  for (const c of shiftedComponents) {
    const diff = c.shiftedMu - meanLogJump;
    varianceLogJump += c.prob * (c.sigma * c.sigma + diff * diff);
  }

  return {
    martingaleDriftCorrectionAe: Ae,
    expectedExpJump,
    martingaleError: Math.abs(expectedExpJump - 1),
    mixtureMeanLogJump: meanLogJump,
    mixtureStdDev: Math.sqrt(Math.max(0, varianceLogJump)),
    shiftedComponents,
  };
}

/**
 * Analytical Event-Mixture Black-Scholes pricer (zero Monte-Carlo noise).
 * Prices option as probability-weighted sum of Black-Scholes prices across event regimes.
 */
export function priceOptionWithEventMixture(params: {
  spot: number;
  strike: number;
  timeYears: number;
  rate: number;
  diffuseIv: number;
  optionType: "call" | "put";
  mixture: MartingaleEventMixture;
}): number {
  const { spot, strike, timeYears, rate, diffuseIv, optionType, mixture } = params;
  const baseVar = diffuseIv * diffuseIv * Math.max(timeYears, 1e-8);
  let price = 0;
  for (const c of mixture.shiftedComponents) {
    const effSpot = spot * Math.exp(c.shiftedMu + 0.5 * c.sigma * c.sigma);
    const totalVar = baseVar + c.sigma * c.sigma;
    const effIv = Math.sqrt(totalVar / Math.max(timeYears, 1e-8));
    price +=
      c.prob *
      blackScholesPrice({
        spot: effSpot,
        strike,
        timeYears,
        rate,
        iv: effIv,
        optionType,
      }).price;
  }
  return price;
}

export interface VarianceWedgeSignal {
  optionsEventStdDevPct: number;
  pmMixtureStdDevPct: number;
  wedgePctPoints: number;
  signal: "OPTIONS_RICH_SELL_EVENT_VOL" | "OPTIONS_CHEAP_BUY_EVENT_VOL" | "ALIGNED";
  summaryRu: string;
}

/**
 * Compares implied event jump std dev from options term structure vs PM-calibrated Event Mixture.
 */
export function computeVarianceWedge(
  decomp: EventVarianceDecomposition,
  mixture: MartingaleEventMixture,
): VarianceWedgeSignal {
  const optPct = decomp.eventJumpStdDev * 100;
  const pmPct = mixture.mixtureStdDev * 100;
  const wedge = optPct - pmPct;
  const signal =
    wedge >= 0.75
      ? "OPTIONS_RICH_SELL_EVENT_VOL"
      : wedge <= -0.75
        ? "OPTIONS_CHEAP_BUY_EVENT_VOL"
        : "ALIGNED";
  const summaryRu =
    signal === "OPTIONS_RICH_SELL_EVENT_VOL"
      ? `Опционы закладывают событийный скачок ${optPct.toFixed(2)}% против ${pmPct.toFixed(2)}% по рынку предсказаний (+${wedge.toFixed(2)} п.п.) — событийная волатильность перегрета.`
      : signal === "OPTIONS_CHEAP_BUY_EVENT_VOL"
        ? `Опционы недооценивают событие (${optPct.toFixed(2)}% против ${pmPct.toFixed(2)}% по PM, ${wedge.toFixed(2)} п.п.) — выгодна покупка событийного стрэндла/спреда.`
        : `Оценка событийного скачка опционов (${optPct.toFixed(2)}%) и PM (${pmPct.toFixed(2)}%) сбалансирована.`;

  return {
    optionsEventStdDevPct: Number(optPct.toFixed(4)),
    pmMixtureStdDevPct: Number(pmPct.toFixed(4)),
    wedgePctPoints: Number(wedge.toFixed(4)),
    signal,
    summaryRu,
  };
}

/**
 * Exact Inverse Coin-Settled Option Delta identity:
 * Delta_coin = Delta_linear - Premium_USD / Forward
 * Prevents 7-10pp delta-hedging errors on Deribit/OKX coin-settled ATM/ITM contracts.
 */
export function computeInverseCoinDelta(
  linearDelta: number,
  premiumUsd: number,
  forwardUsd: number,
): number {
  if (!Number.isFinite(linearDelta) || !Number.isFinite(premiumUsd) || !Number.isFinite(forwardUsd) || forwardUsd <= 0) {
    throw new Error("Invalid non-finite inputs for inverse coin delta.");
  }
  return linearDelta - premiumUsd / forwardUsd;
}
