import Decimal from "decimal.js";

export type MarginVenueId =
  | "deribit"
  | "okx"
  | "bybit"
  | "derive_v3"
  | "hyperliquid";

export type WalletRail = "deribit_native" | "deribit_cbbm" | "unified" | "subaccount";

export interface CollateralHolding {
  asset: string;
  quantity: string; // Decimal string
  spotUsd: string; // Decimal string
  /** Relative shock on underlying asset price (e.g. "-0.25" for -25% ETH drop) */
  underlyingShockPct?: string;
  /** Additional peg shock (e.g. "-0.15" for USDe depeg, "-0.08" for stETH/ETH depeg) */
  depegShockPct?: string;
}

export interface VenueCollateralPolicy {
  venue: MarginVenueId;
  haircuts: Record<string, string>; // "0.05" = 5% haircut; "REJECT" if forbidden
  excludedAssets: string[];
  adlExemptPerps: string[];
  adlPriorityScore: number; // Higher = safer from ADL
  markPriceMm: boolean;
  walletBoundaries?: {
    deribitNativeOnly: string[];
    deribitCbbmOnly: string[];
  };
}

/**
 * Official December 2026 venue collateral haircuts & ADL immunity matrix.
 * Deribit haircuts effective since 2026-01-13; OKX spot-margin disabled in Futures 2026-11-24;
 * Bybit MM/Risk Limit Tier from Mark Price since 2025-09-02.
 */
export const VENUE_COLLATERAL_POLICIES_2026: Record<MarginVenueId, VenueCollateralPolicy> = {
  deribit: {
    venue: "deribit",
    haircuts: {
      BTC: "0",
      ETH: "0",
      USDC: "0",
      BUIDL: "0.02",
      USYC: "0.02",
      USDT: "0.02",
      PAXG: "0.025",
      USDe: "0.05",
      stETH: "0.075",
      SOL: "0.15",
    },
    excludedAssets: ["BNB"],
    adlExemptPerps: ["BTC", "ETH", "SOL", "XRP", "HYPE", "AVAX", "TRX"],
    adlPriorityScore: 98,
    markPriceMm: true,
    walletBoundaries: {
      deribitNativeOnly: ["stETH", "USDe", "USYC", "BUIDL"],
      deribitCbbmOnly: ["HYPE", "LINK", "AAVE", "EURC"],
    },
  },
  okx: {
    venue: "okx",
    haircuts: {
      USDT: "0",
      USDC: "0.005",
      BTC: "0.02",
      ETH: "0.02",
      SOL: "0.03",
    },
    excludedAssets: ["USDe"],
    adlExemptPerps: [], // Hedged leg demoted in ADL queue
    adlPriorityScore: 84,
    markPriceMm: true,
  },
  bybit: {
    venue: "bybit",
    haircuts: {
      USDT: "0",
      USDC: "0",
      USDe: "0",
      BTC: "0.02",
      ETH: "0.02",
      SOL: "0.05",
    },
    excludedAssets: [],
    adlExemptPerps: [],
    adlPriorityScore: 45, // Closes at bankruptcy price + cancels all active orders
    markPriceMm: true,
  },
  derive_v3: {
    venue: "derive_v3",
    haircuts: {
      USDC: "0",
      wETH: "0.05",
      wstETH: "0.10",
      sUSDe: "0.12",
      cbBTC: "0.05",
    },
    excludedAssets: [],
    adlExemptPerps: [],
    adlPriorityScore: 76,
    markPriceMm: true,
  },
  hyperliquid: {
    venue: "hyperliquid",
    haircuts: {
      USDC: "0",
    },
    excludedAssets: ["USDe", "stETH", "USDT", "BUIDL"],
    adlExemptPerps: [],
    adlPriorityScore: 70, // Transparent on-chain ADL rank
    markPriceMm: true,
  },
};

export interface StressMarginInput {
  venue: MarginVenueId;
  holdings: CollateralHolding[];
  /** Signed unrealized PnL of hedge leg in stress scenario (negative = loss) */
  hedgeStressUpnlUsd: string;
  /** Maintenance margin required under stress */
  stressMaintenanceMarginUsd: string;
  /** Target max MM utilization (default "0.70") */
  maxMmUtilization?: string;
  /** Available free USDC ready for top-up */
  availableFreeUsdc?: string;
}

export interface StressMarginReport {
  venue: MarginVenueId;
  effectiveCollateralNormalUsd: string;
  effectiveCollateralStressUsd: string;
  stressEquityUsd: string;
  stressMaintenanceMarginUsd: string;
  liquidatedWithoutBuffer: boolean;
  mmUtilizationStressPct: string;
  dynamicRebalanceBufferUsdc: string;
  blockNewRisk: boolean;
  triggerDeleverage: boolean;
  rejectedCollateralAssets: string[];
  breakdown: Array<{
    asset: string;
    haircutPct: string;
    normalEffectiveUsd: string;
    stressEffectiveUsd: string;
  }>;
}

/**
 * Continuous Effective Collateral Stress Test (100% Decimal arithmetic).
 * Buffer_USDC = max(0, MM_stress / u_max - (sum(Q_i * P_{i,stress} * (1 - h_i)) + uPnL_stress))
 */
export function computeDynamicRebalanceBuffer(
  input: StressMarginInput,
): StressMarginReport {
  const policy = VENUE_COLLATERAL_POLICIES_2026[input.venue];
  const uMax = new Decimal(input.maxMmUtilization ?? "0.70");
  const mmStress = new Decimal(input.stressMaintenanceMarginUsd);
  const upnlStress = new Decimal(input.hedgeStressUpnlUsd);

  let totalNormal = new Decimal(0);
  let totalStress = new Decimal(0);
  const rejectedCollateralAssets: string[] = [];
  const breakdown: StressMarginReport["breakdown"] = [];

  for (const h of input.holdings) {
    if (policy.excludedAssets.includes(h.asset) || !(h.asset in policy.haircuts)) {
      rejectedCollateralAssets.push(h.asset);
      breakdown.push({
        asset: h.asset,
        haircutPct: "100.00",
        normalEffectiveUsd: "0.00",
        stressEffectiveUsd: "0.00",
      });
      continue;
    }

    const qty = new Decimal(h.quantity);
    const spot = new Decimal(h.spotUsd);
    const haircut = new Decimal(policy.haircuts[h.asset]);
    const keepFactor = new Decimal(1).minus(haircut);

    const underlyingShock = new Decimal(h.underlyingShockPct ?? "0");
    const depegShock = new Decimal(h.depegShockPct ?? "0");

    const normalEff = qty.mul(spot).mul(keepFactor);
    const stressedPrice = spot
      .mul(new Decimal(1).plus(underlyingShock))
      .mul(new Decimal(1).plus(depegShock));
    const stressEff = Decimal.max(0, qty.mul(stressedPrice).mul(keepFactor));

    totalNormal = totalNormal.plus(normalEff);
    totalStress = totalStress.plus(stressEff);
    breakdown.push({
      asset: h.asset,
      haircutPct: haircut.mul(100).toFixed(2),
      normalEffectiveUsd: normalEff.toFixed(2),
      stressEffectiveUsd: stressEff.toFixed(2),
    });
  }

  const stressEquity = totalStress.plus(upnlStress);
  const liquidatedWithoutBuffer = stressEquity.lt(mmStress);
  const targetEquity = mmStress.div(uMax);
  const buffer = Decimal.max(0, targetEquity.minus(stressEquity));

  const utilPct = stressEquity.gt(0)
    ? mmStress.div(stressEquity).mul(100)
    : new Decimal("999.99");

  const freeUsdc = new Decimal(input.availableFreeUsdc ?? "0");
  const blockNewRisk =
    rejectedCollateralAssets.length > 0 ||
    (input.availableFreeUsdc !== undefined && freeUsdc.lt(buffer));
  const triggerDeleverage = liquidatedWithoutBuffer || blockNewRisk;

  return {
    venue: input.venue,
    effectiveCollateralNormalUsd: totalNormal.toFixed(2),
    effectiveCollateralStressUsd: totalStress.toFixed(2),
    stressEquityUsd: stressEquity.toFixed(2),
    stressMaintenanceMarginUsd: mmStress.toFixed(2),
    liquidatedWithoutBuffer,
    mmUtilizationStressPct: utilPct.toFixed(2),
    dynamicRebalanceBufferUsdc: buffer.toFixed(2),
    blockNewRisk,
    triggerDeleverage,
    rejectedCollateralAssets,
    breakdown,
  };
}

export interface AdlRouteDecision {
  recommendedVenue: MarginVenueId;
  rankedVenues: Array<{
    venue: MarginVenueId;
    adlExempt: boolean;
    score: number;
    reasonRu: string;
  }>;
}

/**
 * ADL-Aware Routing: prefers Deribit option-listed perps (ADL-exempt) and OKX hedged priority
 * over naked Bybit leveraged perps when hedge leg carries high stress uPnL.
 */
export function rankAdlImmuneVenues(params: {
  asset: string;
  isHedgedWithOptionsOrPm: boolean;
  candidates?: MarginVenueId[];
}): AdlRouteDecision {
  const assetUpper = params.asset.toUpperCase();
  const candidates = params.candidates ?? [
    "deribit",
    "okx",
    "derive_v3",
    "hyperliquid",
    "bybit",
  ];

  const ranked = candidates
    .map((venue) => {
      const p = VENUE_COLLATERAL_POLICIES_2026[venue];
      const adlExempt = p.adlExemptPerps.includes(assetUpper);
      let score = p.adlPriorityScore;
      if (adlExempt) score += 20;
      if (venue === "okx" && params.isHedgedWithOptionsOrPm) score += 10;

      const reasonRu = adlExempt
        ? `Перп ${assetUpper} освобождён от ADL (листинг опционов на Deribit).`
        : venue === "okx"
          ? "Хеджированная нога понижается в очереди ADL (Portfolio Margin Risk Unit)."
          : venue === "bybit"
            ? "Повышенный риск ADL: принудительное закрытие по цене банкротства + отмена всех ордеров."
            : venue === "hyperliquid"
              ? "Прозрачный ончейн-ранг ADL, только USDC кросс-залог."
              : "Ончейн Risk Universe без кросс-неттинга между юниверсами.";
      return { venue, adlExempt, score, reasonRu };
    })
    .sort((a, b) => b.score - a.score);

  return {
    recommendedVenue: ranked[0]?.venue ?? "deribit",
    rankedVenues: ranked,
  };
}

export interface WalletBoundaryCheck {
  allowed: boolean;
  blockReason?: string;
  rewardChurnWarning?: string;
}

/**
 * Enforces Deribit Native vs CBBM wallet separation and BUIDL/USDe daily-min equity reward windows.
 */
export function validateWalletAndRewardBoundary(params: {
  venue: MarginVenueId;
  asset: string;
  targetWallet: WalletRail;
  isIntradayCollateralTransfer?: boolean;
}): WalletBoundaryCheck {
  const policy = VENUE_COLLATERAL_POLICIES_2026[params.venue];
  if (policy.excludedAssets.includes(params.asset)) {
    return {
      allowed: false,
      blockReason: `Актив ${params.asset} исключён из списка залогов на ${params.venue}.`,
    };
  }

  if (params.venue === "deribit" && policy.walletBoundaries) {
    if (
      policy.walletBoundaries.deribitNativeOnly.includes(params.asset) &&
      params.targetWallet === "deribit_cbbm"
    ) {
      return {
        allowed: false,
        blockReason: `${params.asset} разрешён ТОЛЬКО на кошельке Deribit Native (отправка на CBBM требует Coin Recovery).`,
      };
    }
    if (
      policy.walletBoundaries.deribitCbbmOnly.includes(params.asset) &&
      params.targetWallet === "deribit_native"
    ) {
      return {
        allowed: false,
        blockReason: `${params.asset} разрешён ТОЛЬКО на кошельке CBBM (несовместим с Deribit Native).`,
      };
    }
  }

  let rewardChurnWarning: string | undefined;
  if (
    params.venue === "deribit" &&
    params.isIntradayCollateralTransfer &&
    (params.asset === "BUIDL" || params.asset === "USDe")
  ) {
    rewardChurnWarning =
      params.asset === "BUIDL"
        ? "Внимание: доходность BUIDL (окно 24ч до 20:00 UTC, комиссия 5%) начисляется на минимальный суточный баланс — внутридневной вывод обнулит дневной доход."
        : "Внимание: награды USDe (5-минутные снимки, комиссия 5%) считаются по минимальному суточному эквити — избегайте кратковременных переводов.";
  }

  return { allowed: true, rewardChurnWarning };
}
