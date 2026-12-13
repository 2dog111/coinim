export type CleverArbTier = "TIER_A_ZERO_LOSS" | "TIER_B_BOUNDED_MICRO_RISK" | "REJECTED";

export type CleverArbStrategyKind =
  | "butterfly_x_pm_bucket"
  | "negrisk_convert_x_option_tail"
  | "double_jackpot_spread"
  | "box_spread_vs_dutch_book"
  | "calendar_barrier_dominance";

export type PolymarketExchangeVersion = "CTFExchangeV2" | "ExchangeV3";

export interface PolymarketRouteInfo {
  version: PolymarketExchangeVersion;
  eip712Version: "2" | "3";
  collateralToken: "pUSD" | "USDC.e";
  idField: "clobTokenIds" | "positionIds";
  verifyingContract: string;
  usesPositionManager: boolean;
  isNegRisk: boolean;
}

export interface DiscreteOrderLeg {
  id: string;
  venueId: string;
  venueName: string;
  instrument: string;
  kind:
    | "option_call"
    | "option_put"
    | "pm_yes_european"
    | "pm_no_european"
    | "pm_yes_bucket"
    | "pm_no_bucket"
    | "pm_yes_onetouch"
    | "pm_no_onetouch";
  side: "BUY" | "SELL";
  strike?: number;
  bucketLow?: number;
  bucketHigh?: number;
  expiryDate: string;
  /** Discrete lot increment (e.g. 1 for HIP-4 integer shares, 0.01 for OKX BTC ctVal) */
  lotStep: string;
  minLot: string;
  /** Price per 1 unit in USD (Decimal string) */
  priceUsd: string;
  /** Available size at this price level */
  availableUnits: string;
  /** Fee model parameters (Decimal strings) */
  takerFeeRate?: string;
  feeCapPct?: string;
  fixedFeeUsd?: string;
  minFeeFloorUsd?: string;
  /** Optional spot index for CEX notional option fee */
  spotIndexUsd?: string;
  /** Payoff scaling per unit (default "1") */
  payoutMultiplier?: string;
  isMaker?: boolean;
  polymarketRoute?: PolymarketRouteInfo;
}

export interface PriceGridPoint {
  spotT: number;
  label?: string;
  grossPayoutUsd: string;
  netPnlUsd: string;
  netRoiPct: string;
}

export interface InventoryProfile {
  /** Free USD balances by venueId */
  balancesByVenueUsd: Record<string, number>;
  /** Estimated cross-chain bridge / conversion friction in USD */
  bridgeFrictionUsd?: number;
  /** Estimated on-chain gas in USD */
  gasFrictionUsd?: number;
}

export interface AntiPaperArbSummary {
  twoTickPersisted: boolean;
  persistenceMs: number;
  minExecutableUsd: number;
  readyNowUsd: number;
  afterFrictionProfitUsd: string;
  compatibilityScore: number;
  oracleRiskTier: 1 | 2 | 3;
  takerNetProfitUsd: string;
  smartMakerNetProfitUsd: string;
  passedAllFilters: boolean;
  rejectReasons: string[];
}

export interface CleverArbOpportunity {
  id: string;
  fingerprint: string;
  tier: CleverArbTier;
  strategyKind: CleverArbStrategyKind;
  title: string;
  asset: string;
  expiryDate: string;
  daysToExpiry: number;
  compatibilityScore: number;
  oracleRiskTier: 1 | 2 | 3;
  legs: Array<{
    step: number;
    venueName: string;
    venueId: string;
    instrument: string;
    side: "BUY" | "SELL";
    quantity: string;
    priceUsd: string;
    costUsd: string;
    feeUsd: string;
    roleNote: string;
  }>;
  totalCapitalUsd: string;
  totalFeesUsd: string;
  /** Guaranteed profit (if >=0) or worst-case bounded scratch loss (if <0) */
  worstCaseNetUsd: string;
  worstCaseRoiPct: string;
  jackpotNetUsd: string;
  jackpotRoiPct: string;
  evNetPct: string;
  excessApyPct: string;
  probLossPct: number;
  jackpotToScratchRatio: number | null;
  bufferToBreakevenCents: string;
  negRiskCashRecycledPusd?: string;
  payoffProfile5Points: PriceGridPoint[];
  fullGridMinNetUsd: string;
  antiPaper: AntiPaperArbSummary;
  explanationRu: string;
}
