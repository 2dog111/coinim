import Decimal from "decimal.js";
import type { SettlementAnalysis, SettlementCurrency, SettlementType } from "./types";

export const INVERSE_SETTLEMENT_WARNING =
  "Оплата и выплата в ETH/BTC: при падении цены доходность в монете растет быстрее, но свободный залог в этой монете на счете дешевеет в долларах";

export interface NormalizeSettlementInput {
  settlementType: SettlementType;
  settlementCurrency: SettlementCurrency;
  spotEntryUsd: number;
  spotExitUsd: number;
  usdCost: number;
  usdGrossPayout: number;
  usdExitFee: number;
}

/**
 * Normalizes Linear (USDT/USDC/USD) and Inverse (BTC/ETH coin-margined) option economics
 * into apples-to-apples USD comparisons, while surfacing coin-denominated ROI and collateral risk.
 */
export function normalizeSettlement(input: NormalizeSettlementInput): SettlementAnalysis {
  const {
    settlementType,
    settlementCurrency,
    spotEntryUsd,
    spotExitUsd,
    usdCost,
    usdGrossPayout,
    usdExitFee,
  } = input;

  const cost = new Decimal(usdCost);
  const gross = new Decimal(usdGrossPayout);
  const exitFee = Decimal.min(new Decimal(usdExitFee), gross);
  const netPayout = Decimal.max(0, gross.minus(exitFee));
  const netProfit = netPayout.minus(cost);
  const usdRoiPct = cost.gt(0) ? netProfit.div(cost).mul(100).toNumber() : 0;

  if (settlementType !== "inverse" || spotEntryUsd <= 0 || spotExitUsd <= 0) {
    return {
      settlementType,
      settlementCurrency,
      usdCost: cost.toNumber(),
      usdGrossPayout: gross.toNumber(),
      usdExitFee: exitFee.toNumber(),
      usdNetPayout: netPayout.toNumber(),
      usdNetProfit: netProfit.toNumber(),
      usdRoiPct,
      entryCostCoin: null,
      exitPayoutCoin: null,
      coinRoiPct: null,
      collateralUsdChangePct: null,
      inverseWarning: null,
    };
  }

  const entryCostCoin = cost.div(spotEntryUsd);
  const exitPayoutCoin = netPayout.div(spotExitUsd);
  const coinRoiPct = entryCostCoin.gt(0)
    ? exitPayoutCoin.minus(entryCostCoin).div(entryCostCoin).mul(100).toNumber()
    : 0;
  const collateralUsdChangePct = new Decimal(spotExitUsd)
    .minus(spotEntryUsd)
    .div(spotEntryUsd)
    .mul(100)
    .toNumber();

  return {
    settlementType,
    settlementCurrency,
    usdCost: cost.toNumber(),
    usdGrossPayout: gross.toNumber(),
    usdExitFee: exitFee.toNumber(),
    usdNetPayout: netPayout.toNumber(),
    usdNetProfit: netProfit.toNumber(),
    usdRoiPct,
    entryCostCoin: entryCostCoin.toNumber(),
    exitPayoutCoin: exitPayoutCoin.toNumber(),
    coinRoiPct,
    collateralUsdChangePct,
    inverseWarning: INVERSE_SETTLEMENT_WARNING,
  };
}
