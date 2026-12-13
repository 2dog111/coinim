export type VenueId =
  | "deribit"
  | "okx"
  | "bybit"
  | "binance"
  | "derive"
  | "delta"
  | "paradex"
  | "coincall"
  | "aevo"
  | "kraken";

export type BenchmarkId = "cme" | "nasdaq_ibit";

export type SupportedAsset =
  | "BTC"
  | "ETH"
  | "SOL"
  | "XRP"
  | "HYPE"
  | "BNB"
  | "DOGE"
  | "AVAX"
  | "TRX";

export type OptionType = "put" | "call";
export type SettlementType = "linear" | "inverse";
export type SettlementCurrency = "USDT" | "USDC" | "USD" | "BTC" | "ETH" | "INR";
export type MarginStyle = "upfront_premium" | "futures_margin";
export type ExecutionMode = "clob" | "rfq";
export type DataStatus = "live" | "delayed" | "rfq_only" | "demo_snapshot" | "offline";

export interface OrderBookLevel {
  priceUsd: number;
  priceNative: number;
  sizeContracts: number;
}

export interface VenueFeeSchedule {
  venueId: VenueId;
  tierLabel: string;
  makerRate: number;
  takerRate: number;
  feeCapPct: number;
  expiryRate: number;
  dailyExpiryRate?: number;
  flatTakerUsd?: number;
  altMakerRate?: number;
  altTakerRate?: number;
  promoNote?: string;
}

export interface OptionGreeks {
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
}

export interface NormalizedOptionContract {
  id: string;
  venueId: VenueId;
  venueName: string;
  venueType: "CEX" | "DeFi";
  symbol: string;
  asset: SupportedAsset;
  optionType: OptionType;
  strike: number;
  expiryDate: string; // YYYY-MM-DD
  expiryTimestampMs: number;
  settlementType: SettlementType;
  settlementCurrency: SettlementCurrency;
  marginStyle: MarginStyle;
  executionMode: ExecutionMode;
  spotIndexUsd: number;
  bestBidUsd: number | null;
  bestAskUsd: number | null;
  markPriceUsd: number | null;
  markIv: number | null; // Decimal e.g. 0.705
  greeks?: OptionGreeks;
  skew25d?: number | null;
  openInterestUsd: number | null;
  volume24hUsd: number | null;
  asks: OrderBookLevel[];
  bids: OrderBookLevel[];
  minLotUnderlying: number;
  feeSchedule: VenueFeeSchedule;
  dataStatus: DataStatus;
  statusNote?: string;
  venueUrl?: string;
  updatedAtMs: number;
}

export interface ForecastIntent {
  rawQuery: string;
  asset: SupportedAsset;
  currentSpot: number;
  targetPrice: number;
  targetDate: string; // YYYY-MM-DD
  horizonDays: number;
  direction: "bearish" | "bullish" | "volatile";
  budgetUsd: number;
  settlementPreference: "any" | "stablecoin" | "coin";
  riskProfile: "max_roi" | "balanced" | "high_prob";
  parseSource: "llm" | "deterministic";
  isHedgeIntent?: boolean;
  notes?: string[];
}

export interface FeeBreakdown {
  feePerContractUsd: number;
  uncappedFeePerContractUsd: number;
  capLimitPerContractUsd: number;
  capTriggered: boolean;
  flatFeeUsd: number;
  totalFeeUsd: number;
}

export interface OrderExecutionQuote {
  requestedBudgetUsd: number;
  filledContracts: number;
  bestAskUsd: number;
  bestBidUsd: number | null;
  vwapOptionPriceUsd: number;
  allInPricePerContractUsd: number;
  totalOptionCostUsd: number;
  totalFeeUsd: number;
  totalSpentUsd: number;
  slippagePct: number;
  spreadPct: number | null;
  availableDepthContracts: number;
  availableDepthUsd: number;
  levelsUsed: number;
  insufficientDepth: boolean;
  lowLiquidity: boolean;
  feeBreakdown: FeeBreakdown;
}

export interface SettlementAnalysis {
  settlementType: SettlementType;
  settlementCurrency: SettlementCurrency;
  usdCost: number;
  usdGrossPayout: number;
  usdExitFee: number;
  usdNetPayout: number;
  usdNetProfit: number;
  usdRoiPct: number;
  entryCostCoin: number | null;
  exitPayoutCoin: number | null;
  coinRoiPct: number | null;
  collateralUsdChangePct: number | null;
  inverseWarning: string | null;
}

export interface ContractValuation {
  contract: NormalizedOptionContract;
  execution: OrderExecutionQuote;
  valuationMode: "expiry_intrinsic" | "bs_early_exit";
  daysToExpiry: number;
  remainingDaysAfterTarget: number;
  exitOptionPriceUsd: number;
  settlement: SettlementAnalysis;
  breakevenUsd: number;
  marketProbProfitPct: number;
  marketProbItmPct: number;
  greeks: {
    delta: number;
    gamma: number;
    thetaPerDay: number;
    vegaPer1Pct: number;
  };
  isStrikeTargetTrap: boolean;
  warnings: string[];
}

export type RecommendationTier = "max_roi" | "balanced" | "high_prob";

export interface RecommendationCard {
  tier: RecommendationTier;
  tierLabel: string;
  tierSubtitle: string;
  valuation: ContractValuation;
  bestAllInSavingsUsd: number;
  bestAllInSavingsPct: number;
}

export interface AntiTrapAdvisory {
  triggered: boolean;
  naiveStrike: number;
  naiveExpiryDate: string | null;
  naiveDaysToExpiry: number | null;
  naiveRoiPct: number;
  headline: string;
  explanation: string;
  expiryComparison: string | null;
}

export interface OptimizationResult {
  intent: ForecastIntent;
  optionType: OptionType;
  cards: RecommendationCard[];
  allEvaluated: ContractValuation[];
  trapAdvisory: AntiTrapAdvisory;
  scannedExpiries: string[];
}

export interface PayoffCurvePoint {
  priceUsd: number;
  optionValueUsd: number;
  grossPayoutUsd: number;
  netProfitUsd: number;
  roiPct: number;
}

export interface PayoffMatrixCell {
  priceUsd: number;
  dayOffset: number;
  dateIso: string;
  netProfitUsd: number;
  roiPct: number;
}

export interface PayoffMatrix {
  prices: number[];
  dates: Array<{ dayOffset: number; dateIso: string; label: string }>;
  cells: PayoffMatrixCell[][];
}
