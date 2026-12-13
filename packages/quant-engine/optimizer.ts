import {
  blackScholesPrice,
  defaultEarlyExitIvShift,
  estimateOptionValueAtTargetDate,
  probabilityOfProfitAtExpiry,
} from "./black-scholes";
import { calculateExitFee } from "./fees";
import { sweepOrderbookForBudget } from "./orderbook";
import { normalizeSettlement } from "./settlement";
import type {
  AntiTrapAdvisory,
  ContractValuation,
  ForecastIntent,
  NormalizedOptionContract,
  OptimizationResult,
  OptionType,
  PayoffCurvePoint,
  PayoffMatrix,
  PayoffMatrixCell,
  RecommendationCard,
} from "./types";

const MS_PER_DAY = 86_400_000;

export interface OptimizeOptions {
  nowMs?: number;
  ivShift?: number;
}

export function isStrikeTargetTrap(
  optionType: OptionType,
  strike: number,
  targetPrice: number,
  expiryTimestampMs: number,
  targetTimestampMs: number,
): boolean {
  if (expiryTimestampMs > targetTimestampMs) return false;
  if (optionType === "put") {
    return strike <= targetPrice;
  }
  return strike >= targetPrice;
}

export function evaluateContractForIntent(
  contract: NormalizedOptionContract,
  intent: ForecastIntent,
  options: OptimizeOptions = {},
): ContractValuation {
  const nowMs = options.nowMs ?? Date.now();
  const targetTimestampMs = Date.parse(`${intent.targetDate}T08:00:00Z`);
  const ivShift =
    typeof options.ivShift === "number"
      ? options.ivShift
      : defaultEarlyExitIvShift(contract.spotIndexUsd || intent.currentSpot, intent.targetPrice);

  const effectiveAsks =
    contract.asks.length > 0
      ? contract.asks
      : contract.bestAskUsd && contract.bestAskUsd > 0
        ? [{ priceUsd: contract.bestAskUsd, priceNative: contract.bestAskUsd, sizeContracts: 10 }]
        : [];

  const execution = sweepOrderbookForBudget({
    asks: effectiveAsks,
    bestBidUsd: contract.bestBidUsd,
    budgetUsd: intent.budgetUsd,
    spotIndexUsd: contract.spotIndexUsd || intent.currentSpot,
    feeSchedule: contract.feeSchedule,
    asset: contract.asset,
  });

  const daysToExpiry = Math.max(0.25, (contract.expiryTimestampMs - nowMs) / MS_PER_DAY);
  const timeYears = daysToExpiry / 365;
  const markIv = contract.markIv && contract.markIv > 0 ? contract.markIv : 0.7;

  const entryBs = blackScholesPrice({
    spot: contract.spotIndexUsd || intent.currentSpot,
    strike: contract.strike,
    timeYears,
    iv: markIv,
    optionType: contract.optionType,
  });

  const exitEst = estimateOptionValueAtTargetDate({
    strike: contract.strike,
    targetPrice: intent.targetPrice,
    optionType: contract.optionType,
    expiryTimestampMs: contract.expiryTimestampMs,
    targetTimestampMs,
    markIv,
    ivShift,
  });

  const grossPayoutUsd = execution.filledContracts * exitEst.valueUsd;
  const isExpiry = exitEst.valuationMode === "expiry_intrinsic";
  const exitFeeUsd =
    exitEst.valueUsd > 0
      ? calculateExitFee(
          intent.targetPrice,
          exitEst.valueUsd,
          execution.filledContracts,
          isExpiry,
          contract.feeSchedule,
          contract.asset,
          daysToExpiry <= 1.5,
        )
      : 0;

  const settlement = normalizeSettlement({
    settlementType: contract.settlementType,
    settlementCurrency: contract.settlementCurrency,
    spotEntryUsd: contract.spotIndexUsd || intent.currentSpot,
    spotExitUsd: intent.targetPrice,
    usdCost: execution.totalSpentUsd,
    usdGrossPayout: grossPayoutUsd,
    usdExitFee: exitFeeUsd,
  });

  const allInUnit = execution.allInPricePerContractUsd || contract.bestAskUsd || entryBs.price;
  const breakevenUsd =
    contract.optionType === "put"
      ? Math.max(0, contract.strike - allInUnit)
      : contract.strike + allInUnit;

  const probProfit = probabilityOfProfitAtExpiry({
    spot: contract.spotIndexUsd || intent.currentSpot,
    breakevenUsd,
    timeYears,
    iv: markIv,
    optionType: contract.optionType,
  });

  const trap = isStrikeTargetTrap(
    contract.optionType,
    contract.strike,
    intent.targetPrice,
    contract.expiryTimestampMs,
    targetTimestampMs,
  );

  const warnings: string[] = [];
  if (trap) {
    warnings.push(
      `Ловушка страйка: при цене $${intent.targetPrice.toLocaleString("en-US")} к экспирации ${contract.expiryDate} опцион сгорит в $0 (−100%).`,
    );
  }
  if (execution.lowLiquidity) {
    warnings.push("Низкая ликвидность (тонкий стакан под бюджет или спред > 5%).");
  }
  if (contract.executionMode === "rfq") {
    warnings.push("RFQ (котировка по запросу) — не классический стакан CLOB.");
  }
  if (contract.marginStyle === "futures_margin") {
    warnings.push("Маржинальный (без предоплаты премии).");
  }
  if (settlement.inverseWarning) {
    warnings.push(settlement.inverseWarning);
  }

  return {
    contract,
    execution,
    valuationMode: exitEst.valuationMode,
    daysToExpiry,
    remainingDaysAfterTarget: exitEst.remainingDays,
    exitOptionPriceUsd: exitEst.valueUsd,
    settlement,
    breakevenUsd,
    marketProbProfitPct: probProfit * 100,
    marketProbItmPct: entryBs.probItm * 100,
    greeks: {
      delta: contract.greeks?.delta ?? entryBs.delta,
      gamma: contract.greeks?.gamma ?? entryBs.gamma,
      thetaPerDay: contract.greeks?.theta ?? entryBs.thetaPerDay,
      vegaPer1Pct: contract.greeks?.vega ?? entryBs.vegaPer1Pct,
    },
    isStrikeTargetTrap: trap,
    warnings,
  };
}

function selectExpiryCorridor(
  contracts: NormalizedOptionContract[],
  targetTimestampMs: number,
): string[] {
  const expiryMap = new Map<string, number>();
  for (const c of contracts) {
    if (!expiryMap.has(c.expiryDate)) {
      expiryMap.set(c.expiryDate, c.expiryTimestampMs);
    }
  }
  const sorted = [...expiryMap.entries()].sort((a, b) => a[1] - b[1]);
  const before = sorted.filter(([, ts]) => ts <= targetTimestampMs);
  const after = sorted.filter(([, ts]) => ts > targetTimestampMs);

  const picked: string[] = [];
  if (before.length > 0) {
    picked.push(before[before.length - 1][0]); // Nearest expiry BEFORE targetDate
  }
  for (const entry of after.slice(0, 2)) {
    picked.push(entry[0]); // Nearest 2 expiries AFTER targetDate
  }

  if (picked.length === 0) {
    return sorted.slice(0, 3).map(([date]) => date);
  }
  return picked;
}

function buildTrapAdvisory(
  evaluated: ContractValuation[],
  intent: ForecastIntent,
  optionType: OptionType,
  scannedExpiries: string[],
): AntiTrapAdvisory {
  const targetTs = Date.parse(`${intent.targetDate}T08:00:00Z`);
  const preTargetContracts = evaluated.filter(
    (v) => v.contract.expiryTimestampMs <= targetTs,
  );
  const postTargetContracts = evaluated.filter(
    (v) => v.contract.expiryTimestampMs > targetTs,
  );

  // Find contract closest to Strike == Target on nearest pre-target expiry
  const naiveCandidate = [...preTargetContracts].sort(
    (a, b) =>
      Math.abs(a.contract.strike - intent.targetPrice) -
      Math.abs(b.contract.strike - intent.targetPrice),
  )[0];

  const hasTrap =
    Boolean(naiveCandidate && naiveCandidate.isStrikeTargetTrap) ||
    preTargetContracts.some((v) => v.isStrikeTargetTrap);

  const preExpiry = preTargetContracts[0]?.contract.expiryDate ?? null;
  const preDays = preTargetContracts[0]
    ? Math.round(preTargetContracts[0].daysToExpiry)
    : null;
  const postExpiry = postTargetContracts[0]?.contract.expiryDate ?? null;
  const postDays = postTargetContracts[0]
    ? Math.round(postTargetContracts[0].daysToExpiry)
    : null;

  const betterDirectionWord = optionType === "put" ? "выше" : "ниже";
  const optionLabel = optionType === "put" ? "Put" : "Call";
  const targetStr = `$${intent.targetPrice.toLocaleString("en-US")}`;
  const suggestedExample =
    optionType === "put"
      ? `$${Math.round((intent.targetPrice + intent.currentSpot) / 2 / 50) * 50}`
      : `$${Math.round((intent.currentSpot + intent.targetPrice) / 2 / 50) * 50}`;

  const expiryComparison =
    preExpiry && postExpiry && preDays !== null && postDays !== null
      ? `Экспирация ${preExpiry} (${preDays} дн.) дает пиковый ROI при раннем движении, но сгорает до ${intent.horizonDays}-го дня; ${postExpiry} (${postDays} дн.) оставляет +${postDays - intent.horizonDays} дн. запаса и продается досрочно по Black-Scholes.`
      : scannedExpiries.length > 0
        ? `Сканируемый коридор экспираций: ${scannedExpiries.join(", ")}.`
        : null;

  return {
    triggered: true,
    naiveStrike: naiveCandidate?.contract.strike ?? intent.targetPrice,
    naiveExpiryDate: naiveCandidate?.contract.expiryDate ?? preExpiry,
    naiveDaysToExpiry: naiveCandidate ? Math.round(naiveCandidate.daysToExpiry) : preDays,
    naiveRoiPct: hasTrap ? -100 : naiveCandidate?.settlement.usdRoiPct ?? -100,
    headline: `Анти-ловушка новичка: не берите ${optionLabel} ${targetStr} под цель ${targetStr}`,
    explanation: `Если ${intent.asset} дойдет ровно до ${targetStr} к экспирации, ${optionLabel} со страйком ${targetStr} сгорит в $0 (−100% бюджета). Чтобы заработать на движении к ${targetStr}, берите страйк ${betterDirectionWord} цели (например, около ${suggestedExample}).`,
    expiryComparison,
  };
}

export function optimizeContractsForIntent(
  contracts: NormalizedOptionContract[],
  intent: ForecastIntent,
  options: OptimizeOptions = {},
): OptimizationResult {
  const nowMs = options.nowMs ?? Date.now();
  const targetTimestampMs = Date.parse(`${intent.targetDate}T08:00:00Z`);
  const optionType: OptionType = intent.direction === "bullish" ? "call" : "put";

  const filtered = contracts.filter((c) => {
    if (c.asset !== intent.asset) return false;
    if (c.optionType !== optionType) return false;
    if (c.dataStatus === "offline") return false;
    if (intent.settlementPreference === "stablecoin" && c.settlementType !== "linear") {
      return false;
    }
    if (intent.settlementPreference === "coin" && c.settlementType !== "inverse") {
      return false;
    }
    return true;
  });

  const scannedExpiries = selectExpiryCorridor(filtered, targetTimestampMs);
  const corridorSet = new Set(scannedExpiries);
  const corridorContracts = filtered.filter((c) => corridorSet.has(c.expiryDate));

  const allEvaluated = corridorContracts
    .map((c) => evaluateContractForIntent(c, intent, { ...options, nowMs }))
    .filter((v) => v.execution.filledContracts > 0);

  // Deduplicate by (strike, expiryDate) keeping the venue with lowest All-In price per contract
  const byInstrumentKey = new Map<string, ContractValuation[]>();
  for (const val of allEvaluated) {
    if (val.contract.executionMode === "rfq") continue;
    const key = `${val.contract.strike}:${val.contract.expiryDate}`;
    const list = byInstrumentKey.get(key) ?? [];
    list.push(val);
    byInstrumentKey.set(key, list);
  }

  const bestPerStrikeExpiry: Array<{
    best: ContractValuation;
    savingsUsd: number;
    savingsPct: number;
  }> = [];

  for (const group of byInstrumentKey.values()) {
    const sorted = [...group].sort(
      (a, b) => a.execution.allInPricePerContractUsd - b.execution.allInPricePerContractUsd,
    );
    const best = sorted[0];
    const avgAllIn =
      sorted.reduce((sum, item) => sum + item.execution.allInPricePerContractUsd, 0) /
      sorted.length;
    const savingsPerUnit = Math.max(0, avgAllIn - best.execution.allInPricePerContractUsd);
    const savingsUsd = savingsPerUnit * best.execution.filledContracts;
    const savingsPct = avgAllIn > 0 ? (savingsPerUnit / avgAllIn) * 100 : 0;
    bestPerStrikeExpiry.push({ best, savingsUsd, savingsPct });
  }

  const nonTraps = bestPerStrikeExpiry.filter(
    (entry) => !entry.best.isStrikeTargetTrap && entry.best.settlement.usdRoiPct > 0,
  );
  const pool = nonTraps.length > 0 ? nonTraps : bestPerStrikeExpiry;

  const usedKeys = new Set<string>();
  const keyOf = (v: ContractValuation) => `${v.contract.strike}:${v.contract.expiryDate}`;

  // 1. Max ROI
  const maxRoiPick = [...pool].sort((a, b) => {
    const liqDiff = Number(a.best.execution.lowLiquidity) - Number(b.best.execution.lowLiquidity);
    if (liqDiff !== 0) return liqDiff;
    return b.best.settlement.usdRoiPct - a.best.settlement.usdRoiPct;
  })[0];
  if (maxRoiPick) usedKeys.add(keyOf(maxRoiPick.best));

  // 2. Balanced (prefers post-target time buffer + strong ROI + good depth)
  const balancedPool = pool.filter((e) => !usedKeys.has(keyOf(e.best)));
  const balancedPick = [...(balancedPool.length > 0 ? balancedPool : pool)].sort((a, b) => {
    const score = (e: ContractValuation) => {
      const hasBuffer = e.remainingDaysAfterTarget > 0 ? 1.35 : 0.75;
      const liqFactor = e.execution.lowLiquidity ? 0.5 : 1.0;
      const probBonus = Math.sqrt(Math.max(e.marketProbProfitPct, 1));
      const roiBase = Math.max(e.settlement.usdRoiPct, 1);
      return roiBase * hasBuffer * liqFactor * (0.65 + probBonus / 20);
    };
    return score(b.best) - score(a.best);
  })[0];
  if (balancedPick) usedKeys.add(keyOf(balancedPick.best));

  // 3. Higher Probability of Success (realistic near-market strike, excluding deep-ITM distortions)
  const nearMarketPool = pool.filter((e) => {
    if (usedKeys.has(keyOf(e.best))) return false;
    const spot = e.best.contract.spotIndexUsd || intent.currentSpot;
    if (optionType === "put") {
      return e.best.contract.strike <= spot * 1.15 && e.best.settlement.usdRoiPct >= 15;
    }
    return e.best.contract.strike >= spot * 0.85 && e.best.settlement.usdRoiPct >= 15;
  });
  const probPool =
    nearMarketPool.length > 0
      ? nearMarketPool
      : pool.filter((e) => !usedKeys.has(keyOf(e.best)));
  const highProbPick = [...(probPool.length > 0 ? probPool : pool)].sort((a, b) => {
    const probDiff = b.best.marketProbProfitPct - a.best.marketProbProfitPct;
    if (Math.abs(probDiff) > 0.5) return probDiff;
    return b.best.settlement.usdRoiPct - a.best.settlement.usdRoiPct;
  })[0];

  const cards: RecommendationCard[] = [];
  if (maxRoiPick) {
    cards.push({
      tier: "max_roi",
      tierLabel: "Макс. доходность",
      tierSubtitle: "Пиковый Net ROI при достижении целевой цены",
      valuation: maxRoiPick.best,
      bestAllInSavingsUsd: maxRoiPick.savingsUsd,
      bestAllInSavingsPct: maxRoiPick.savingsPct,
    });
  }
  if (balancedPick && (!maxRoiPick || keyOf(balancedPick.best) !== keyOf(maxRoiPick.best))) {
    cards.push({
      tier: "balanced",
      tierLabel: "Золотая середина",
      tierSubtitle:
        balancedPick.best.remainingDaysAfterTarget > 0
          ? `Запас +${Math.round(balancedPick.best.remainingDaysAfterTarget)} дн. после цели · досрочная продажа`
          : "Оптимальный баланс ROI, ликвидности и безубытка",
      valuation: balancedPick.best,
      bestAllInSavingsUsd: balancedPick.savingsUsd,
      bestAllInSavingsPct: balancedPick.savingsPct,
    });
  }
  if (
    highProbPick &&
    cards.every((c) => keyOf(c.valuation) !== keyOf(highProbPick.best))
  ) {
    cards.push({
      tier: "high_prob",
      tierLabel: "Выше шанс успеха",
      tierSubtitle: "Ближний страйк · комфортная точка безубытка",
      valuation: highProbPick.best,
      bestAllInSavingsUsd: highProbPick.savingsUsd,
      bestAllInSavingsPct: highProbPick.savingsPct,
    });
  }

  const trapAdvisory = buildTrapAdvisory(allEvaluated, intent, optionType, scannedExpiries);

  return {
    intent,
    optionType,
    cards,
    allEvaluated,
    trapAdvisory,
    scannedExpiries,
  };
}

export function buildPayoffCurve(
  valuation: ContractValuation,
  intent: ForecastIntent,
  dayOffset: number,
  options: OptimizeOptions = {},
): PayoffCurvePoint[] {
  const nowMs = options.nowMs ?? Date.now();
  const evalTs = nowMs + Math.max(0, dayOffset) * MS_PER_DAY;
  const spot = valuation.contract.spotIndexUsd || intent.currentSpot;
  const ivShift =
    typeof options.ivShift === "number"
      ? options.ivShift
      : defaultEarlyExitIvShift(spot, intent.targetPrice);
  const markIv = valuation.contract.markIv ?? 0.7;

  const minPrice = Math.max(spot * 0.05, Math.min(spot * 0.45, intent.targetPrice * 0.72));
  const maxPrice = Math.max(spot * 1.45, intent.targetPrice * 1.25);
  const steps = 40;

  const priceSet = new Set<number>();
  for (let i = 0; i <= steps; i++) {
    const p = minPrice + ((maxPrice - minPrice) * i) / steps;
    priceSet.add(Number(p.toFixed(2)));
  }
  priceSet.add(Number(spot.toFixed(2)));
  priceSet.add(Number(intent.targetPrice.toFixed(2)));
  priceSet.add(Number(valuation.contract.strike.toFixed(2)));
  if (valuation.breakevenUsd > minPrice && valuation.breakevenUsd < maxPrice) {
    priceSet.add(Number(valuation.breakevenUsd.toFixed(2)));
  }

  const prices = [...priceSet].sort((a, b) => a - b);
  const cost = valuation.execution.totalSpentUsd;
  const contracts = valuation.execution.filledContracts;

  return prices.map((priceUsd) => {
    const est = estimateOptionValueAtTargetDate({
      strike: valuation.contract.strike,
      targetPrice: priceUsd,
      optionType: valuation.contract.optionType,
      expiryTimestampMs: valuation.contract.expiryTimestampMs,
      targetTimestampMs: evalTs,
      markIv,
      ivShift,
    });
    const gross = est.valueUsd * contracts;
    const exitFee =
      est.valueUsd > 0
        ? calculateExitFee(
            priceUsd,
            est.valueUsd,
            contracts,
            est.valuationMode === "expiry_intrinsic",
            valuation.contract.feeSchedule,
            valuation.contract.asset,
          )
        : 0;
    const netPayout = Math.max(0, gross - exitFee);
    const netProfitUsd = netPayout - cost;
    const roiPct = cost > 0 ? (netProfitUsd / cost) * 100 : 0;

    return {
      priceUsd,
      optionValueUsd: est.valueUsd,
      grossPayoutUsd: gross,
      netProfitUsd,
      roiPct,
    };
  });
}

export function buildPayoffMatrix(
  valuation: ContractValuation,
  intent: ForecastIntent,
  options: OptimizeOptions = {},
): PayoffMatrix {
  const nowMs = options.nowMs ?? Date.now();
  const spot = valuation.contract.spotIndexUsd || intent.currentSpot;
  const ivShift =
    typeof options.ivShift === "number"
      ? options.ivShift
      : defaultEarlyExitIvShift(spot, intent.targetPrice);
  const markIv = valuation.contract.markIv ?? 0.7;
  const totalDays = Math.max(1, Math.round(valuation.daysToExpiry));

  const rawDayOffsets = [
    0,
    Math.round(totalDays * 0.25),
    Math.round(totalDays * 0.5),
    Math.min(totalDays, Math.max(1, Math.round(intent.horizonDays))),
    Math.round(totalDays * 0.85),
    totalDays,
  ];
  const uniqueDays = [...new Set(rawDayOffsets)].sort((a, b) => a - b);
  const dates = uniqueDays.map((dayOffset) => {
    const ts = nowMs + dayOffset * MS_PER_DAY;
    const dateIso = new Date(ts).toISOString().slice(0, 10);
    const label =
      dayOffset === 0
        ? "Сегодня"
        : dayOffset === totalDays
          ? `Эксп. (${dayOffset}д)`
          : `${dayOffset}д`;
    return { dayOffset, dateIso, label };
  });

  const low = Math.max(spot * 0.25, Math.min(spot * 0.55, intent.targetPrice * 0.82));
  const high = Math.max(spot * 1.25, intent.targetPrice * 1.15);
  const priceCandidates = new Set<number>([
    Number(high.toFixed(0)),
    Number(spot.toFixed(0)),
    Number(valuation.contract.strike.toFixed(0)),
    Number(intent.targetPrice.toFixed(0)),
    Number(low.toFixed(0)),
  ]);
  for (let i = 1; i <= 4; i++) {
    const p = low + ((high - low) * i) / 5;
    priceCandidates.add(Number(p.toFixed(0)));
  }
  const prices = [...priceCandidates].sort((a, b) => b - a).slice(0, 8);

  const cost = valuation.execution.totalSpentUsd;
  const contracts = valuation.execution.filledContracts;

  const cells: PayoffMatrixCell[][] = prices.map((priceUsd) =>
    dates.map((d) => {
      const evalTs = nowMs + d.dayOffset * MS_PER_DAY;
      const est = estimateOptionValueAtTargetDate({
        strike: valuation.contract.strike,
        targetPrice: priceUsd,
        optionType: valuation.contract.optionType,
        expiryTimestampMs: valuation.contract.expiryTimestampMs,
        targetTimestampMs: evalTs,
        markIv,
        ivShift,
      });
      const gross = est.valueUsd * contracts;
      const exitFee =
        est.valueUsd > 0
          ? calculateExitFee(
              priceUsd,
              est.valueUsd,
              contracts,
              est.valuationMode === "expiry_intrinsic",
              valuation.contract.feeSchedule,
              valuation.contract.asset,
            )
          : 0;
      const netProfitUsd = Math.max(0, gross - exitFee) - cost;
      const roiPct = cost > 0 ? (netProfitUsd / cost) * 100 : 0;
      return {
        priceUsd,
        dayOffset: d.dayOffset,
        dateIso: d.dateIso,
        netProfitUsd,
        roiPct,
      };
    }),
  );

  return { prices, dates, cells };
}
