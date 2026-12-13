import type { SupportedAsset, VenueId } from "../types";

export type PredictionVenueId =
  | "polymarket"
  | "kalshi"
  | "hyperliquid_hip4"
  | "limitless"
  | "predict_fun"
  | "opinion"
  | "xo_market"
  | "polymarket_us"
  | "magic_markets"
  | "gemini_titan";

export type PayoffType = "european_close" | "one_touch_hit" | "range_bucket";
export type PmExecutionMode = "taker" | "maker";
export type PmTakerFeeModel =
  | "polymarket"
  | "kalshi"
  | "predict_fun"
  | "opinion"
  | "zero"
  | "limitless"
  | "polymarket_us";

export type PmDataStatus =
  | "live_snapshot"
  | "demo_snapshot"
  | "rate_limited"
  | "auth_required"
  | "geo_restricted"
  | "offline";

export interface PredictionBookLevel {
  price: number; // Probability 0.001..0.999 ($ per $1 payout)
  sizeShares: number; // Number of $1 payout contracts/shares
}

export interface NormalizedPredictionContract {
  id: string;
  venueId: PredictionVenueId;
  venueName: string;
  marketId: string;
  question: string;
  asset: SupportedAsset;
  strikePrice: number;
  upperStrikePrice?: number; // For range_bucket [strikePrice, upperStrikePrice]
  direction: "below" | "above" | "range";
  expiryUtc: string; // ISO-8601 UTC
  expiryDate: string; // YYYY-MM-DD
  payoffType: PayoffType;
  oracleSource: string;
  resolutionRuleSummary: string;
  yesBids: PredictionBookLevel[];
  yesAsks: PredictionBookLevel[];
  noBids: PredictionBookLevel[];
  noAsks: PredictionBookLevel[];
  makerFeeRate: number;
  makerRebateNote?: string;
  takerFeeModel: PmTakerFeeModel;
  takerCategoryRate?: number;
  minOrderUsd: number;
  minFeeUsd: number;
  dataStatus: PmDataStatus;
  statusNote?: string;
  marketUrl?: string;
  fetchedAt: number;
}

export interface PredictionVenueHealth {
  venueId: PredictionVenueId;
  venueName: string;
  venueType: "CFTC DCM" | "DeFi CLOB" | "Offchain";
  status: PmDataStatus;
  latencyMs: number | null;
  liveContractCount: number;
  demoContractCount: number;
  note: string;
  fetchedAt: number;
}

export interface ProbabilityBenchmark {
  europeanProb: number; // Breeden-Litzenberger Q(S_T <= K or >= K)
  oneTouchProb: number; // Reflection principle P(hit H by T)
  oneTouchToEuropeanRatio: number;
  ivUsed: number;
  daysToExpiry: number;
}

export interface ResolutionCompatibility {
  score: number; // 0..100
  status: "COMPATIBLE" | "QUASI_ARBITRAGE" | "INCOMPATIBLE_PAYOFF";
  isArbitrageAllowed: boolean;
  expiryDiffHours: number;
  headline: string;
  details: string[];
}

export interface KellySizingResult {
  fairProb: number;
  marketCost: number;
  evPct: number;
  isPositiveEv: boolean;
  fullKellyPct: number;
  halfKellyPct: number;
  quarterKellyPct: number;
  recommendedStakeUsd: number;
}

export interface DualModeEconomics {
  taker: {
    lockCost: number;
    feeTotalUsd: number;
    netProfitPerDollar: number;
    guaranteedMinProfitPct: number;
    grossApyPct: number;
    excessApyPct: number;
    goldenMiddleJackpotRoiPct: number;
    isProfitable: boolean;
  };
  maker: {
    lockCost: number;
    feeTotalUsd: number;
    netProfitPerDollar: number;
    guaranteedMinProfitPct: number;
    grossApyPct: number;
    excessApyPct: number;
    goldenMiddleJackpotRoiPct: number;
    isProfitable: boolean;
  };
}

export interface SuperReplicationLock {
  id: string;
  kind: "bearish_put_spread_pm_no" | "bullish_call_spread_pm_no";
  title: string;
  asset: SupportedAsset;
  expiryDate: string;
  daysToExpiry: number;
  lowerStrike: number;
  upperStrike: number;
  optionVenueId: VenueId;
  optionVenueName: string;
  optionDataStatus: string;
  pmVenueId: PredictionVenueId;
  pmVenueName: string;
  pmDataStatus: PmDataStatus;
  pmQuestion: string;
  pmYesPrice: number;
  pmNoPrice: number;
  fairEuropeanProb: number;
  spreadAllInPerDollarTaker: number;
  spreadAllInPerDollarMaker: number;
  requiredCapitalUsd: number;
  economics: DualModeEconomics;
  compatibility: ResolutionCompatibility;
  leggingOrder: string;
  bufferToBreakevenCents: number;
  isTailReversionWindow: boolean;
}

export interface VolatilityShieldCombo {
  id: string;
  asset: SupportedAsset;
  expiryDate: string;
  daysToExpiry: number;
  optionVenueName: string;
  pmVenueName: string;
  putStrike: number;
  callStrike: number;
  strangleCostUsd: number;
  pmRangePrice: number;
  rangeSharesN: number;
  rangeCostUsd: number;
  totalCapitalUsd: number;
  flatNetProfitUsd: number; // Designed to be $0 in sideways market
  breakoutLowerUsd: number;
  breakoutUpperUsd: number;
  optionsImpliedRangeProb: number;
  hasPositiveEv: boolean;
  evEdgePp: number;
  verdict: string;
  compatibility: ResolutionCompatibility;
}

export interface DutchBookOpportunity {
  id: string;
  asset: SupportedAsset;
  expiryDate: string;
  daysToExpiry: number;
  question: string;
  yesVenueId: PredictionVenueId;
  yesVenueName: string;
  yesAsk: number;
  noVenueId: PredictionVenueId;
  noVenueName: string;
  noAsk: number;
  takerTotalCost: number;
  takerNetProfitPct: number;
  takerExcessApyPct: number;
  makerTotalCost: number;
  makerNetProfitPct: number;
  makerExcessApyPct: number;
  compatibility: ResolutionCompatibility;
  leggingOrder: string;
}

export interface MonotonicityViolation {
  id: string;
  kind: "strike_ladder" | "time_onetouch";
  asset: SupportedAsset;
  description: string;
  cheapLegLabel: string;
  cheapPrice: number;
  expensiveLegLabel: string;
  expensivePrice: number;
  edgeCents: number;
  venues: string[];
}

export interface TailReversionSignal {
  id: string;
  asset: SupportedAsset;
  pmVenueName: string;
  pmQuestion: string;
  expiryDate: string;
  payoffType: PayoffType;
  fairOptionProbPct: number;
  pmYesPricePct: number;
  overpricingPp: number;
  overpricingRatio: number;
  kelly: KellySizingResult;
  tag: string;
}

export interface ScenarioRow {
  label: string;
  priceUsd: number;
  pureOptionPayoutUsd: number;
  verticalSpreadPayoutUsd: number;
  predictionMarketPayoutUsd: number;
  comboPayoutUsd: number | null;
}

export interface MultiCurvePoint {
  priceUsd: number;
  pureOptionNetUsd: number;
  verticalSpreadNetUsd: number;
  predictionMarketNetUsd: number;
}

export interface UnifiedInstrumentComparison {
  asset: SupportedAsset;
  budgetUsd: number;
  targetPrice: number;
  expiryDate: string;
  daysToExpiry: number;
  fairDigitalProbPct: number;
  oneTouchProbPct: number;
  oneTouchRatio: number;
  pureOption: {
    label: string;
    venueName: string;
    costUsd: number;
    payoutAtTargetUsd: number;
    roiAtTargetPct: number;
  };
  verticalSpread: {
    label: string;
    venueName: string;
    lowerStrike: number;
    upperStrike: number;
    spreadCostPerDollar: number;
    payoutAtTargetUsd: number;
    roiAtTargetPct: number;
  };
  predictionMarket: {
    label: string;
    venueName: string;
    dataStatus: PmDataStatus;
    payoffType: PayoffType;
    askPrice: number;
    allInCostPerShare: number;
    payoutAtTargetUsd: number;
    roiAtTargetPct: number;
    evPct: number;
    kelly: KellySizingResult;
  } | null;
  bestLock: SuperReplicationLock | null;
  winner: "pure_option" | "vertical_spread" | "prediction_market" | "combo";
  verdictHeadline: string;
  verdictExplanation: string;
  scenarios: ScenarioRow[];
  multiCurve: MultiCurvePoint[];
}

export interface CrossMarketScanResult {
  snapshotAtMs: number;
  asset: SupportedAsset;
  spotUsd: number;
  spotSource: string;
  budgetUsd: number;
  optionsLiveCount: number;
  pmLiveCount: number;
  pmVenues: PredictionVenueHealth[];
  pmContracts: NormalizedPredictionContract[];
  unifiedComparison: UnifiedInstrumentComparison | null;
  superReplicationLocks: SuperReplicationLock[];
  volatilityShields: VolatilityShieldCombo[];
  dutchBooks: DutchBookOpportunity[];
  monotonicityViolations: MonotonicityViolation[];
  tailSignals: TailReversionSignal[];
}
