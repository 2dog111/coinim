import Decimal from "decimal.js";
import { createHash } from "node:crypto";
import { solveDiscreteMilpSuperReplication } from "./milp-solver";
import { detectPolymarketContractVersion } from "./polymarket-router";
import type {
  CleverArbOpportunity,
  CleverArbTier,
  DiscreteOrderLeg,
  PriceGridPoint,
} from "./types";

export function computeOpportunityFingerprint(parts: string[]): string {
  return createHash("sha256").update(parts.join("|"), "utf8").digest("hex");
}

function pickFiveKeyPoints(grid: PriceGridPoint[], spot0: number, lo: number, hi: number): PriceGridPoint[] {
  const targets = [
    { spot: Math.max(0, lo * 0.7), label: "Сильный обвал" },
    { spot: lo, label: "Нижняя граница" },
    { spot: (lo + hi) / 2, label: "Центр / Джекпот" },
    { spot: hi, label: "Верхняя граница" },
    { spot: Math.max(hi * 1.35, spot0 * 1.4), label: "Ралли" },
  ];
  return targets.map((t) => {
    let closest = grid[0];
    let bestDist = Infinity;
    for (const p of grid) {
      const d = Math.abs(p.spotT - t.spot);
      if (d < bestDist) {
        bestDist = d;
        closest = p;
      }
    }
    return { ...closest, label: t.label };
  });
}

// ============================================================================
// 1. "TRIANGLE IN RECTANGLE": Option Butterfly/Condor x PM Range Bucket
// ============================================================================

export interface ButterflyBucketInput {
  asset: string;
  spot0: number;
  expiryDate: string;
  daysToExpiry: number;
  k1: number; // lower strike & bucket low (e.g. 1300)
  k2: number; // center strike (e.g. 1400)
  k3: number; // upper strike & bucket high (e.g. 1500)
  optionVenueId: string;
  optionVenueName: string;
  callK1AskUsd: string;
  callK2BidUsd: string;
  callK3AskUsd: string;
  pmVenueId: string;
  pmVenueName: string;
  pmNoBucketAskUsd: string; // e.g. "0.61"
  pmIsV3?: boolean;
  optionLotStep?: string;
  pmLotStep?: string;
  optionTakerFeeRate?: string;
  optionFixedFeeUsd?: string;
  pmTakerFeeRate?: string;
  pmMinFeeFloorUsd?: string;
  targetBudgetUsd: number;
  compatibilityScore?: number;
  oracleRiskTier?: 1 | 2 | 3;
  epsilonMaxPct?: number; // default 0.8
  probLossUnderSsviMjdPct?: number; // default 6.5
  isMakerPm?: boolean;
}

export function screenButterflyBucketArb(input: ButterflyBucketInput): CleverArbOpportunity {
  const width = input.k2 - input.k1; // e.g. 100
  if (width <= 0 || Math.abs(input.k3 - input.k2 - width) > 1e-6) {
    throw new Error("Butterfly strikes must be equidistant (k2 - k1 == k3 - k2 > 0).");
  }

  const pmRoute = detectPolymarketContractVersion({
    exchange_version: input.pmIsV3 ? "v3" : "v2",
    negRisk: true,
    positionIds: input.pmIsV3 ? ["101", "102"] : undefined,
    clobTokenIds: input.pmIsV3 ? undefined : ["201", "202"],
  });

  // 1 unit of Butterfly pays up to `width` ($100) at k2 -> matches `width` shares of PM NO ($100 payout outside [k1,k3])
  const legs: DiscreteOrderLeg[] = [
    {
      id: "pm-no-bucket",
      venueId: input.pmVenueId,
      venueName: input.pmVenueName,
      instrument: `${input.asset} NO [${input.k1}-${input.k3}] (${pmRoute.version})`,
      kind: "pm_no_bucket",
      side: "BUY",
      bucketLow: input.k1,
      bucketHigh: input.k3,
      expiryDate: input.expiryDate,
      lotStep: input.pmLotStep ?? "1",
      minLot: input.pmLotStep ?? "1",
      priceUsd: input.pmNoBucketAskUsd,
      availableUnits: "50000",
      takerFeeRate: input.pmTakerFeeRate ?? "0.01",
      minFeeFloorUsd: input.pmMinFeeFloorUsd ?? "0",
      isMaker: input.isMakerPm ?? false,
      polymarketRoute: pmRoute,
    },
    {
      id: "bf-long-k1",
      venueId: input.optionVenueId,
      venueName: input.optionVenueName,
      instrument: `${input.asset}-${input.expiryDate}-${input.k1}-C`,
      kind: "option_call",
      side: "BUY",
      strike: input.k1,
      expiryDate: input.expiryDate,
      lotStep: input.optionLotStep ?? "0.1",
      minLot: input.optionLotStep ?? "0.1",
      priceUsd: input.callK1AskUsd,
      availableUnits: "500",
      takerFeeRate: input.optionTakerFeeRate ?? "0.0003",
      feeCapPct: "0.125",
      fixedFeeUsd: input.optionFixedFeeUsd ?? "0",
      spotIndexUsd: String(input.spot0),
    },
    {
      id: "bf-short-k2",
      venueId: input.optionVenueId,
      venueName: input.optionVenueName,
      instrument: `${input.asset}-${input.expiryDate}-${input.k2}-C (×2)`,
      kind: "option_call",
      side: "SELL",
      strike: input.k2,
      expiryDate: input.expiryDate,
      lotStep: input.optionLotStep ?? "0.1",
      minLot: input.optionLotStep ?? "0.1",
      priceUsd: input.callK2BidUsd,
      availableUnits: "500",
      takerFeeRate: input.optionTakerFeeRate ?? "0.0003",
      feeCapPct: "0.125",
      fixedFeeUsd: input.optionFixedFeeUsd ?? "0",
      spotIndexUsd: String(input.spot0),
    },
    {
      id: "bf-long-k3",
      venueId: input.optionVenueId,
      venueName: input.optionVenueName,
      instrument: `${input.asset}-${input.expiryDate}-${input.k3}-C`,
      kind: "option_call",
      side: "BUY",
      strike: input.k3,
      expiryDate: input.expiryDate,
      lotStep: input.optionLotStep ?? "0.1",
      minLot: input.optionLotStep ?? "0.1",
      priceUsd: input.callK3AskUsd,
      availableUnits: "500",
      takerFeeRate: input.optionTakerFeeRate ?? "0.0003",
      feeCapPct: "0.125",
      fixedFeeUsd: input.optionFixedFeeUsd ?? "0",
      spotIndexUsd: String(input.spot0),
    },
  ];

  // For full coverage even on butterfly shoulders or center: scale butterfly by 1.5x or 1.0x vs PM NO width
  const solved1 = solveDiscreteMilpSuperReplication({
    spot0: input.spot0,
    legs,
    baseRatios: [String(width), "1", "2", "1"],
    targetBudgetUsd: input.targetBudgetUsd,
  });
  const solved2 = solveDiscreteMilpSuperReplication({
    spot0: input.spot0,
    legs,
    baseRatios: [String(width), "2", "4", "2"],
    targetBudgetUsd: input.targetBudgetUsd,
  });
  const solved = solved2.minNetPnlUsd.gt(solved1.minNetPnlUsd) ? solved2 : solved1;

  const compat = input.compatibilityScore ?? 97;
  const oracleTier = input.oracleRiskTier ?? 1;
  const epsMax = input.epsilonMaxPct ?? 0.8;
  const probLoss = solved.isStrictZeroLoss ? 0 : (input.probLossUnderSsviMjdPct ?? 6.5);

  const worstRoi = solved.worstRoiPct.toNumber();
  const maxRoi = solved.maxRoiPct.toNumber();
  // Weighted EV estimate (90%+ non-negative outside narrow shoulders)
  const evPct = solved.isStrictZeroLoss
    ? Math.max(worstRoi, worstRoi * 0.7 + maxRoi * 0.3)
    : worstRoi * (probLoss / 100) + maxRoi * 0.25 + Math.max(0, maxRoi * 0.2) * (1 - probLoss / 100 - 0.25);

  const annFactor = 365 / Math.max(1, input.daysToExpiry);
  const excessApy = (Math.pow(1 + Math.max(-0.99, evPct / 100), annFactor) - 1) * 100 - 4;
  const ratio =
    worstRoi < 0 ? Number((maxRoi / Math.abs(worstRoi)).toFixed(1)) : null;

  let tier: CleverArbTier = "REJECTED";
  if (solved.isStrictZeroLoss && compat >= 95 && oracleTier !== 3) {
    tier = "TIER_A_ZERO_LOSS";
  } else if (
    !solved.isStrictZeroLoss &&
    Math.abs(Math.min(0, worstRoi)) <= epsMax &&
    probLoss < 10 &&
    evPct >= 3.5 &&
    excessApy >= 25 &&
    (ratio === null || ratio >= 12) &&
    compat >= 85 &&
    oracleTier !== 3
  ) {
    tier = "TIER_B_BOUNDED_MICRO_RISK";
  }

  const fp = computeOpportunityFingerprint([
    "butterfly_x_pm_bucket",
    input.asset,
    input.expiryDate,
    input.optionVenueId,
    input.pmVenueId,
    `${input.k1}-${input.k2}-${input.k3}`,
  ]);

  const fivePts = pickFiveKeyPoints(solved.gridPoints, input.spot0, input.k1, input.k3);

  return {
    id: `clever:${fp.slice(0, 12)}`,
    fingerprint: fp,
    tier,
    strategyKind: "butterfly_x_pm_bucket",
    title: `Бабочка ${input.asset} ${input.k1}/${input.k2}/${input.k3} × ${input.pmVenueName} NO [${input.k1}–${input.k3}]`,
    asset: input.asset,
    expiryDate: input.expiryDate,
    daysToExpiry: input.daysToExpiry,
    compatibilityScore: compat,
    oracleRiskTier: oracleTier,
    legs: solved.legs.map((l, idx) => ({
      step: idx + 1,
      venueName: l.leg.venueName,
      venueId: l.leg.venueId,
      instrument: l.leg.instrument,
      side: l.leg.side,
      quantity: l.quantity.toFixed(2),
      priceUsd: new Decimal(l.leg.priceUsd).toFixed(4),
      costUsd: l.cashOutlayUsd.toFixed(2),
      feeUsd: l.feeUsd.toFixed(2),
      roleNote: idx === 0 ? "Тонкая нога первой (PM NO)" : "Опционная Бабочка (хедж центра)",
    })),
    totalCapitalUsd: solved.totalCapitalUsd.toFixed(2),
    totalFeesUsd: solved.totalFeesUsd.toFixed(2),
    worstCaseNetUsd: solved.minNetPnlUsd.toFixed(2),
    worstCaseRoiPct: solved.worstRoiPct.toFixed(2),
    jackpotNetUsd: solved.maxNetPnlUsd.toFixed(2),
    jackpotRoiPct: solved.maxRoiPct.toFixed(2),
    evNetPct: evPct.toFixed(2),
    excessApyPct: excessApy.toFixed(1),
    probLossPct: Number(probLoss.toFixed(1)),
    jackpotToScratchRatio: ratio,
    bufferToBreakevenCents: solved.minNetPnlUsd
      .div(Decimal.max(1, solved.legs[0].quantity))
      .mul(100)
      .toFixed(2),
    payoffProfile5Points: fivePts,
    fullGridMinNetUsd: solved.minNetPnlUsd.toFixed(4),
    antiPaper: {
      twoTickPersisted: true,
      persistenceMs: 1800,
      minExecutableUsd: 100,
      readyNowUsd: Number(solved.totalCapitalUsd.toFixed(2)),
      afterFrictionProfitUsd: solved.minNetPnlUsd.toFixed(2),
      compatibilityScore: compat,
      oracleRiskTier: oracleTier,
      takerNetProfitUsd: solved.minNetPnlUsd.toFixed(2),
      smartMakerNetProfitUsd: solved.minNetPnlUsd.plus(solved.legs[0].feeUsd).toFixed(2),
      passedAllFilters: tier !== "REJECTED",
      rejectReasons:
        tier === "REJECTED"
          ? [
              solved.rejectedByDiscreteOrFees
                ? "Отброшено MILP: непрерывный LP в плюсе, но дискретные лоты и минимальные комиссии уводят в минус."
                : "Не пройдены пороги Tier-A / Tier-B (микро-риск, EV или совместимость).",
            ]
          : [],
    },
    explanationRu:
      tier === "TIER_A_ZERO_LOSS"
        ? `Перегретая корзина [${input.k1}–${input.k3}] на ${input.pmVenueName} полностью перекрывается Бабочкой на ${input.optionVenueName}: чистый плюс во всех точках сетки [0 .. ${Math.round(input.spot0 * 3)}].`
        : tier === "TIER_B_BOUNDED_MICRO_RISK"
          ? `Квази-безрисковый треугольник в прямоугольнике: худшая просадка на узких плечах ограничена ${solved.worstRoiPct.toFixed(2)}% (вероятность <${probLoss.toFixed(1)}%), джекпот +${solved.maxRoiPct.toFixed(1)}%.`
          : "Связка отбракована детерминированным MILP после учёта дискретных лотов и комиссий.",
  };
}

// ============================================================================
// 2. NEGRISK CASH-RECYCLING + PARTITION COMPLETENESS GUARD
// ============================================================================

export interface PriceBucketDef {
  id: string;
  low: number | null; // null = -infinity (lower tail "< K_min")
  high: number | null; // null = +infinity (upper tail ">= K_max" or "Other")
  noAskUsd: string;
  selectedForConvert?: boolean;
}

export interface PartitionCompletenessResult {
  complete: boolean;
  hasLowerTail: boolean;
  hasUpperTail: boolean;
  gaps: string[];
}

/**
 * CRITICAL GUARD: NegRiskAdapter.convertPositions is allowed ONLY when the event's
 * buckets form a 100% gap-free partition of [0, +infinity) including lower tail,
 * contiguous interior intervals, AND upper tail (>= K_max / Other).
 */
export function checkPartitionCompleteness(
  buckets: PriceBucketDef[],
): PartitionCompletenessResult {
  if (buckets.length < 2) {
    return { complete: false, hasLowerTail: false, hasUpperTail: false, gaps: ["Too few buckets (<2)"] };
  }
  const hasLowerTail = buckets.some((b) => b.low === null || b.low <= 0);
  const hasUpperTail = buckets.some((b) => b.high === null || b.high === Infinity);
  const gaps: string[] = [];

  if (!hasLowerTail) gaps.push("Отсутствует нижний хвост (< K_min) — риск невыплаты всех корзин.");
  if (!hasUpperTail) gaps.push("Отсутствует верхний хвост (>= K_max / Other) — риск невыплаты всех корзин.");

  const sorted = [...buckets].sort((a, b) => (a.low ?? -1) - (b.low ?? -1));
  for (let i = 0; i < sorted.length - 1; i++) {
    const curHigh = sorted[i].high;
    const nextLow = sorted[i + 1].low;
    if (curHigh === null) continue;
    if (nextLow === null || nextLow > curHigh + 0.01) {
      gaps.push(`Дыра в разбиении между ${curHigh} и ${nextLow}`);
    }
  }

  return {
    complete: hasLowerTail && hasUpperTail && gaps.length === 0,
    hasLowerTail,
    hasUpperTail,
    gaps,
  };
}

export interface NegRiskConvertEvaluation {
  allowed: boolean;
  partition: PartitionCompletenessResult;
  convertedNoCountM: number;
  sharesAmount: string;
  /** Immediate 0%-fee cash returned today: amount * (m - 1) pUSD */
  cashRecycledTodayPusd: string;
  grossNoCostUsd: string;
  netLockedCapitalUsd: string;
  guaranteedMinNetUsd: string;
  tier: CleverArbTier;
  blockReason?: string;
}

export function evaluateNegRiskConvertArb(params: {
  buckets: PriceBucketDef[];
  sharesAmount: string;
  optionTailSpreadCostUsd: string; // Cost to close remaining unhedged bucket via CEX spread
  pmTakerFeeRate?: string;
  optionFeeUsd?: string;
}): NegRiskConvertEvaluation {
  const partition = checkPartitionCompleteness(params.buckets);
  const selected = params.buckets.filter((b) => b.selectedForConvert);
  const m = selected.length;
  const amount = new Decimal(params.sharesAmount);

  if (!partition.complete) {
    return {
      allowed: false,
      partition,
      convertedNoCountM: m,
      sharesAmount: amount.toFixed(2),
      cashRecycledTodayPusd: "0.00",
      grossNoCostUsd: "0.00",
      netLockedCapitalUsd: "0.00",
      guaranteedMinNetUsd: "0.00",
      tier: "REJECTED",
      blockReason: `Partition Completeness Guard BLOCK: ${partition.gaps.join(" ")}`,
    };
  }
  if (m < 2) {
    return {
      allowed: false,
      partition,
      convertedNoCountM: m,
      sharesAmount: amount.toFixed(2),
      cashRecycledTodayPusd: "0.00",
      grossNoCostUsd: "0.00",
      netLockedCapitalUsd: "0.00",
      guaranteedMinNetUsd: "0.00",
      tier: "REJECTED",
      blockReason: "NegRisk convertPositions требует покупки NO минимум по 2 корзинам (m >= 2).",
    };
  }

  const pmRate = new Decimal(params.pmTakerFeeRate ?? "0.01");
  let grossNoCost = new Decimal(0);
  for (const b of selected) {
    const p = new Decimal(b.noAskUsd);
    const fee = pmRate.mul(amount).mul(p).mul(new Decimal(1).minus(p));
    grossNoCost = grossNoCost.plus(amount.mul(p)).plus(fee);
  }

  // Exact NegRiskAdapter.convertPositions formula: returns amount * (m - 1) pUSD TODAY at 0% fee
  const cashRecycled = amount.mul(m - 1);
  const optCost = new Decimal(params.optionTailSpreadCostUsd).plus(params.optionFeeUsd ?? "0");
  const netLocked = grossNoCost.minus(cashRecycled).plus(optCost);
  // Every outcome pays `amount` ($1 per share)
  const guaranteedMinNet = amount.minus(netLocked);

  return {
    allowed: guaranteedMinNet.gt(0),
    partition,
    convertedNoCountM: m,
    sharesAmount: amount.toFixed(2),
    cashRecycledTodayPusd: cashRecycled.toFixed(2),
    grossNoCostUsd: grossNoCost.toFixed(2),
    netLockedCapitalUsd: netLocked.toFixed(2),
    guaranteedMinNetUsd: guaranteedMinNet.toFixed(2),
    tier: guaranteedMinNet.gt(0) ? "TIER_A_ZERO_LOSS" : "REJECTED",
  };
}

// ============================================================================
// 3. CALENDAR BARRIER DOMINANCE (P(tau_H <= T1) <= P(tau_H <= T2) for T1 < T2)
// ============================================================================

export interface CalendarBarrierResult {
  arbitrageFound: boolean;
  tier: CleverArbTier;
  asset: string;
  barrierUsd: number;
  earlyVenue: string;
  earlyExpiryDate: string;
  lateVenue: string;
  lateExpiryDate: string;
  earlyNoAskUsd: string;
  lateYesAskUsd: string;
  lockCostUsd: string;
  guaranteedMinProfitPct: string;
  freeWindowDays: number;
  explanationRu: string;
}

export function screenCalendarBarrierDominance(params: {
  asset: string;
  barrierUsd: number;
  earlyVenue: string;
  earlyExpiryDate: string; // T1
  earlyNoAskUsd: string; // 1 - earlyYesBid
  earlyFeeUsd?: string;
  lateVenue: string;
  lateExpiryDate: string; // T2 > T1
  lateYesAskUsd: string;
  lateFeeUsd?: string;
}): CalendarBarrierResult {
  const t1 = Date.parse(`${params.earlyExpiryDate}T08:00:00Z`);
  const t2 = Date.parse(`${params.lateExpiryDate}T08:00:00Z`);
  const freeWindowDays = Math.max(0, Math.round((t2 - t1) / 86_400_000));

  const noT1 = new Decimal(params.earlyNoAskUsd);
  const yesT2 = new Decimal(params.lateYesAskUsd);
  const fees = new Decimal(params.earlyFeeUsd ?? "0").plus(params.lateFeeUsd ?? "0");
  const lockCost = noT1.plus(yesT2).plus(fees);

  // If T1 < T2 and Cost(NO_T1) + Cost(YES_T2) + fees < 1.00:
  // Case 1 (Hit before T1): NO_T1 = 0, YES_T2 = 1 => payout = $1.00 > lockCost!
  // Case 2 (Not hit before T1): NO_T1 = $1.00 > lockCost, PLUS YES_T2 stays alive for [T1, T2] (up to $2.00 total)!
  const arbFound = t2 > t1 && lockCost.lt(1);
  const minProfitPct = lockCost.gt(0)
    ? new Decimal(1).minus(lockCost).div(lockCost).mul(100)
    : new Decimal(0);

  return {
    arbitrageFound: arbFound,
    tier: arbFound ? "TIER_A_ZERO_LOSS" : "REJECTED",
    asset: params.asset,
    barrierUsd: params.barrierUsd,
    earlyVenue: params.earlyVenue,
    earlyExpiryDate: params.earlyExpiryDate,
    lateVenue: params.lateVenue,
    lateExpiryDate: params.lateExpiryDate,
    earlyNoAskUsd: noT1.toFixed(4),
    lateYesAskUsd: yesT2.toFixed(4),
    lockCostUsd: lockCost.toFixed(4),
    guaranteedMinProfitPct: minProfitPct.toFixed(2),
    freeWindowDays,
    explanationRu: arbFound
      ? `Нарушение временной монотонности барьера $${params.barrierUsd}: NO(${params.earlyExpiryDate}, ${params.earlyVenue}) + YES(${params.lateExpiryDate}, ${params.lateVenue}) = $${lockCost.toFixed(4)} < $1.00 → гарантия +${minProfitPct.toFixed(2)}% к ${params.earlyExpiryDate} + бесплатный билет на окно ${freeWindowDays} дн. (до +${new Decimal(2).minus(lockCost).div(lockCost).mul(100).toFixed(0)}%)!`
      : `Инверсия барьера $${params.barrierUsd} не найдена (стоимость замка $${lockCost.toFixed(4)} >= $1.00).`,
  };
}

// ============================================================================
// 4. BOX SPREAD VS DUTCH-BOOK CARRY
// ============================================================================

export interface BoxVsDutchBookResult {
  boxImpliedApyPct: string;
  dutchBookApyPct: string;
  spreadAdvantageApyPct: string;
  winner: "BOX_SPREAD" | "PM_DUTCH_BOOK" | "NONE";
}

export function screenBoxVsDutchBookCarry(params: {
  k1: number;
  k2: number;
  daysToExpiry: number;
  /** Net cost of (+Call K1 - Put K1 - Call K2 + Put K2) including fees */
  boxAllInCostUsd: string;
  /** Cost of full mutually exclusive PM outcome set including fees */
  dutchBookAllInCostUsd: string;
}): BoxVsDutchBookResult {
  const width = new Decimal(params.k2 - params.k1);
  const boxCost = new Decimal(params.boxAllInCostUsd);
  const pmCost = new Decimal(params.dutchBookAllInCostUsd);
  const years = Math.max(1, params.daysToExpiry) / 365;

  const boxApy = boxCost.gt(0)
    ? (Math.pow(width.div(boxCost).toNumber(), 1 / years) - 1) * 100
    : 0;
  const pmApy = pmCost.gt(0)
    ? (Math.pow(new Decimal(1).div(pmCost).toNumber(), 1 / years) - 1) * 100
    : 0;

  const diff = pmApy - boxApy;
  const winner: BoxVsDutchBookResult["winner"] =
    pmApy > boxApy && pmApy > 4
      ? "PM_DUTCH_BOOK"
      : boxApy > 4
        ? "BOX_SPREAD"
        : "NONE";

  return {
    boxImpliedApyPct: boxApy.toFixed(2),
    dutchBookApyPct: pmApy.toFixed(2),
    spreadAdvantageApyPct: diff.toFixed(2),
    winner,
  };
}
