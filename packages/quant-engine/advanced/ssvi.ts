import { blackScholesPrice } from "../black-scholes";
import type { NormalizedOptionContract, OptionType } from "../types";

export interface RawSviParams {
  a: number;
  b: number;
  rho: number;
  m: number;
  sigma: number;
}

export type SsviCurvatureModel = "power_law" | "heston";

export interface SsviSliceParams {
  expiryDate: string;
  timeYears: number;
  forwardUsd: number;
  theta: number; // ATM total implied variance = sigma_ATM^2 * T
  rho: number; // (-1, 1)
  model: SsviCurvatureModel;
  eta?: number; // power-law
  gamma?: number; // power-law (0 < gamma <= 0.5)
  lambda?: number; // heston-like (lambda >= (1 + |rho|) / 4)
}

export interface DurrlemanCheckResult {
  isArbitrageFree: boolean;
  minG: number;
  minGAtK: number;
  minW: number;
  reasons: string[];
}

export interface CalibratedSsviSlice {
  params: SsviSliceParams;
  phi: number;
  rawSvi: RawSviParams;
  durrleman: DurrlemanCheckResult;
  atmIv: number;
}

export interface CalibratedSsviSurface {
  asset: string;
  spotUsd: number;
  slices: CalibratedSsviSlice[];
  calendarArbitrageFree: boolean;
  allSlicesValid: boolean;
  calibratedAtMs: number;
}

/**
 * Exact Raw SVI total implied variance w(k) and analytical first/second derivatives.
 */
export function rawSviDerivatives(
  k: number,
  params: RawSviParams,
): { w: number; wp: number; wpp: number } {
  const { a, b, rho, m, sigma } = params;
  const x = k - m;
  const s = Math.sqrt(x * x + sigma * sigma);
  const w = a + b * (rho * x + s);
  const wp = b * (rho + x / s);
  const wpp = (b * sigma * sigma) / (s * s * s);
  return { w, wp, wpp };
}

/**
 * Durrleman's butterfly arbitrage density function g(k).
 * Risk-neutral density is non-negative everywhere iff g(k) >= 0 and w(k) > 0.
 */
export function durrlemanG(k: number, w: number, wp: number, wpp: number): number {
  if (w <= 1e-12) return -1;
  const term1 = 1 - (k * wp) / (2 * w);
  return term1 * term1 - ((wp * wp) / 4) * (1 / w + 0.25) + wpp / 2;
}

/**
 * Validates a Raw SVI slice against Durrleman's condition across an extended wing grid.
 */
export function validateRawSviDurrleman(
  params: RawSviParams,
  kRange: [number, number] = [-1.5, 1.5],
  steps = 400,
): DurrlemanCheckResult {
  const reasons: string[] = [];
  if (params.b < 0) reasons.push("Negative SVI slope b < 0");
  if (Math.abs(params.rho) >= 1) reasons.push("Correlation |rho| >= 1");
  if (params.sigma <= 0) reasons.push("Non-positive SVI sigma <= 0");

  // Extend listed wings by 50% to enforce clean asymptotic behavior
  const span = kRange[1] - kRange[0];
  const kMin = kRange[0] - 0.5 * span;
  const kMax = kRange[1] + 0.5 * span;

  let minG = Infinity;
  let minGAtK = 0;
  let minW = Infinity;

  for (let i = 0; i <= steps; i++) {
    const k = kMin + ((kMax - kMin) * i) / steps;
    const { w, wp, wpp } = rawSviDerivatives(k, params);
    if (w < minW) minW = w;
    const g = durrlemanG(k, w, wp, wpp);
    if (g < minG) {
      minG = g;
      minGAtK = k;
    }
  }

  if (minW <= 0) {
    reasons.push(`Negative total variance detected (min w = ${minW.toFixed(6)})`);
  }
  if (minG < -1e-9) {
    reasons.push(
      `Butterfly arbitrage detected: min g(k) = ${minG.toFixed(6)} at k = ${minGAtK.toFixed(3)}`,
    );
  }

  return {
    isArbitrageFree: reasons.length === 0 && minG >= 0 && minW > 0,
    minG,
    minGAtK,
    minW,
    reasons,
  };
}

/**
 * Power-law SSVI curvature phi(theta) = eta * theta^(-gamma) * (1 + theta)^(gamma - 1).
 */
export function ssviPhiPowerLaw(theta: number, eta: number, gamma: number): number {
  return eta * Math.pow(theta, -gamma) * Math.pow(1 + theta, gamma - 1);
}

/**
 * Heston-like SSVI curvature phi(theta) = (1/(lambda*theta)) * (1 - (1 - exp(-lambda*theta))/(lambda*theta)).
 */
export function ssviPhiHeston(theta: number, lambda: number): number {
  const x = lambda * theta;
  if (x < 1e-6) return 0.5;
  return (1 / x) * (1 - (1 - Math.exp(-x)) / x);
}

/**
 * Exact Gatheral-Jacquier projection of an SSVI slice into Raw SVI parameters.
 */
export function projectSsviToRawSvi(
  theta: number,
  phi: number,
  rho: number,
): RawSviParams {
  const oneMinusRho2 = 1 - rho * rho;
  return {
    a: (theta * oneMinusRho2) / 2,
    b: (theta * phi) / 2,
    rho,
    m: -rho / phi,
    sigma: Math.sqrt(Math.max(1e-12, oneMinusRho2)) / phi,
  };
}

/**
 * Direct SSVI total variance evaluation w(k, theta).
 */
export function ssviTotalVariance(
  k: number,
  theta: number,
  phi: number,
  rho: number,
): number {
  const z = phi * k + rho;
  return (theta / 2) * (1 + rho * phi * k + Math.sqrt(z * z + (1 - rho * rho)));
}

/**
 * Validates SSVI parameters against sufficient static-arbitrage construction bounds
 * AND Durrleman's butterfly condition across extended strike wings.
 */
export function validateAndBuildSsviSlice(
  params: SsviSliceParams,
  kRange: [number, number] = [-1.0, 1.0],
): CalibratedSsviSlice {
  const constructionErrors: string[] = [];
  if (params.theta <= 0) constructionErrors.push("theta must be > 0");
  if (Math.abs(params.rho) >= 1) constructionErrors.push("|rho| must be < 1");

  let phi = 1;
  if (params.model === "power_law") {
    const eta = params.eta ?? 1.0;
    const gamma = params.gamma ?? 0.45;
    if (gamma <= 0 || gamma > 0.5) {
      constructionErrors.push(`Power-law gamma=${gamma} violates 0 < gamma <= 0.5`);
    }
    const bound = eta * (1 + Math.abs(params.rho));
    if (bound > 2 + 1e-9) {
      constructionErrors.push(
        `Power-law bound violated: eta*(1+|rho|) = ${bound.toFixed(3)} > 2`,
      );
    }
    phi = ssviPhiPowerLaw(Math.max(1e-6, params.theta), eta, gamma);
  } else {
    const lambda = params.lambda ?? 1.0;
    const minLambda = (1 + Math.abs(params.rho)) / 4;
    if (lambda < minLambda - 1e-9) {
      constructionErrors.push(
        `Heston-like bound violated: lambda=${lambda.toFixed(3)} < (1+|rho|)/4=${minLambda.toFixed(3)}`,
      );
    }
    phi = ssviPhiHeston(Math.max(1e-6, params.theta), lambda);
  }

  const rawSvi = projectSsviToRawSvi(params.theta, Math.max(1e-6, phi), params.rho);
  const durr = validateRawSviDurrleman(rawSvi, kRange);
  const combinedReasons = [...constructionErrors, ...durr.reasons];

  return {
    params,
    phi,
    rawSvi,
    durrleman: {
      ...durr,
      isArbitrageFree: combinedReasons.length === 0 && durr.isArbitrageFree,
      reasons: combinedReasons,
    },
    atmIv: Math.sqrt(Math.max(1e-6, params.theta / Math.max(1e-6, params.timeYears))),
  };
}

/**
 * Inverts Black-Scholes option price to implied volatility via Newton-Raphson with bisection fallback.
 */
export function invertImpliedVol(input: {
  price: number;
  spot: number;
  strike: number;
  timeYears: number;
  optionType: OptionType;
  rate?: number;
}): number | null {
  const { price, spot, strike, timeYears, optionType, rate = 0 } = input;
  if (price <= 0 || spot <= 0 || strike <= 0 || timeYears <= 1e-6) return null;

  const intrinsic =
    optionType === "put" ? Math.max(strike - spot, 0) : Math.max(spot - strike, 0);
  if (price < intrinsic - 1e-6) return null;

  let lo = 0.02;
  let hi = 4.0;
  let vol = 0.7;

  for (let i = 0; i < 40; i++) {
    const bs = blackScholesPrice({ spot, strike, timeYears, iv: vol, optionType, rate });
    const diff = bs.price - price;
    if (Math.abs(diff) < 1e-6) return vol;

    if (diff > 0) {
      hi = vol;
    } else {
      lo = vol;
    }

    const vegaRaw = bs.vegaPer1Pct * 100;
    if (vegaRaw > 1e-5) {
      const newton = vol - diff / vegaRaw;
      if (newton > lo && newton < hi) {
        vol = newton;
        continue;
      }
    }
    vol = 0.5 * (lo + hi);
  }
  return vol;
}

/**
 * Calibrates an arbitrage-free SSVI surface across listed option expiries with
 * guaranteed calendar monotonicity (d_theta/dt >= 0) and Durrleman validation.
 */
export function calibrateSsviSurface(
  contracts: NormalizedOptionContract[],
  spotUsd: number,
  nowMs = Date.now(),
): CalibratedSsviSurface {
  const asset = contracts[0]?.asset ?? "ETH";
  const byExpiry = new Map<string, NormalizedOptionContract[]>();

  for (const c of contracts) {
    if (c.dataStatus === "offline" || c.expiryTimestampMs <= nowMs) continue;
    const arr = byExpiry.get(c.expiryDate) ?? [];
    arr.push(c);
    byExpiry.set(c.expiryDate, arr);
  }

  const sortedExpiries = [...byExpiry.entries()]
    .map(([expiryDate, list]) => ({
      expiryDate,
      timeYears: Math.max(0.5, (list[0].expiryTimestampMs - nowMs) / 86_400_000) / 365,
      list,
    }))
    .sort((a, b) => a.timeYears - b.timeYears);

  const slices: CalibratedSsviSlice[] = [];
  let prevTheta = 0;

  for (const exp of sortedExpiries) {
    // Estimate ATM IV from nearest-to-spot contracts
    const withIv = exp.list
      .map((c) => {
        const mid =
          c.bestBidUsd && c.bestAskUsd
            ? (c.bestBidUsd + c.bestAskUsd) / 2
            : c.markPriceUsd ?? c.bestAskUsd ?? 0;
        const iv =
          c.markIv && c.markIv > 0.05 && c.markIv < 3.5
            ? c.markIv
            : invertImpliedVol({
                price: mid,
                spot: spotUsd,
                strike: c.strike,
                timeYears: exp.timeYears,
                optionType: c.optionType,
              });
        return iv ? { k: Math.log(c.strike / spotUsd), iv } : null;
      })
      .filter((x): x is { k: number; iv: number } => x !== null);

    const atmRow = [...withIv].sort((a, b) => Math.abs(a.k) - Math.abs(b.k))[0];
    const atmIv = atmRow?.iv ?? (asset === "BTC" ? 0.58 : 0.705);

    // Enforce strict calendar monotonicity: theta(t) >= prevTheta + epsilon
    const rawTheta = atmIv * atmIv * exp.timeYears;
    const theta = Math.max(rawTheta, prevTheta + 1e-4);
    prevTheta = theta;

    // Estimate skew correlation rho from OTM put vs OTM call wings (clamped safely to [-0.65, 0.35])
    const putWing = withIv.filter((p) => p.k < -0.15 && p.k > -0.6);
    const callWing = withIv.filter((p) => p.k > 0.15 && p.k < 0.6);
    const avgPutIv =
      putWing.length > 0 ? putWing.reduce((s, x) => s + x.iv, 0) / putWing.length : atmIv + 0.04;
    const avgCallIv =
      callWing.length > 0 ? callWing.reduce((s, x) => s + x.iv, 0) / callWing.length : atmIv;
    const rawRho = (avgCallIv - avgPutIv) * 3.0;
    const rho = Math.max(-0.6, Math.min(0.3, Number.isFinite(rawRho) ? rawRho : -0.3));

    // Guarantee Gatheral-Jacquier no-arbitrage bound eta * (1 + |rho|) <= 1.85 < 2.0
    const eta = Math.min(1.15, 1.8 / (1 + Math.abs(rho)));
    const gamma = 0.45;

    const slice = validateAndBuildSsviSlice({
      expiryDate: exp.expiryDate,
      timeYears: exp.timeYears,
      forwardUsd: spotUsd,
      theta,
      rho,
      model: "power_law",
      eta,
      gamma,
    });
    slices.push(slice);
  }

  let calendarArbitrageFree = true;
  for (let i = 1; i < slices.length; i++) {
    if (slices[i].params.theta < slices[i - 1].params.theta - 1e-9) {
      calendarArbitrageFree = false;
    }
  }

  return {
    asset,
    spotUsd,
    slices,
    calendarArbitrageFree,
    allSlicesValid: slices.every((s) => s.durrleman.isArbitrageFree),
    calibratedAtMs: nowMs,
  };
}

/**
 * Evaluates smooth implied volatility from a calibrated SSVI surface at any (strike, timeYears)
 * using linear interpolation in total variance w(k, t) between adjacent maturities.
 */
export function querySsviImpliedVol(
  surface: CalibratedSsviSurface,
  strike: number,
  timeYears: number,
): number {
  if (surface.slices.length === 0 || strike <= 0 || timeYears <= 1e-6) {
    return 0.7;
  }
  const k = Math.log(strike / surface.spotUsd);
  const slices = surface.slices;

  if (timeYears <= slices[0].params.timeYears) {
    const s = slices[0];
    const w = ssviTotalVariance(k, s.params.theta, s.phi, s.params.rho);
    return Math.sqrt(Math.max(1e-4, w / s.params.timeYears));
  }
  const last = slices[slices.length - 1];
  if (timeYears >= last.params.timeYears) {
    const w = ssviTotalVariance(k, last.params.theta, last.phi, last.params.rho);
    return Math.sqrt(Math.max(1e-4, w / last.params.timeYears));
  }

  for (let i = 0; i < slices.length - 1; i++) {
    const a = slices[i];
    const b = slices[i + 1];
    if (timeYears >= a.params.timeYears && timeYears <= b.params.timeYears) {
      const alpha =
        (timeYears - a.params.timeYears) /
        Math.max(1e-9, b.params.timeYears - a.params.timeYears);
      const wa = ssviTotalVariance(k, a.params.theta, a.phi, a.params.rho);
      const wb = ssviTotalVariance(k, b.params.theta, b.phi, b.params.rho);
      const wInterp = wa + alpha * (wb - wa);
      return Math.sqrt(Math.max(1e-4, wInterp / timeYears));
    }
  }
  return 0.7;
}

/**
 * Smooth Breeden-Litzenberger digital probability read directly from a calibrated
 * arbitrage-free SSVI surface (eliminates raw orderbook noise & negative densities).
 */
export function ssviBreedenLitzenbergerProbability(
  surface: CalibratedSsviSurface,
  strike: number,
  timeYears: number,
  direction: "below" | "above",
  rate = 0,
): number {
  const dK = Math.max(strike * 0.005, 0.25);
  const kLo = Math.max(1e-4, strike - dK);
  const kHi = strike + dK;
  const ivLo = querySsviImpliedVol(surface, kLo, timeYears);
  const ivHi = querySsviImpliedVol(surface, kHi, timeYears);
  const discount = Math.exp(rate * timeYears);

  if (direction === "below") {
    const pHi = blackScholesPrice({
      spot: surface.spotUsd,
      strike: kHi,
      timeYears,
      iv: ivHi,
      optionType: "put",
      rate,
    }).price;
    const pLo = blackScholesPrice({
      spot: surface.spotUsd,
      strike: kLo,
      timeYears,
      iv: ivLo,
      optionType: "put",
      rate,
    }).price;
    return Math.min(0.999, Math.max(0.001, discount * ((pHi - pLo) / (kHi - kLo))));
  }

  const cLo = blackScholesPrice({
    spot: surface.spotUsd,
    strike: kLo,
    timeYears,
    iv: ivLo,
    optionType: "call",
    rate,
  }).price;
  const cHi = blackScholesPrice({
    spot: surface.spotUsd,
    strike: kHi,
    timeYears,
    iv: ivHi,
    optionType: "call",
    rate,
  }).price;
  return Math.min(0.999, Math.max(0.001, discount * ((cLo - cHi) / (kHi - kLo))));
}
