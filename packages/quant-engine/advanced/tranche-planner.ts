import Decimal from "decimal.js";
import { blackScholesPrice, defaultEarlyExitIvShift } from "../black-scholes";
import type { ContractValuation, ForecastIntent } from "../types";
import type { DealerGammaRegime } from "./gex";

export interface EntryTranche {
  step: 1 | 2 | 3;
  label: string;
  allocationPct: number;
  budgetUsd: number;
  triggerSpotUsd: number;
  estOptionPriceUsd: number;
  estContracts: number;
  rationale: string;
}

export interface ExecutionPlaybook {
  contractSymbol: string;
  venueName: string;
  totalBudgetUsd: number;
  /** Exact daily theta bleed on the full position in USD/day (negative = time decay cost) */
  positionThetaUsdPerDay: number;
  /** Days elapsed before time decay accelerates sharply (~55% of DTE or 21d left) */
  thetaCliffDay: number;
  /** Spot price at midpoint (day T/2) where the option reaches +100% (2x) so you can sell half */
  midpointDay: number;
  doubleUpSpotAtMidpointUsd: number | null;
  /** Blended average entry price across all 3 tranches vs lump-sum entry */
  trancheBlendedAvgPriceUsd: number;
  lumpSumAllInPriceUsd: number;
  tranchePriceImprovementPct: number;
  tranches: EntryTranche[];
  exitRuleSummary: string;
}

/**
 * Finds the spot price at `evalDaysRemaining` where Black-Scholes option value equals `targetOptionUsd`
 * via deterministic monotone bisection (40 iterations -> < 1e-9 relative accuracy).
 */
function solveSpotForOptionValue(params: {
  optionType: "put" | "call";
  strike: number;
  spot: number;
  daysRemaining: number;
  iv: number;
  targetOptionUsd: number;
}): number | null {
  const { optionType, strike, spot, daysRemaining, iv, targetOptionUsd } = params;
  if (targetOptionUsd <= 0 || spot <= 0 || strike <= 0) return null;
  const timeYears = Math.max(0.25, daysRemaining) / 365;

  const valAt = (s: number) =>
    blackScholesPrice({
      spot: s,
      strike,
      timeYears,
      iv,
      optionType,
    }).price;

  if (optionType === "put") {
    // Put value decreases strictly with spot: search [spot * 0.05, spot * 1.1]
    let lo = Math.max(0.01, strike * 0.02);
    let hi = spot * 1.1;
    if (valAt(lo) < targetOptionUsd) return null;
    if (valAt(hi) >= targetOptionUsd) return hi;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (valAt(mid) >= targetOptionUsd) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return (lo + hi) / 2;
  }

  // Call value increases strictly with spot: search [spot * 0.9, max(spot * 4, strike * 3)]
  let lo = spot * 0.9;
  let hi = Math.max(spot * 4, strike * 3);
  if (valAt(hi) < targetOptionUsd) return null;
  if (valAt(lo) >= targetOptionUsd) return lo;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (valAt(mid) >= targetOptionUsd) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return (lo + hi) / 2;
}

/**
 * Builds a deterministic 3-Tranche Entry, Theta-Burn & 2x Early-Exit Playbook
 * adapted to live Dealer GEX regime and exact Decimal budget splits.
 */
export function buildExecutionPlaybook(input: {
  valuation: ContractValuation;
  intent: ForecastIntent;
  gexRegime?: DealerGammaRegime;
}): ExecutionPlaybook {
  const { valuation, intent, gexRegime = "neutral" } = input;
  const c = valuation.contract;
  const spot = c.spotIndexUsd || intent.currentSpot;
  const totalBudget = new Decimal(Math.max(1, valuation.execution.totalSpentUsd || intent.budgetUsd));
  const lumpSumUnit = Math.max(0.01, valuation.execution.allInPricePerContractUsd);
  const markIv = c.markIv && c.markIv > 0.05 ? c.markIv : 0.7;
  const isPut = c.optionType === "put";
  const dte = Math.max(2, Math.round(valuation.daysToExpiry));

  // Regime-aware split: in negative gamma (fast breakouts), front-load Tranche 1 (50/30/20);
  // in positive gamma (choppy range), wait more for counter-trend pullbacks (35/40/25).
  const weights: [number, number, number] =
    gexRegime === "negative_breakout"
      ? [50, 30, 20]
      : gexRegime === "positive_dampening"
        ? [35, 40, 25]
        : [40, 35, 25];

  const b1 = totalBudget.mul(weights[0]).div(100).toDecimalPlaces(2);
  const b2 = totalBudget.mul(weights[1]).div(100).toDecimalPlaces(2);
  const b3 = totalBudget.minus(b1).minus(b2).toDecimalPlaces(2);

  // Trigger 1: Now (at spot)
  const trigger1Spot = spot;
  const price1 = lumpSumUnit;

  // Trigger 2: Counter-trend bounce (+4.5% for Put, -4.5% for Call) ~5 days later
  const trigger2Spot = isPut ? spot * 1.045 : spot * 0.955;
  const bs2 = blackScholesPrice({
    spot: trigger2Spot,
    strike: c.strike,
    timeYears: Math.max(1, dte - 5) / 365,
    iv: Math.max(0.15, markIv * 0.96),
    optionType: c.optionType,
  }).price;
  const price2 = Math.max(lumpSumUnit * 0.55, Math.min(lumpSumUnit * 0.95, bs2 || lumpSumUnit * 0.82));

  // Trigger 3: Deeper pullback (+9% for Put, -9% for Call) OR trend confirmation reserve
  const trigger3Spot = isPut ? spot * 1.09 : spot * 0.91;
  const bs3 = blackScholesPrice({
    spot: trigger3Spot,
    strike: c.strike,
    timeYears: Math.max(1, dte - 10) / 365,
    iv: Math.max(0.15, markIv * 0.94),
    optionType: c.optionType,
  }).price;
  const price3 = Math.max(lumpSumUnit * 0.45, Math.min(price2 * 0.94, bs3 || lumpSumUnit * 0.72));

  const q1 = b1.div(price1);
  const q2 = b2.div(price2);
  const q3 = b3.div(price3);
  const totalQ = q1.plus(q2).plus(q3);
  const blendedAvg = totalQ.gt(0) ? totalBudget.div(totalQ).toNumber() : lumpSumUnit;
  const improvementPct =
    lumpSumUnit > 0 ? ((lumpSumUnit - blendedAvg) / lumpSumUnit) * 100 : 0;

  const fmtSpot = (v: number) =>
    v < 10 ? `$${v.toFixed(2)}` : `$${Math.round(v).toLocaleString("en-US")}`;

  const tranches: EntryTranche[] = [
    {
      step: 1,
      label: "Tranche 1 · Starter Fill",
      allocationPct: weights[0],
      budgetUsd: b1.toNumber(),
      triggerSpotUsd: Number(trigger1Spot.toFixed(spot < 10 ? 2 : 0)),
      estOptionPriceUsd: Number(price1.toFixed(2)),
      estContracts: Number(q1.toFixed(3)),
      rationale:
        gexRegime === "negative_breakout"
          ? "Front-loaded (negative GEX): enter half immediately so a fast breakout does not leave you unhedged."
          : "Place a limit order near mid/ask today so you hold exposure if the move starts without a bounce.",
    },
    {
      step: 2,
      label: "Tranche 2 · Pullback Add",
      allocationPct: weights[1],
      budgetUsd: b2.toNumber(),
      triggerSpotUsd: Number(trigger2Spot.toFixed(spot < 10 ? 2 : 0)),
      estOptionPriceUsd: Number(price2.toFixed(2)),
      estContracts: Number(q2.toFixed(3)),
      rationale: `Resting limit if ${c.asset} ${isPut ? "bounces" : "dips"} to ${fmtSpot(trigger2Spot)} — reprices premium ~${Math.max(5, Math.round((1 - price2 / price1) * 100))}% cheaper.`,
    },
    {
      step: 3,
      label: "Tranche 3 · Deep Dip / Reserve",
      allocationPct: weights[2],
      budgetUsd: b3.toNumber(),
      triggerSpotUsd: Number(trigger3Spot.toFixed(spot < 10 ? 2 : 0)),
      estOptionPriceUsd: Number(price3.toFixed(2)),
      estContracts: Number(q3.toFixed(3)),
      rationale: `Keep dry powder for ${fmtSpot(trigger3Spot)} or deploy only if IV compresses; skip if target breaks early.`,
    },
  ];

  // Theta burn and 2x early-exit midpoint trigger
  const positionThetaUsdPerDay =
    valuation.greeks.thetaPerDay * valuation.execution.filledContracts;
  const thetaCliffDay = Math.max(1, Math.min(dte - 1, Math.round(Math.max(dte * 0.55, dte - 21))));
  const midpointDay = Math.max(1, Math.min(dte - 1, Math.round(intent.horizonDays * 0.5)));
  const remainingAtMid = Math.max(1, dte - midpointDay);
  const earlyExitIv = Math.max(
    0.15,
    markIv + defaultEarlyExitIvShift(spot, intent.targetPrice) * 0.5,
  );

  const doubleUpSpot = solveSpotForOptionValue({
    optionType: c.optionType,
    strike: c.strike,
    spot,
    daysRemaining: remainingAtMid,
    iv: earlyExitIv,
    targetOptionUsd: lumpSumUnit * 2,
  });

  const exitRuleSummary = doubleUpSpot
    ? `At day ${midpointDay}, if ${c.asset} reaches ${fmtSpot(doubleUpSpot)}, this option doubles (+100%) — sell 50% to pull your original $${Math.round(totalBudget.toNumber()).toLocaleString("en-US")} off the table and hold the rest risk-free. Avoid holding dead OTM contracts past day ${thetaCliffDay} when theta burn accelerates.`
    : `Daily time decay costs ~$${Math.abs(positionThetaUsdPerDay).toFixed(2)}/day now and accelerates past day ${thetaCliffDay}. Review exit before the final 3 weeks of expiry.`;

  return {
    contractSymbol: c.symbol,
    venueName: c.venueName,
    totalBudgetUsd: totalBudget.toNumber(),
    positionThetaUsdPerDay: Number(positionThetaUsdPerDay.toFixed(2)),
    thetaCliffDay,
    midpointDay,
    doubleUpSpotAtMidpointUsd:
      doubleUpSpot !== null ? Number(doubleUpSpot.toFixed(spot < 10 ? 2 : 0)) : null,
    trancheBlendedAvgPriceUsd: Number(blendedAvg.toFixed(2)),
    lumpSumAllInPriceUsd: Number(lumpSumUnit.toFixed(2)),
    tranchePriceImprovementPct: Number(Math.max(0, improvementPct).toFixed(1)),
    tranches,
    exitRuleSummary,
  };
}
