import Decimal from "decimal.js";
import type {
  PmExecutionMode,
  PmTakerFeeModel,
  PredictionBookLevel,
} from "./types";

export interface PmFeeInput {
  takerFeeModel: PmTakerFeeModel;
  mode: PmExecutionMode;
  price: number; // 0..1
  shares: number;
  takerCategoryRate?: number;
  minFeeUsd?: number;
  kalshiSpecialMaker?: boolean;
}

export interface PmFeeResult {
  feeUsd: number;
  feePerShareUsd: number;
  floorTriggered: boolean;
  effectiveRatePct: number;
}

/**
 * Exact December 2026 prediction market fee engine (Taker vs Maker).
 * Covers Kalshi ceil_cent parabolic taker, Polymarket category rates,
 * Predict.fun min(P, 1-P), Opinion $0.25 fee floor, Limitless, and HIP-4 0%.
 */
export function calculatePmFee(input: PmFeeInput): PmFeeResult {
  const {
    takerFeeModel,
    mode,
    price,
    shares,
    takerCategoryRate,
    minFeeUsd = 0,
    kalshiSpecialMaker = false,
  } = input;

  if (shares <= 0 || price <= 0 || price >= 1) {
    return { feeUsd: 0, feePerShareUsd: 0, floorTriggered: false, effectiveRatePct: 0 };
  }

  const p = new Decimal(price);
  const oneMinusP = new Decimal(1).minus(p);
  const qty = new Decimal(shares);
  const notional = qty.mul(p);

  if (mode === "maker") {
    if (takerFeeModel === "kalshi" && kalshiSpecialMaker) {
      const fee = qty.mul(0.0175).mul(p).mul(oneMinusP).mul(100).ceil().div(100);
      return {
        feeUsd: fee.toNumber(),
        feePerShareUsd: fee.div(qty).toNumber(),
        floorTriggered: false,
        effectiveRatePct: notional.gt(0) ? fee.div(notional).mul(100).toNumber() : 0,
      };
    }
    return { feeUsd: 0, feePerShareUsd: 0, floorTriggered: false, effectiveRatePct: 0 };
  }

  let rawFee = new Decimal(0);
  let floorTriggered = false;

  switch (takerFeeModel) {
    case "kalshi": {
      // ceil_cent(0.07 * C * P * (1 - P))
      rawFee = qty.mul(0.07).mul(p).mul(oneMinusP).mul(100).ceil().div(100);
      break;
    }
    case "polymarket": {
      const rate = takerCategoryRate ?? 0.01;
      rawFee = qty.mul(rate).mul(p).mul(oneMinusP);
      break;
    }
    case "polymarket_us": {
      const rate = takerCategoryRate ?? 0.0695;
      rawFee = qty.mul(rate).mul(p).mul(oneMinusP);
      break;
    }
    case "predict_fun": {
      rawFee = qty.mul(0.02).mul(Decimal.min(p, oneMinusP));
      break;
    }
    case "opinion": {
      const baseRate = takerCategoryRate ?? 0.01;
      const variable = notional.mul(baseRate).mul(p).mul(oneMinusP);
      const floor = new Decimal(minFeeUsd > 0 ? minFeeUsd : 0.25);
      if (variable.lt(floor)) {
        rawFee = floor;
        floorTriggered = true;
      } else {
        rawFee = variable;
      }
      break;
    }
    case "limitless": {
      const rate = takerCategoryRate ?? 0.01;
      rawFee = qty.mul(rate).mul(p).mul(oneMinusP);
      break;
    }
    case "zero":
    default: {
      rawFee = new Decimal(0);
      break;
    }
  }

  const feeUsd = rawFee.toNumber();
  const feePerShareUsd = rawFee.div(qty).toNumber();
  const effectiveRatePct = notional.gt(0) ? rawFee.div(notional).mul(100).toNumber() : 0;

  return {
    feeUsd,
    feePerShareUsd,
    floorTriggered,
    effectiveRatePct,
  };
}

/**
 * Evaluates buying a full set of mutually exclusive Kalshi/PM outcomes (e.g. 30c + 33c + 33c = 96c)
 * across N contracts in both Taker and Maker modes.
 */
export function evaluateMultiOutcomeSetArbitrage(
  prices: number[],
  contracts: number,
  takerFeeModel: PmTakerFeeModel,
  mode: PmExecutionMode,
  takerCategoryRate?: number,
): {
  grossCostUsd: number;
  totalFeeUsd: number;
  totalAllInCostUsd: number;
  guaranteedPayoutUsd: number;
  netProfitUsd: number;
  roiPct: number;
} {
  let grossCost = new Decimal(0);
  let totalFee = new Decimal(0);

  for (const price of prices) {
    grossCost = grossCost.plus(new Decimal(price).mul(contracts));
    const f = calculatePmFee({
      takerFeeModel,
      mode,
      price,
      shares: contracts,
      takerCategoryRate,
    });
    totalFee = totalFee.plus(f.feeUsd);
  }

  const totalAllIn = grossCost.plus(totalFee);
  const payout = new Decimal(contracts); // $1 per contract guaranteed across exhaustive set
  const netProfit = payout.minus(totalAllIn);
  const roiPct = totalAllIn.gt(0) ? netProfit.div(totalAllIn).mul(100).toNumber() : 0;

  return {
    grossCostUsd: grossCost.toNumber(),
    totalFeeUsd: totalFee.toNumber(),
    totalAllInCostUsd: totalAllIn.toNumber(),
    guaranteedPayoutUsd: payout.toNumber(),
    netProfitUsd: netProfit.toNumber(),
    roiPct,
  };
}

export function sweepPmOrderbook(input: {
  asks: PredictionBookLevel[];
  budgetUsd: number;
  mode: PmExecutionMode;
  takerFeeModel: PmTakerFeeModel;
  takerCategoryRate?: number;
  minFeeUsd?: number;
}): {
  filledShares: number;
  vwapPrice: number;
  allInPricePerShare: number;
  totalFeeUsd: number;
  totalSpentUsd: number;
  availableDepthUsd: number;
  insufficientDepth: boolean;
} {
  const sorted = [...input.asks]
    .filter((l) => l.price > 0 && l.price < 1 && l.sizeShares > 0)
    .sort((a, b) => a.price - b.price);

  if (sorted.length === 0 || input.budgetUsd <= 0) {
    return {
      filledShares: 0,
      vwapPrice: 0,
      allInPricePerShare: 0,
      totalFeeUsd: 0,
      totalSpentUsd: 0,
      availableDepthUsd: 0,
      insufficientDepth: true,
    };
  }

  let depthUsd = new Decimal(0);
  for (const lvl of sorted) {
    depthUsd = depthUsd.plus(new Decimal(lvl.price).mul(lvl.sizeShares));
  }

  let remaining = new Decimal(input.budgetUsd);
  let filledShares = new Decimal(0);
  let rawCost = new Decimal(0);

  for (const lvl of sorted) {
    if (remaining.lte(1e-6)) break;
    const p = new Decimal(lvl.price);
    const perShareFeeEst = calculatePmFee({
      takerFeeModel: input.takerFeeModel,
      mode: input.mode,
      price: lvl.price,
      shares: 100,
      takerCategoryRate: input.takerCategoryRate,
      minFeeUsd: 0,
    }).feePerShareUsd;
    const unitCost = p.plus(perShareFeeEst);
    const maxTake = remaining.div(unitCost);
    const take = Decimal.min(lvl.sizeShares, maxTake);
    if (take.gt(0)) {
      filledShares = filledShares.plus(take);
      rawCost = rawCost.plus(take.mul(p));
      remaining = remaining.minus(take.mul(unitCost));
    }
  }

  const sharesNum = filledShares.toNumber();
  const vwap = sharesNum > 0 ? rawCost.div(filledShares).toNumber() : sorted[0].price;
  const exactFee = calculatePmFee({
    takerFeeModel: input.takerFeeModel,
    mode: input.mode,
    price: vwap,
    shares: sharesNum,
    takerCategoryRate: input.takerCategoryRate,
    minFeeUsd: input.minFeeUsd,
  });

  const totalSpent = rawCost.plus(exactFee.feeUsd).toNumber();
  const allIn = sharesNum > 0 ? totalSpent / sharesNum : sorted[0].price;

  return {
    filledShares: sharesNum,
    vwapPrice: vwap,
    allInPricePerShare: allIn,
    totalFeeUsd: exactFee.feeUsd,
    totalSpentUsd: totalSpent,
    availableDepthUsd: depthUsd.toNumber(),
    insufficientDepth: remaining.gt(1),
  };
}
