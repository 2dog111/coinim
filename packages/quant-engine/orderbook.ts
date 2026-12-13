import Decimal from "decimal.js";
import { calculatePerContractTakerFee } from "./fees";
import type {
  OrderBookLevel,
  OrderExecutionQuote,
  SupportedAsset,
  VenueFeeSchedule,
} from "./types";

export interface OrderbookSweepInput {
  asks: OrderBookLevel[];
  bestBidUsd: number | null;
  budgetUsd: number;
  spotIndexUsd: number;
  feeSchedule: VenueFeeSchedule;
  asset?: SupportedAsset;
}

/**
 * Sweeps L2 ask depth for a target USD budget, adding exact venue taker fee + fee cap
 * and optional flat per-trade fee (e.g. Derive V3 retail $0.50).
 */
export function sweepOrderbookForBudget(input: OrderbookSweepInput): OrderExecutionQuote {
  const { asks, bestBidUsd, budgetUsd, spotIndexUsd, feeSchedule, asset } = input;
  const sortedAsks = [...asks]
    .filter((level) => level.priceUsd > 0 && level.sizeContracts > 0)
    .sort((a, b) => a.priceUsd - b.priceUsd);

  if (sortedAsks.length === 0 || budgetUsd <= 0) {
    return {
      requestedBudgetUsd: budgetUsd,
      filledContracts: 0,
      bestAskUsd: 0,
      bestBidUsd,
      vwapOptionPriceUsd: 0,
      allInPricePerContractUsd: 0,
      totalOptionCostUsd: 0,
      totalFeeUsd: 0,
      totalSpentUsd: 0,
      slippagePct: 0,
      spreadPct: null,
      availableDepthContracts: 0,
      availableDepthUsd: 0,
      levelsUsed: 0,
      insufficientDepth: true,
      lowLiquidity: true,
      feeBreakdown: {
        feePerContractUsd: 0,
        uncappedFeePerContractUsd: 0,
        capLimitPerContractUsd: 0,
        capTriggered: false,
        flatFeeUsd: 0,
        totalFeeUsd: 0,
      },
    };
  }

  const bestAskUsd = sortedAsks[0].priceUsd;
  const flatFee = new Decimal(feeSchedule.flatTakerUsd ?? 0);
  let remainingBudget = new Decimal(budgetUsd).minus(flatFee);

  let availableDepthContracts = new Decimal(0);
  let availableDepthUsd = new Decimal(0);
  for (const level of sortedAsks) {
    const q = new Decimal(level.sizeContracts);
    const p = new Decimal(level.priceUsd);
    availableDepthContracts = availableDepthContracts.plus(q);
    availableDepthUsd = availableDepthUsd.plus(q.mul(p));
  }

  let filledContracts = new Decimal(0);
  let totalOptionCost = new Decimal(0);
  let totalVariableFee = new Decimal(0);
  let levelsUsed = 0;

  if (remainingBudget.gt(0)) {
    for (const level of sortedAsks) {
      if (remainingBudget.lte(1e-9)) break;

      const price = new Decimal(level.priceUsd);
      const size = new Decimal(level.sizeContracts);
      const perFee = calculatePerContractTakerFee(
        spotIndexUsd,
        level.priceUsd,
        feeSchedule,
        asset,
      );
      const feeUnit = new Decimal(perFee.feePerContractUsd);
      const unitAllIn = price.plus(feeUnit);
      if (unitAllIn.lte(0)) continue;

      const maxQtyAtLevel = remainingBudget.div(unitAllIn);
      const takeQty = Decimal.min(size, maxQtyAtLevel);

      if (takeQty.gt(0)) {
        levelsUsed += 1;
        filledContracts = filledContracts.plus(takeQty);
        totalOptionCost = totalOptionCost.plus(takeQty.mul(price));
        totalVariableFee = totalVariableFee.plus(takeQty.mul(feeUnit));
        remainingBudget = remainingBudget.minus(takeQty.mul(unitAllIn));
      }
    }
  }

  const insufficientDepth = remainingBudget.gt(0.01) || filledContracts.lte(0);
  const actualFlatFee = filledContracts.gt(0) ? flatFee : new Decimal(0);
  const totalFee = totalVariableFee.plus(actualFlatFee);
  const totalSpent = totalOptionCost.plus(totalFee);

  const vwap = filledContracts.gt(0) ? totalOptionCost.div(filledContracts).toNumber() : bestAskUsd;
  const allInPerContract = filledContracts.gt(0)
    ? totalSpent.div(filledContracts).toNumber()
    : bestAskUsd;
  const slippagePct =
    bestAskUsd > 0 && filledContracts.gt(0)
      ? new Decimal(vwap).minus(bestAskUsd).div(bestAskUsd).mul(100).toNumber()
      : 0;

  const spreadPct =
    bestBidUsd !== null && bestBidUsd > 0 && bestAskUsd > 0
      ? ((bestAskUsd - bestBidUsd) / bestAskUsd) * 100
      : null;

  const representativeFee = calculatePerContractTakerFee(
    spotIndexUsd,
    vwap,
    feeSchedule,
    asset,
  );

  const lowLiquidity =
    insufficientDepth || (spreadPct !== null && spreadPct > 5);

  return {
    requestedBudgetUsd: budgetUsd,
    filledContracts: filledContracts.toNumber(),
    bestAskUsd,
    bestBidUsd,
    vwapOptionPriceUsd: vwap,
    allInPricePerContractUsd: allInPerContract,
    totalOptionCostUsd: totalOptionCost.toNumber(),
    totalFeeUsd: totalFee.toNumber(),
    totalSpentUsd: totalSpent.toNumber(),
    slippagePct: Math.max(0, slippagePct),
    spreadPct,
    availableDepthContracts: availableDepthContracts.toNumber(),
    availableDepthUsd: availableDepthUsd.toNumber(),
    levelsUsed,
    insufficientDepth,
    lowLiquidity,
    feeBreakdown: {
      feePerContractUsd:
        filledContracts.gt(0) ? totalFee.div(filledContracts).toNumber() : representativeFee.feePerContractUsd,
      uncappedFeePerContractUsd: representativeFee.uncappedFeePerContractUsd,
      capLimitPerContractUsd: representativeFee.capLimitPerContractUsd,
      capTriggered: representativeFee.capTriggered,
      flatFeeUsd: actualFlatFee.toNumber(),
      totalFeeUsd: totalFee.toNumber(),
    },
  };
}
