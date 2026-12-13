import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import {
  calibrateSsviSurface,
  computeDealerGexProfile,
  evaluateMertonJumpDiffusion,
  optimizeContractsForIntent,
  parseForecastDeterministic,
  runJumpTailSanityFilter,
  type CalibratedSsviSurface,
  type CrossMarketScanResult,
  type DealerGexProfile,
  type ForecastIntent,
  type JumpTailSanityResult,
  type MjdResult,
  type OptimizationResult,
  type SupportedAsset,
} from "@/packages/quant-engine";
import {
  auditOracleAndBasis,
  computeCrisisMultiAssetKelly,
  computeRockafellarUryasevCVaR,
  rankAdlImmuneVenues,
  type AdlRouteDecision,
  type MultiAssetKellyResult,
  type OracleAuditVerdict,
} from "@/packages/risk-engine";
import {
  hashRationaleSha256,
  sanitizeUntrustedMarketText,
  TradeIntentSchema,
  type TradeIntent,
} from "@/packages/execution-engine";
import { getAggregatedMarket } from "@/lib/venues/aggregator";
import { runOnDemandCrossMarketScan } from "@/lib/prediction-markets/aggregator";

export interface AccumulationTranche {
  step: number;
  allocationPct: number;
  amountUsd: number;
  executionRule: string;
}

export interface AgentInvestmentPlaybook {
  generatedAt: string;
  dryRunOnly: true;
  intent: ForecastIntent;
  marketRegime: {
    gex: DealerGexProfile;
    ssviValid: boolean;
    ssviCalendarFree: boolean;
    mjdTailCheck: MjdResult;
    jumpTailSanity: JumpTailSanityResult | null;
  };
  optionsTop3: OptimizationResult["cards"];
  trapAdvisory: OptimizationResult["trapAdvisory"];
  crossMarket: {
    optionsLiveCount: number;
    pmLiveCount: number;
    unifiedComparison: CrossMarketScanResult["unifiedComparison"];
    topLocks: CrossMarketScanResult["superReplicationLocks"];
    topShield: CrossMarketScanResult["volatilityShields"][number] | null;
    tailSignals: CrossMarketScanResult["tailSignals"];
  };
  entryAndAccumulationPlan: {
    primaryRecommendation: string;
    whyThisInstrument: string;
    tranches: AccumulationTranche[];
    exitAndLifecycleRules: string[];
  };
  institutionalRisk: {
    promptSanitized: boolean;
    injectionBlocked: boolean;
    adlRouting: AdlRouteDecision;
    oracleAudit: OracleAuditVerdict;
    crisisKelly: MultiAssetKellyResult;
    scenarioCvar95Usd: number;
    proposedTradeIntent: TradeIntent | null;
  };
  markdownSummary: string;
}

/**
 * Closed Operator AI-Agent Investment Advisor.
 * Takes a free-form investment idea / question and builds a 100% deterministic
 * multi-venue entry, position-building, hedging, and exit playbook.
 */
export async function buildInvestmentPlaybook(input: {
  question: string;
  assetOverride?: SupportedAsset;
  budgetOverrideUsd?: number;
  includeDemoFallback?: boolean;
}): Promise<AgentInvestmentPlaybook> {
  const sanitized = sanitizeUntrustedMarketText(input.question);
  const safeQuestion = sanitized.cleanText || "ETH до 900 за 80 дней, бюджет $500";
  const initialParsed = parseForecastDeterministic(safeQuestion);
  const asset = input.assetOverride ?? initialParsed.asset;

  const includeDemo = input.includeDemoFallback ?? false;
  const [optSnapInitial, crossSnap] = await Promise.all([
    getAggregatedMarket(asset, { includeDemoFallback: includeDemo }),
    runOnDemandCrossMarketScan({
      asset,
      budgetUsd: input.budgetOverrideUsd ?? initialParsed.budgetUsd,
      targetPrice: initialParsed.targetPrice,
      horizonDays: initialParsed.horizonDays,
      rawQuery: safeQuestion,
      includeDemoFallback: includeDemo,
    }),
  ]);
  const optSnap =
    optSnapInitial.contracts.length > 0
      ? optSnapInitial
      : await getAggregatedMarket(asset, { includeDemoFallback: true });

  const nowMs = optSnap.updatedAtMs;
  const intent: ForecastIntent = {
    ...parseForecastDeterministic(safeQuestion, { [asset]: optSnap.spotUsd }, nowMs),
    asset,
    currentSpot: optSnap.spotUsd,
    ...(input.budgetOverrideUsd ? { budgetUsd: input.budgetOverrideUsd } : {}),
  };

  const ssvi: CalibratedSsviSurface = calibrateSsviSurface(
    optSnap.contracts,
    optSnap.spotUsd,
    nowMs,
  );
  const gex = computeDealerGexProfile(optSnap.contracts, optSnap.spotUsd, { nowMs });
  const optResult = optimizeContractsForIntent(optSnap.contracts, intent, { nowMs });

  const atmIv = (gex.iv30dPct || 70.5) / 100;
  const mjdTailCheck = evaluateMertonJumpDiffusion({
    spot: optSnap.spotUsd,
    strike: intent.targetPrice,
    timeYears: Math.max(1, intent.horizonDays) / 365,
    totalVol: atmIv,
    lambda: 4,
    muJ: -0.18,
    sigmaJ: 0.18,
  });

  const pmCandidate = crossSnap.unifiedComparison?.predictionMarket;
  const jumpTailSanity = pmCandidate
    ? runJumpTailSanityFilter({
        spot: optSnap.spotUsd,
        strike: intent.targetPrice,
        daysToExpiry: intent.horizonDays,
        atmIv,
        pmYesPrice: pmCandidate.askPrice,
        direction: intent.direction === "bullish" ? "above" : "below",
      })
    : null;

  const bestCard = optResult.cards[1] ?? optResult.cards[0]; // Prefer balanced buffer or top ROI
  const bestLock = crossSnap.superReplicationLocks[0] ?? null;
  const primaryRecommendation =
    bestLock && bestLock.economics.taker.isProfitable
      ? `${bestLock.title} (Мин. +${bestLock.economics.taker.guaranteedMinProfitPct.toFixed(1)}%, Джекпот середины +${bestLock.economics.taker.goldenMiddleJackpotRoiPct.toFixed(0)}%)`
      : bestCard
        ? `${bestCard.valuation.contract.optionType.toUpperCase()} $${bestCard.valuation.contract.strike} до ${bestCard.valuation.contract.expiryDate} на ${bestCard.valuation.contract.venueName} (All-In $${bestCard.valuation.execution.allInPricePerContractUsd.toFixed(2)})`
        : "Нет ликвидного контракта в заданном коридоре";

  const whyThisInstrument =
    crossSnap.unifiedComparison?.verdictExplanation ?? gex.regimeSummaryRu;

  // Staged 3-tranche position accumulation plan (avoids moving thin books + manages IV timing)
  const b = intent.budgetUsd;
  const tranches: AccumulationTranche[] =
    bestLock && bestLock.economics.taker.isProfitable
      ? [
          {
            step: 1,
            allocationPct: 50,
            amountUsd: Math.round(b * 0.5),
            executionRule: `Тонкая нога первой: ${bestLock.leggingOrder} (проверка ликвидности без проскальзывания).`,
          },
          {
            step: 2,
            allocationPct: 30,
            amountUsd: Math.round(b * 0.3),
            executionRule: `Добор через лимитку Maker (0% комиссии) при удержании цены замка < ${(bestLock.economics.maker.lockCost * 100).toFixed(1)}¢.`,
          },
          {
            step: 3,
            allocationPct: 20,
            amountUsd: b - Math.round(b * 0.5) - Math.round(b * 0.3),
            executionRule: "Резерв на ребалансировку или усреднение, если перекос хвоста расширится еще на +2 п.п.",
          },
        ]
      : [
          {
            step: 1,
            allocationPct: 40,
            amountUsd: Math.round(b * 0.4),
            executionRule: `Базовый вход (Maker-лимитка внутри спреда или IOC по лучшему All-In на ${bestCard?.valuation.contract.venueName ?? "Deribit/Binance"}).`,
          },
          {
            step: 2,
            allocationPct: 35,
            amountUsd: Math.round(b * 0.35),
            executionRule:
              gex.regime === "positive_dampening"
                ? "Добор при откате цены к споту / снижении IV (режим позитивной гаммы сдерживает импульс)."
                : "Добор при подтверждении пробоя уровня Gamma Flip / стены дилеров (режим негативной гаммы ускоряет тренд).",
          },
          {
            step: 3,
            allocationPct: 25,
            amountUsd: b - Math.round(b * 0.4) - Math.round(b * 0.35),
            executionRule:
              "Тактический резерв: либо добавка в более длинную экспирацию (+23д запаса), либо финансирование Perp-хеджа при входе в деньги.",
          },
        ];

  const exitAndLifecycleRules = [
    "Optimal Stopping: фиксировать прибыль досрочно, если захвачено ≥70% целевого профита, а предельный остаточный APY упал ниже 9%.",
    "Perp Synthetic Lock: если опцион ушел глубоко в деньги и спред стакана >3%, запирайте прибыль встречным Perp (-Δ_net) вместо продажи в широкий спред (экономия до ~85%).",
    "Pin Risk Guard: при приближении спота <5% к страйку за <72ч до экспирации бинарной ноги — немедленно снять позицию или стабилизировать дельту.",
    ...(jumpTailSanity?.warning ? [jumpTailSanity.warning] : []),
  ];

  const adlRouting = rankAdlImmuneVenues({
    asset,
    isHedgedWithOptionsOrPm: true,
  });

  const oracleAudit = auditOracleAndBasis({
    pmVenue: bestLock?.pmVenueName ?? pmCandidate?.venueName ?? "Polymarket Int",
    optionVenue: bestCard?.valuation.contract.venueName ?? "Deribit",
    oracleSource: "chainlink_60s_twap",
    pmExpiryUtcIso: `${bestCard?.valuation.contract.expiryDate ?? "2027-02-26"}T08:00:00Z`,
    optionExpiryUtcIso: `${bestCard?.valuation.contract.expiryDate ?? "2027-02-26"}T08:00:00Z`,
    pmPayoffType: "european_close",
    optionPayoffType: "european_close",
    pmSettlementCurrency: "LINEAR_STABLE",
    optionSettlementCurrency:
      bestCard?.valuation.contract.settlementType === "inverse"
        ? "INVERSE_COIN"
        : "LINEAR_STABLE",
    annualizedIv: atmIv,
    nowUtcIso: new Date(nowMs).toISOString(),
  });

  const crisisKelly = computeCrisisMultiAssetKelly({
    assets: [
      { name: `${asset} Primary Option`, expectedReturn: 0.18, volatility: atmIv },
      { name: "Cross-Market Hedge", expectedReturn: 0.12, volatility: atmIv * 0.75 },
    ],
    rhoStress: 0.85,
    lambda: 0.25,
    maxStressCvar975: 0.25,
  });

  // Discrete loss distribution across scenarios for Rockafellar-Uryasev 95% CVaR
  const scenarioLosses = [
    ...Array.from({ length: 70 }, () => 0),
    ...Array.from({ length: 20 }, () => intent.budgetUsd * 0.45),
    ...Array.from({ length: 10 }, () => intent.budgetUsd),
  ];
  const scenarioCvar95Usd = Number(
    computeRockafellarUryasevCVaR(scenarioLosses, 0.95).cvarAtAlpha.toFixed(2),
  );

  // Build strict Prompt #4 JSON TradeIntent (only if not blocked by IPI)
  const venueEnumMap: Record<string, TradeIntent["venue"]> = {
    deribit: "DERIBIT",
    okx: "OKX",
    bybit: "BYBIT",
    binance: "BINANCE",
    derive: "DERIVE_V3",
    delta: "DELTA",
    aevo: "AEVO",
    paradex: "PARADEX",
    coinbase: "COINBASE",
  };
  let proposedTradeIntent: TradeIntent | null = null;
  if (!sanitized.injectionDetected && bestCard) {
    const c = bestCard.valuation.contract;
    const mappedVenue = venueEnumMap[c.venueId] ?? "DERIBIT";
    const limitPriceDec = new Decimal(
      Math.max(0.01, bestCard.valuation.execution.allInPricePerContractUsd),
    ).toFixed(2);
    const qtyDec = new Decimal(
      Math.max(0.01, bestCard.valuation.execution.filledContracts),
    ).toFixed(2);
    const candidate = {
      intent_id: randomUUID(),
      created_at_ms: nowMs,
      venue: mappedVenue,
      instrument: c.symbol || `${asset}-${c.expiryDate}-${c.strike}-${c.optionType[0].toUpperCase()}`,
      settlement_type:
        c.settlementType === "inverse"
          ? ("INVERSE_COIN" as const)
          : c.settlementCurrency === "USDT"
            ? ("LINEAR_USDT" as const)
            : ("LINEAR_USDC" as const),
      side: "BUY" as const,
      order_type: "LIMIT_POST_ONLY" as const,
      limit_price: limitPriceDec,
      quantity: qtyDec,
      max_slippage_bps: 50,
      oracle_tier: oracleAudit.oracleTier,
      rationale_hash: hashRationaleSha256(primaryRecommendation),
    };
    const parsedIntent = TradeIntentSchema.safeParse(candidate);
    if (parsedIntent.success) proposedTradeIntent = parsedIntent.data;
  }

  const markdownSummary = [
    `## Инвест-разбор OptiFlow: ${intent.asset} → $${intent.targetPrice} за ${intent.horizonDays} дн. (бюджет $${intent.budgetUsd})`,
    `- **Спот:** $${optSnap.spotUsd.toLocaleString("en-US")} (${optSnap.spotSource}) | **Режим GEX:** ${gex.regimeLabelRu} (Net GEX ${gex.totalNetGexUsdM.toFixed(1)}M USD, Gamma Flip $${gex.gammaFlipUsd ?? "—"})`,
    `- **Поверхность SSVI:** ${ssvi.allSlicesValid && ssvi.calendarArbitrageFree ? "безарбитражная (Дюрлеман OK)" : "требует осторожности"} | **MJD vs BS хвост:** ${(mjdTailCheck.probBelowStrike * 100).toFixed(2)}% vs ${(mjdTailCheck.bsProbBelowStrike * 100).toFixed(2)}%`,
    `- **Лучший вход:** ${primaryRecommendation}`,
    `- **Почему:** ${whyThisInstrument}`,
    `- **Набор позиции (3 транша):** ${tranches.map((t) => `${t.step}) ${t.allocationPct}% ($${t.amountUsd}) — ${t.executionRule}`).join(" ")}`,
    `- **Институциональный риск:** ADL-приоритет → ${adlRouting.recommendedVenue.toUpperCase()} | Oracle Tier ${oracleAudit.oracleTier} (${oracleAudit.status}) | Кризис-Келли (ρ=0.85): ${crisisKelly.crisisTotalAllocationPct}% банка | 95% CVaR: $${scenarioCvar95Usd}`,
    `- **Анти-ловушка:** ${optResult.trapAdvisory.headline}`,
  ].join("\n");

  return {
    generatedAt: new Date(nowMs).toISOString(),
    dryRunOnly: true,
    intent,
    marketRegime: {
      gex,
      ssviValid: ssvi.allSlicesValid,
      ssviCalendarFree: ssvi.calendarArbitrageFree,
      mjdTailCheck,
      jumpTailSanity,
    },
    optionsTop3: optResult.cards,
    trapAdvisory: optResult.trapAdvisory,
    crossMarket: {
      optionsLiveCount: crossSnap.optionsLiveCount,
      pmLiveCount: crossSnap.pmLiveCount,
      unifiedComparison: crossSnap.unifiedComparison,
      topLocks: crossSnap.superReplicationLocks.slice(0, 3),
      topShield: crossSnap.volatilityShields[0] ?? null,
      tailSignals: crossSnap.tailSignals.slice(0, 3),
    },
    entryAndAccumulationPlan: {
      primaryRecommendation,
      whyThisInstrument,
      tranches,
      exitAndLifecycleRules,
    },
    institutionalRisk: {
      promptSanitized: true,
      injectionBlocked: sanitized.injectionDetected,
      adlRouting,
      oracleAudit,
      crisisKelly,
      scenarioCvar95Usd,
      proposedTradeIntent,
    },
    markdownSummary,
  };
}
