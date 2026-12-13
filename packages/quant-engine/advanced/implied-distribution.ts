import { blackScholesPrice } from "../black-scholes";
import { oneTouchBarrierProbability } from "../cross-market/probabilities";
import type { ForecastIntent, NormalizedOptionContract } from "../types";
import {
  calibrateSsviSurface,
  querySsviImpliedVol,
  ssviBreedenLitzenbergerProbability,
} from "./ssvi";

export interface DensityPoint {
  priceUsd: number;
  cdfPct: number; // Q(S_T <= priceUsd) in %
  density: number; // Risk-neutral PDF height (normalized for plotting)
}

export interface MarketImpliedDistribution {
  asset: string;
  spotUsd: number;
  horizonDays: number;
  targetPrice: number;
  direction: ForecastIntent["direction"];
  atmIvPct: number;
  expectedMove1SigmaUsd: number;
  expectedMove1SigmaPct: number;
  p10Usd: number;
  p25Usd: number;
  p50Usd: number;
  p75Usd: number;
  p90Usd: number;
  /** Options-implied probability of finishing beyond targetPrice at horizon (European close) */
  probReachTargetClosePct: number;
  /** Reflection-principle probability of touching targetPrice at any point before horizon */
  probTouchTargetPct: number;
  /** Implied probability of finishing past the lead option's breakeven */
  probBreakevenPct: number | null;
  /** Skewness indicator: > 0 means downside tail is fatter than upside */
  downsideSkewRatio: number;
  /** Whether SSVI surface slices were used (vs BS ATM fallback) */
  surfaceSource: "ssvi" | "bs_atm";
  /** Concise Gorny-style factual interpretation */
  takeaway: string;
  points: DensityPoint[];
}

function interpolateQuantile(
  grid: Array<{ priceUsd: number; cdf: number }>,
  q: number,
): number {
  if (grid.length === 0) return 0;
  if (q <= grid[0].cdf) return grid[0].priceUsd;
  for (let i = 1; i < grid.length; i++) {
    if (grid[i].cdf >= q) {
      const prev = grid[i - 1];
      const cur = grid[i];
      const span = Math.max(1e-9, cur.cdf - prev.cdf);
      const t = (q - prev.cdf) / span;
      return prev.priceUsd + t * (cur.priceUsd - prev.priceUsd);
    }
  }
  return grid[grid.length - 1].priceUsd;
}

/**
 * Reconstructs the market-implied risk-neutral terminal price distribution at the user's horizon
 * using Breeden-Litzenberger differentiation over the calibrated arbitrage-free SSVI surface
 * (with variance-matched Black-Scholes fallback when fewer than 1 valid slice exists).
 */
export function buildMarketImpliedDistribution(input: {
  contracts: NormalizedOptionContract[];
  intent: ForecastIntent;
  breakevenUsd?: number | null;
  nowMs?: number;
}): MarketImpliedDistribution {
  const nowMs = input.nowMs ?? Date.now();
  const { contracts, intent } = input;
  const spot = Math.max(1e-6, intent.currentSpot);
  const horizonDays = Math.max(1, Math.round(intent.horizonDays));
  const timeYears = horizonDays / 365;

  // Find nearest ATM IV around the target horizon
  let bestDist = Infinity;
  let atmIv = intent.asset === "BTC" ? 0.58 : 0.705;
  for (const c of contracts) {
    if (c.asset !== intent.asset || c.dataStatus === "offline" || !c.markIv) continue;
    if (c.markIv <= 0.1 || c.markIv > 3.0) continue;
    const days = (c.expiryTimestampMs - nowMs) / 86_400_000;
    if (days <= 0.5) continue;
    const dist = Math.abs(Math.log(c.strike / spot)) + Math.abs(days - horizonDays) / 180;
    if (dist < bestDist) {
      bestDist = dist;
      atmIv = c.markIv;
    }
  }

  const assetContracts = contracts.filter((c) => c.asset === intent.asset);
  const ssvi =
    assetContracts.length > 0 ? calibrateSsviSurface(assetContracts, spot, nowMs) : null;
  const useSsvi = Boolean(ssvi && ssvi.slices.length > 0);

  const cdfAt = (strike: number): number => {
    const safeK = Math.max(spot * 0.02, strike);
    if (useSsvi && ssvi) {
      const p = ssviBreedenLitzenbergerProbability(ssvi, safeK, timeYears, "below");
      if (Number.isFinite(p)) return Math.min(0.999, Math.max(0.001, p));
    }
    return blackScholesPrice({
      spot,
      strike: safeK,
      timeYears,
      iv: atmIv,
      optionType: "put",
    }).probItm;
  };

  // Build monotone price grid spanning [max(spot*0.18, min(spot, target)*0.55), max(spot*2.1, target*1.45)]
  const sigmaSqrtT = atmIv * Math.sqrt(timeYears);
  const lowBound = Math.max(
    spot * 0.12,
    Math.min(spot * Math.exp(-2.4 * sigmaSqrtT), intent.targetPrice * 0.72),
  );
  const highBound = Math.max(
    spot * Math.exp(2.2 * sigmaSqrtT),
    intent.targetPrice * 1.32,
  );

  const steps = 48;
  const rawGrid: Array<{ priceUsd: number; cdf: number }> = [];
  let runningCdf = 0;
  for (let i = 0; i <= steps; i++) {
    const priceUsd = lowBound + ((highBound - lowBound) * i) / steps;
    const raw = cdfAt(priceUsd);
    runningCdf = Math.max(runningCdf, raw); // enforce strict CDF monotonicity
    rawGrid.push({ priceUsd, cdf: runningCdf });
  }

  // Numerical PDF = d(CDF)/dK via central differences
  const rawDensities = rawGrid.map((pt, idx) => {
    const prev = rawGrid[Math.max(0, idx - 1)];
    const next = rawGrid[Math.min(rawGrid.length - 1, idx + 1)];
    const dK = Math.max(1e-6, next.priceUsd - prev.priceUsd);
    const dF = Math.max(0, next.cdf - prev.cdf);
    return dF / dK;
  });
  const peakDensity = Math.max(1e-12, ...rawDensities);

  const points: DensityPoint[] = rawGrid.map((pt, idx) => ({
    priceUsd: Number(pt.priceUsd.toFixed(spot < 10 ? 3 : 0)),
    cdfPct: Number((pt.cdf * 100).toFixed(2)),
    density: Number((rawDensities[idx] / peakDensity).toFixed(4)),
  }));

  const p10Usd = interpolateQuantile(rawGrid, 0.1);
  const p25Usd = interpolateQuantile(rawGrid, 0.25);
  const p50Usd = interpolateQuantile(rawGrid, 0.5);
  const p75Usd = interpolateQuantile(rawGrid, 0.75);
  const p90Usd = interpolateQuantile(rawGrid, 0.9);

  const isBearish = intent.direction === "bearish" || intent.targetPrice < spot;
  const cdfTarget = cdfAt(intent.targetPrice);
  const probReachTargetClose = isBearish ? cdfTarget : 1 - cdfTarget;
  const touchIv =
    useSsvi && ssvi
      ? querySsviImpliedVol(ssvi, Math.max(spot * 0.05, intent.targetPrice), timeYears)
      : atmIv;
  const rawTouch = oneTouchBarrierProbability({
    spot,
    barrier: intent.targetPrice,
    timeYears,
    iv: Number.isFinite(touchIv) && touchIv > 0.05 ? touchIv : atmIv,
  });
  const probTouchTarget = Math.min(0.999, Math.max(probReachTargetClose, rawTouch));

  const probBreakevenPct =
    typeof input.breakevenUsd === "number" && input.breakevenUsd > 0
      ? (isBearish ? cdfAt(input.breakevenUsd) : 1 - cdfAt(input.breakevenUsd)) * 100
      : null;

  const expectedMove1SigmaUsd = spot * sigmaSqrtT;
  const expectedMove1SigmaPct = sigmaSqrtT * 100;

  // Compare left-tail vs right-tail width from median
  const leftSpan = Math.max(1e-6, (p50Usd - p10Usd) / spot);
  const rightSpan = Math.max(1e-6, (p90Usd - p50Usd) / spot);
  const downsideSkewRatio = Number((leftSpan / rightSpan).toFixed(2));

  const fmtP = (v: number) =>
    v < 10 ? `$${v.toFixed(2)}` : `$${Math.round(v).toLocaleString("en-US")}`;
  const closePct = probReachTargetClose * 100;
  const touchPct = probTouchTarget * 100;

  const takeaway =
    closePct < 15
      ? `Options price ${intent.asset} finishing ${isBearish ? "below" : "above"} ${fmtP(intent.targetPrice)} as a ${closePct.toFixed(1)}% tail event (${touchPct.toFixed(1)}% chance of touching before day ${horizonDays}). Half of market probability sits inside ${fmtP(p25Usd)}–${fmtP(p75Usd)}.`
      : closePct < 35
        ? `Options give your ${fmtP(intent.targetPrice)} target a ${closePct.toFixed(1)}% close probability (${touchPct.toFixed(1)}% One-Touch). The middle 50% range is ${fmtP(p25Usd)}–${fmtP(p75Usd)} with a ±${expectedMove1SigmaPct.toFixed(0)}% 1σ expected move.`
        : `Your ${fmtP(intent.targetPrice)} target sits inside the main options bell curve (${closePct.toFixed(1)}% close odds; ${touchPct.toFixed(1)}% One-Touch), where spreads and outright options price closely to binary markets.`;

  return {
    asset: intent.asset,
    spotUsd: spot,
    horizonDays,
    targetPrice: intent.targetPrice,
    direction: intent.direction,
    atmIvPct: Number((atmIv * 100).toFixed(1)),
    expectedMove1SigmaUsd: Number(expectedMove1SigmaUsd.toFixed(spot < 10 ? 3 : 0)),
    expectedMove1SigmaPct: Number(expectedMove1SigmaPct.toFixed(1)),
    p10Usd: Number(p10Usd.toFixed(spot < 10 ? 3 : 0)),
    p25Usd: Number(p25Usd.toFixed(spot < 10 ? 3 : 0)),
    p50Usd: Number(p50Usd.toFixed(spot < 10 ? 3 : 0)),
    p75Usd: Number(p75Usd.toFixed(spot < 10 ? 3 : 0)),
    p90Usd: Number(p90Usd.toFixed(spot < 10 ? 3 : 0)),
    probReachTargetClosePct: Number(closePct.toFixed(1)),
    probTouchTargetPct: Number(touchPct.toFixed(1)),
    probBreakevenPct: probBreakevenPct !== null ? Number(probBreakevenPct.toFixed(1)) : null,
    downsideSkewRatio,
    surfaceSource: useSsvi ? "ssvi" : "bs_atm",
    takeaway,
    points,
  };
}
