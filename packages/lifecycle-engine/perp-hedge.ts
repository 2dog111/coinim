export interface PerpDeltaHedgeInput {
  contractsUnderlying: number; // e.g. 7.20 ETH
  optionDelta: number; // e.g. -0.60 for ITM Put
  spotUsd: number; // e.g. 1020
  optionMidUsd: number; // e.g. 195 per ETH
  optionSpreadPct: number; // e.g. 5.5 (%)
  optionTakerFeeUsd?: number; // optional direct close fee
  perpTakerFeeRate?: number; // default 0.00035 (3.5 bps)
  perpHalfSpreadRate?: number; // default 0.0001 (1 bp)
  expectedFundingRateTotal?: number; // total funding over remaining days (default 0.0009 = 9 bps)
  perpVenueName?: string;
}

export interface PerpDeltaHedgeComparison {
  recommendedAction: "SYNTHETIC_PERP_LOCK" | "DIRECT_OPTION_CLOSE";
  perpSide: "long" | "short";
  perpSizeUnderlying: number;
  perpNotionalUsd: number;
  directOptionCloseCostUsd: number;
  perpSyntheticLockCostUsd: number;
  savingsUsd: number;
  savingsPct: number;
  perpVenueName: string;
  explanationRu: string;
}

export interface GammaScalpingInput {
  impliedVolPct: number; // e.g. 70.5
  realizedVolPct: number; // e.g. 78.0
  perpFeeRateBps?: number; // e.g. 3.5 bps
  fundingRate8hBps?: number; // e.g. 1.0 bps
  gammaNotionalPer1PctUsd: number;
}

export interface GammaScalpingStatus {
  requiredRvBreakevenPct: number;
  rvMinusIvPp: number;
  isProfitableToScalp: boolean;
  recommendedDeltaBand: [number, number]; // e.g. [0.06, 0.10]
  verdictRu: string;
}

/**
 * Compares direct liquidation of a deep-ITM wide-spread option vs synthetic profit lock
 * via liquid perpetual futures delta-hedge (-Delta_net).
 */
export function evaluatePerpSyntheticLock(
  input: PerpDeltaHedgeInput,
): PerpDeltaHedgeComparison {
  const {
    contractsUnderlying,
    optionDelta,
    spotUsd,
    optionMidUsd,
    optionSpreadPct,
    optionTakerFeeUsd = 0,
    perpTakerFeeRate = 0.00035,
    perpHalfSpreadRate = 0.0001,
    expectedFundingRateTotal = 0.0009,
    perpVenueName = "Hyperliquid Perp",
  } = input;

  // Direct sale pays half the option bid-ask spread + closing taker fee
  const halfOptionSpreadUsd = optionMidUsd * (optionSpreadPct / 100 / 2);
  const directOptionCloseCostUsd =
    contractsUnderlying * halfOptionSpreadUsd + optionTakerFeeUsd;

  // Opposite perp delta hedge
  const netDeltaUnderlying = contractsUnderlying * optionDelta;
  const perpSide: "long" | "short" = netDeltaUnderlying < 0 ? "long" : "short";
  const perpSizeUnderlying = Math.abs(netDeltaUnderlying);
  const perpNotionalUsd = perpSizeUnderlying * spotUsd;

  const perpSyntheticLockCostUsd =
    perpNotionalUsd * (perpTakerFeeRate + perpHalfSpreadRate + expectedFundingRateTotal);

  const savingsUsd = directOptionCloseCostUsd - perpSyntheticLockCostUsd;
  const savingsPct =
    directOptionCloseCostUsd > 0 ? (savingsUsd / directOptionCloseCostUsd) * 100 : 0;

  const recommendedAction =
    optionSpreadPct >= 3 && savingsPct >= 25
      ? "SYNTHETIC_PERP_LOCK"
      : "DIRECT_OPTION_CLOSE";

  const explanationRu =
    recommendedAction === "SYNTHETIC_PERP_LOCK"
      ? `Синтетический замок (${perpSide === "long" ? "Long" : "Short"} ${perpSizeUnderlying.toFixed(2)} перпа на ${perpVenueName}) стоит $${perpSyntheticLockCostUsd.toFixed(2)} против $${directOptionCloseCostUsd.toFixed(2)} при прямой продаже в стакан — экономия $${savingsUsd.toFixed(2)} (${savingsPct.toFixed(1)}%).`
      : `Спред в опционном стакане узкий (${optionSpreadPct.toFixed(1)}%) — проще закрыть опцион напрямую ($${directOptionCloseCostUsd.toFixed(2)}).`;

  return {
    recommendedAction,
    perpSide,
    perpSizeUnderlying,
    perpNotionalUsd,
    directOptionCloseCostUsd,
    perpSyntheticLockCostUsd,
    savingsUsd,
    savingsPct,
    perpVenueName,
    explanationRu,
  };
}

/**
 * Gamma Scalping monitor: tracks RV vs IV breakeven (+4..+8pp hurdle in crypto)
 * and computes fee-aware delta rebalance bands (0.05..0.12 delta).
 */
export function evaluateGammaScalping(input: GammaScalpingInput): GammaScalpingStatus {
  const perpFeeBps = input.perpFeeRateBps ?? 3.5;
  const funding8hBps = input.fundingRate8hBps ?? 1.0;

  // Higher friction pushes required RV hurdle higher (+4..+8 pp above IV)
  const frictionHurdlePp = Math.min(8, Math.max(4, 3.5 + perpFeeBps * 0.6 + funding8hBps * 0.5));
  const requiredRvBreakevenPct = input.impliedVolPct + frictionHurdlePp;
  const rvMinusIvPp = input.realizedVolPct - input.impliedVolPct;
  const isProfitableToScalp = input.realizedVolPct >= requiredRvBreakevenPct;

  const bandLow = Number(Math.min(0.1, Math.max(0.05, 0.04 + perpFeeBps * 0.006)).toFixed(2));
  const bandHigh = Number(Math.min(0.12, bandLow + 0.04).toFixed(2));

  const verdictRu = isProfitableToScalp
    ? `Gamma Scalping в плюсе: реализованная RV (${input.realizedVolPct.toFixed(1)}%) выше порога безубытка (${requiredRvBreakevenPct.toFixed(1)}%). Ребалансируйте дельту в полосе ±${bandLow}..${bandHigh}.`
    : `Gamma Scalping не окупает тету и комиссии: RV (${input.realizedVolPct.toFixed(1)}%) ниже порога ${requiredRvBreakevenPct.toFixed(1)}% (нужно +${frictionHurdlePp.toFixed(1)} п.п. к IV). Избегайте частой ребалансировки.`;

  return {
    requiredRvBreakevenPct,
    rvMinusIvPp,
    isProfitableToScalp,
    recommendedDeltaBand: [bandLow, bandHigh],
    verdictRu,
  };
}
