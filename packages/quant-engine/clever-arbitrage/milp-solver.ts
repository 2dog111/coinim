import Decimal from "decimal.js";
import type { DiscreteOrderLeg, PriceGridPoint } from "./types";

/**
 * Builds the exact terminal spot price grid S_T in [0 .. 3*S0] containing EVERY kink
 * and discontinuity: 0, all option strikes K_j, all bucket boundaries B_k - 0.01,
 * B_k, B_k + 0.01, midpoints, and upper tail 3*S0.
 */
export function buildDiscontinuityPriceGrid(
  spot0: number,
  legs: DiscreteOrderLeg[],
): number[] {
  const pts = new Set<number>();
  pts.add(0);
  pts.add(Number((spot0 * 3).toFixed(2)));
  pts.add(Number(spot0.toFixed(2)));

  for (const leg of legs) {
    if (leg.strike !== undefined && leg.strike > 0) {
      pts.add(Number(Math.max(0, leg.strike - 0.01).toFixed(2)));
      pts.add(Number(leg.strike.toFixed(2)));
      pts.add(Number((leg.strike + 0.01).toFixed(2)));
    }
    if (leg.bucketLow !== undefined && leg.bucketLow > 0) {
      pts.add(Number(Math.max(0, leg.bucketLow - 0.01).toFixed(2)));
      pts.add(Number(leg.bucketLow.toFixed(2)));
      pts.add(Number((leg.bucketLow + 0.01).toFixed(2)));
    }
    if (leg.bucketHigh !== undefined && leg.bucketHigh > 0) {
      pts.add(Number(Math.max(0, leg.bucketHigh - 0.01).toFixed(2)));
      pts.add(Number(leg.bucketHigh.toFixed(2)));
      pts.add(Number((leg.bucketHigh + 0.01).toFixed(2)));
    }
    if (leg.bucketLow !== undefined && leg.bucketHigh !== undefined) {
      pts.add(Number(((leg.bucketLow + leg.bucketHigh) / 2).toFixed(2)));
    }
  }

  const sorted = [...pts].sort((a, b) => a - b);
  // Add midpoints between adjacent critical points to catch any interior trough
  const withMidpoints = new Set<number>(sorted);
  for (let i = 0; i < sorted.length - 1; i++) {
    const mid = Number(((sorted[i] + sorted[i + 1]) / 2).toFixed(2));
    withMidpoints.add(mid);
  }
  return [...withMidpoints].sort((a, b) => a - b);
}

/**
 * Exact Decimal fee calculator per leg including CEX fee caps, Opinion $0.25 floor,
 * Derive V3 $0.50 base fee, and PM parabolic P*(1-P) taker fee vs 0% Maker.
 */
export function computeLegFeeDecimal(leg: DiscreteOrderLeg, qty: Decimal): Decimal {
  if (qty.lte(0)) return new Decimal(0);
  if (leg.isMaker) return new Decimal(0);

  const price = new Decimal(leg.priceUsd);
  const fixedFee = new Decimal(leg.fixedFeeUsd ?? "0");
  const minFloor = new Decimal(leg.minFeeFloorUsd ?? "0");
  const rate = new Decimal(leg.takerFeeRate ?? "0");

  let variableFee: Decimal;
  if (leg.kind === "option_call" || leg.kind === "option_put") {
    const spot = new Decimal(leg.spotIndexUsd ?? leg.strike ?? "0");
    const uncapped = spot.mul(rate).mul(qty);
    const capPct = new Decimal(leg.feeCapPct ?? "0.125");
    const capped = price.mul(capPct).mul(qty);
    variableFee = Decimal.min(uncapped, capped);
  } else {
    // Prediction markets parabolic fee: rate * qty * P * (1 - P)
    const pClamped = Decimal.min(1, Decimal.max(0, price));
    variableFee = rate.mul(qty).mul(pClamped).mul(new Decimal(1).minus(pClamped));
  }

  return Decimal.max(minFloor, variableFee.plus(fixedFee));
}

/**
 * Exact Decimal terminal payoff of 1 unit of a leg at terminal price S_T.
 */
export function legUnitPayoffAtSpot(leg: DiscreteOrderLeg, spotT: number): Decimal {
  const s = new Decimal(spotT);
  const mult = new Decimal(leg.payoutMultiplier ?? "1");

  switch (leg.kind) {
    case "option_call": {
      const k = new Decimal(leg.strike ?? 0);
      return Decimal.max(0, s.minus(k)).mul(mult);
    }
    case "option_put": {
      const k = new Decimal(leg.strike ?? 0);
      return Decimal.max(0, k.minus(s)).mul(mult);
    }
    case "pm_yes_european": {
      const k = new Decimal(leg.strike ?? 0);
      return s.lte(k) ? mult : new Decimal(0);
    }
    case "pm_no_european": {
      const k = new Decimal(leg.strike ?? 0);
      return s.gt(k) ? mult : new Decimal(0);
    }
    case "pm_yes_bucket": {
      const lo = new Decimal(leg.bucketLow ?? 0);
      const hi = new Decimal(leg.bucketHigh ?? 0);
      return s.gte(lo) && s.lte(hi) ? mult : new Decimal(0);
    }
    case "pm_no_bucket": {
      const lo = new Decimal(leg.bucketLow ?? 0);
      const hi = new Decimal(leg.bucketHigh ?? 0);
      return s.lt(lo) || s.gt(hi) ? mult : new Decimal(0);
    }
    case "pm_yes_onetouch":
    case "pm_no_onetouch": {
      // One-Touch evaluated separately in Calendar Barrier Dominance; terminal fallback
      const k = new Decimal(leg.strike ?? 0);
      const hit = s.lte(k);
      return (leg.kind === "pm_yes_onetouch" ? hit : !hit) ? mult : new Decimal(0);
    }
  }
}

export interface MilpPortfolioCandidate {
  legs: Array<{
    leg: DiscreteOrderLeg;
    quantity: Decimal;
    cashOutlayUsd: Decimal;
    feeUsd: Decimal;
  }>;
  totalCapitalUsd: Decimal;
  totalFeesUsd: Decimal;
  minNetPnlUsd: Decimal;
  maxNetPnlUsd: Decimal;
  worstSpotT: number;
  bestSpotT: number;
  gridPoints: PriceGridPoint[];
  isStrictZeroLoss: boolean;
  worstRoiPct: Decimal;
  maxRoiPct: Decimal;
  lpContinuousWasPositive?: boolean;
  rejectedByDiscreteOrFees?: boolean;
}

/**
 * Evaluates a discrete-lot multi-leg portfolio across the full discontinuity price grid
 * using 100% exact Decimal arithmetic (no float rounding bugs in lockCost < 1.00!).
 */
export function evaluateDiscretePortfolioExact(params: {
  spot0: number;
  allocations: Array<{ leg: DiscreteOrderLeg; rawUnits: Decimal }>;
  snapToDiscreteLot?: boolean;
}): MilpPortfolioCandidate {
  const { spot0, allocations, snapToDiscreteLot = true } = params;

  const realized = allocations.map(({ leg, rawUnits }) => {
    const step = new Decimal(leg.lotStep || "1");
    const minLot = new Decimal(leg.minLot || leg.lotStep || "1");
    const avail = new Decimal(leg.availableUnits || "0");
    let qty = snapToDiscreteLot
      ? rawUnits.div(step).floor().mul(step)
      : rawUnits;
    if (qty.gt(avail)) {
      qty = snapToDiscreteLot ? avail.div(step).floor().mul(step) : avail;
    }
    if (qty.lt(minLot)) {
      qty = snapToDiscreteLot ? minLot : rawUnits;
    }
    const price = new Decimal(leg.priceUsd);
    const feeUsd = computeLegFeeDecimal(leg, qty);
    // BUY pays price; SELL receives price (credit reduces capital outlay)
    const cashOutlayUsd =
      leg.side === "BUY" ? qty.mul(price).plus(feeUsd) : qty.mul(price).neg().plus(feeUsd);
    return { leg, quantity: qty, cashOutlayUsd, feeUsd };
  });

  const grid = buildDiscontinuityPriceGrid(
    spot0,
    realized.map((r) => r.leg),
  );

  // Total net cash outlay (for credit positions or spreads, track locked capital >= max(outlay, 1))
  let netInitialOutlay = new Decimal(0);
  let totalFeesUsd = new Decimal(0);
  let grossBuyOutlay = new Decimal(0);
  for (const r of realized) {
    netInitialOutlay = netInitialOutlay.plus(r.cashOutlayUsd);
    totalFeesUsd = totalFeesUsd.plus(r.feeUsd);
    if (r.leg.side === "BUY") {
      grossBuyOutlay = grossBuyOutlay.plus(r.cashOutlayUsd);
    }
  }
  const totalCapitalUsd = Decimal.max(netInitialOutlay, grossBuyOutlay.mul("0.25"), "0.01");

  let minNetPnlUsd = new Decimal(Infinity);
  let maxNetPnlUsd = new Decimal(-Infinity);
  let worstSpotT = grid[0] ?? 0;
  let bestSpotT = grid[0] ?? 0;

  const gridPoints: PriceGridPoint[] = grid.map((spotT) => {
    let grossPayout = new Decimal(0);
    for (const r of realized) {
      const unitPayout = legUnitPayoffAtSpot(r.leg, spotT);
      const signed = r.leg.side === "BUY" ? unitPayout.mul(r.quantity) : unitPayout.mul(r.quantity).neg();
      grossPayout = grossPayout.plus(signed);
    }
    const netPnl = grossPayout.minus(netInitialOutlay);
    if (netPnl.lt(minNetPnlUsd)) {
      minNetPnlUsd = netPnl;
      worstSpotT = spotT;
    }
    if (netPnl.gt(maxNetPnlUsd)) {
      maxNetPnlUsd = netPnl;
      bestSpotT = spotT;
    }
    return {
      spotT,
      grossPayoutUsd: grossPayout.toFixed(4),
      netPnlUsd: netPnl.toFixed(4),
      netRoiPct: netPnl.div(totalCapitalUsd).mul(100).toFixed(2),
    };
  });

  return {
    legs: realized,
    totalCapitalUsd,
    totalFeesUsd,
    minNetPnlUsd,
    maxNetPnlUsd,
    worstSpotT,
    bestSpotT,
    gridPoints,
    isStrictZeroLoss: minNetPnlUsd.gt(0),
    worstRoiPct: minNetPnlUsd.div(totalCapitalUsd).mul(100),
    maxRoiPct: maxNetPnlUsd.div(totalCapitalUsd).mul(100),
  };
}

/**
 * Discrete MILP Super-Replication Optimizer:
 * Searches integer/discrete lot multipliers around the analytical target ratio
 * to maximize min_m Pi_net(s_m) (or worst-case ROI) under real lot steps, caps & fee floors.
 * Explicitly detects cases where continuous LP relaxation looks profitable (+1.4%)
 * but discrete integer shares + min fee floors ($0.25 Opinion / $0.50 Derive) make net PnL negative!
 */
export function solveDiscreteMilpSuperReplication(params: {
  spot0: number;
  legs: DiscreteOrderLeg[];
  /** Relative unit weights per leg (e.g. Butterfly [1, 2, 1] + PM NO [100]) */
  baseRatios: string[];
  targetBudgetUsd: number;
  /** Number of integer scale candidates to search around target scale */
  searchRadius?: number;
}): MilpPortfolioCandidate {
  const { spot0, legs, baseRatios, targetBudgetUsd, searchRadius = 12 } = params;
  if (legs.length !== baseRatios.length || legs.length === 0) {
    throw new Error("MILP solver requires matching non-empty legs and baseRatios.");
  }

  // Compute continuous LP-relaxation unit cost (ignoring fixed/floor fees & lot steps)
  let continuousUnitCost = new Decimal(0);
  for (let i = 0; i < legs.length; i++) {
    const ratio = new Decimal(baseRatios[i]);
    const p = new Decimal(legs[i].priceUsd);
    continuousUnitCost = continuousUnitCost.plus(
      legs[i].side === "BUY" ? ratio.mul(p) : ratio.mul(p).neg(),
    );
  }
  const baseScale = continuousUnitCost.gt(0)
    ? new Decimal(targetBudgetUsd).div(continuousUnitCost)
    : new Decimal(1);

  // Continuous LP relaxation benchmark (without discrete rounding or fixed fees)
  const lpCandidate = evaluateDiscretePortfolioExact({
    spot0,
    snapToDiscreteLot: false,
    allocations: legs.map((leg, i) => ({
      leg: { ...leg, fixedFeeUsd: "0", minFeeFloorUsd: "0" },
      rawUnits: new Decimal(baseRatios[i]).mul(baseScale),
    })),
  });

  // Discrete MILP grid search over feasible integer multiples around baseScale
  const minStepScale = new Decimal(0.25);
  let bestDiscrete: MilpPortfolioCandidate | null = null;

  for (let delta = -searchRadius; delta <= searchRadius; delta++) {
    const factor = new Decimal(1).plus(new Decimal(delta).mul("0.08"));
    const scale = Decimal.max(minStepScale, baseScale.mul(factor));
    const candidate = evaluateDiscretePortfolioExact({
      spot0,
      snapToDiscreteLot: true,
      allocations: legs.map((leg, i) => ({
        leg,
        rawUnits: new Decimal(baseRatios[i]).mul(scale),
      })),
    });

    if (
      candidate.totalCapitalUsd.lte(new Decimal(targetBudgetUsd).mul("1.25")) &&
      (!bestDiscrete || candidate.minNetPnlUsd.gt(bestDiscrete.minNetPnlUsd))
    ) {
      bestDiscrete = candidate;
    }
  }

  const chosen =
    bestDiscrete ??
    evaluateDiscretePortfolioExact({
      spot0,
      snapToDiscreteLot: true,
      allocations: legs.map((leg, i) => ({
        leg,
        rawUnits: new Decimal(baseRatios[i]).mul(baseScale),
      })),
    });

  chosen.lpContinuousWasPositive = lpCandidate.minNetPnlUsd.gt(0);
  chosen.rejectedByDiscreteOrFees =
    lpCandidate.minNetPnlUsd.gt(0) && chosen.minNetPnlUsd.lte(0);

  return chosen;
}
