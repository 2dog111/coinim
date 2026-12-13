import Decimal from "decimal.js";
import { intrinsicValue } from "../black-scholes";
import { calculatePerContractTakerFee } from "../fees";
import { evaluateContractForIntent } from "../optimizer";
import type { ForecastIntent, NormalizedOptionContract, SupportedAsset } from "../types";
import {
  calibrateSsviSurface,
  ssviBreedenLitzenbergerProbability,
} from "../advanced/ssvi";
import { assessResolutionCompatibility } from "./compatibility";
import { calculatePmFee, sweepPmOrderbook } from "./pm-fees";
import {
  breedenLitzenbergerProbability,
  calculateKellySizing,
  extractProbabilityBenchmark,
} from "./probabilities";
import type {
  DualModeEconomics,
  DutchBookOpportunity,
  MonotonicityViolation,
  MultiCurvePoint,
  NormalizedPredictionContract,
  ScenarioRow,
  SuperReplicationLock,
  TailReversionSignal,
  UnifiedInstrumentComparison,
  VolatilityShieldCombo,
} from "./types";

const MS_PER_DAY = 86_400_000;
const DEFAULT_RISK_FREE_APY_PCT = 4.0;

/**
 * Pure helper for computing Super-Replication lock economics (both Taker & Maker)
 * from explicit spread cost per $1 payout + PM NO cost per $1 payout.
 */
export function computeSuperReplicationEconomics(input: {
  spreadPerDollarTaker: number;
  spreadPerDollarMaker: number;
  pmNoAsk: number;
  pmNoMakerPrice: number;
  pmTakerFeePerDollar: number;
  pmMakerFeePerDollar: number;
  daysToExpiry: number;
  spreadWidthUsd: number;
  riskFreeApyPct?: number;
}): DualModeEconomics {
  const days = Math.max(1, input.daysToExpiry);
  const rf = input.riskFreeApyPct ?? DEFAULT_RISK_FREE_APY_PCT;
  const width = Math.max(1, input.spreadWidthUsd);
  // Best golden-middle finish: $0.01 inside the corridor -> both legs pay
  const maxMiddlePayout = 1 + (width - 0.01) / width;

  const calcSide = (spreadCost: number, pmPrice: number, pmFee: number) => {
    const lockCost = new Decimal(spreadCost).plus(pmPrice).plus(pmFee).toNumber();
    const netProfitPerDollar = 1 - lockCost;
    const guaranteedMinProfitPct = lockCost > 0 ? (netProfitPerDollar / lockCost) * 100 : -100;
    const grossApyPct =
      lockCost > 0 && lockCost < 1
        ? (Math.pow(1 / lockCost, 365 / days) - 1) * 100
        : guaranteedMinProfitPct * (365 / days);
    const excessApyPct = grossApyPct - rf;
    const goldenMiddleJackpotRoiPct =
      lockCost > 0 ? ((maxMiddlePayout - lockCost) / lockCost) * 100 : 0;

    return {
      lockCost,
      feeTotalUsd: pmFee,
      netProfitPerDollar,
      guaranteedMinProfitPct,
      grossApyPct,
      excessApyPct,
      goldenMiddleJackpotRoiPct,
      isProfitable: lockCost > 0 && lockCost < 1,
    };
  };

  return {
    taker: calcSide(
      input.spreadPerDollarTaker,
      input.pmNoAsk,
      input.pmTakerFeePerDollar,
    ),
    maker: calcSide(
      input.spreadPerDollarMaker,
      input.pmNoMakerPrice,
      input.pmMakerFeePerDollar,
    ),
  };
}

/**
 * Engine C: Scans matching pairs of (Option Vertical Spread + Prediction Market NO)
 * for Golden Middle Jackpot Super-Replication locks.
 * Hard-blocks incompatible One-Touch vs European pairs via ResolutionCompatibilityGuard.
 */
export function scanSuperReplicationLocks(input: {
  options: NormalizedOptionContract[];
  pmContracts: NormalizedPredictionContract[];
  spotUsd: number;
  budgetUsd: number;
  nowMs?: number;
}): SuperReplicationLock[] {
  const nowMs = input.nowMs ?? Date.now();
  const locks: SuperReplicationLock[] = [];
  const ssviSurface =
    input.options.length > 0
      ? calibrateSsviSurface(input.options, input.spotUsd, nowMs)
      : null;

  for (const pm of input.pmContracts) {
    if (pm.direction === "range") continue;
    const pmNoAsk = pm.noAsks[0]?.price;
    const pmYesAsk = pm.yesAsks[0]?.price;
    if (!pmNoAsk || pmNoAsk <= 0 || pmNoAsk >= 0.995) continue;

    const pmExpiryMs = Date.parse(pm.expiryUtc);
    if (!Number.isFinite(pmExpiryMs) || pmExpiryMs <= nowMs) continue;

    // Group matching option contracts by venue + expiry within 36 hours
    const matchingType = pm.direction === "below" ? "put" : "call";
    const candidates = input.options.filter(
      (o) =>
        o.asset === pm.asset &&
        o.optionType === matchingType &&
        o.executionMode === "clob" &&
        o.dataStatus !== "offline" &&
        Math.abs(o.expiryTimestampMs - pmExpiryMs) <= 36 * 3_600_000,
    );

    const byVenueExpiry = new Map<string, NormalizedOptionContract[]>();
    for (const c of candidates) {
      const k = `${c.venueId}:${c.expiryDate}`;
      const arr = byVenueExpiry.get(k) ?? [];
      arr.push(c);
      byVenueExpiry.set(k, arr);
    }

    for (const group of byVenueExpiry.values()) {
      const exactLeg = group.find(
        (c) => Math.abs(c.strike - pm.strikePrice) / Math.max(1, pm.strikePrice) < 0.015,
      );
      if (!exactLeg) continue;

      // Compatibility Guard MUST run before admitting any arbitrage lock
      const compatibility = assessResolutionCompatibility({
        legAPayoffType: "european_close",
        legBPayoffType: pm.payoffType,
        legAExpiryMs: exactLeg.expiryTimestampMs,
        legBExpiryMs: pmExpiryMs,
        legAOracle: `${exactLeg.venueName} 08:00 UTC TWAP`,
        legBOracle: pm.oracleSource,
      });

      if (!compatibility.isArbitrageAllowed) {
        continue; // Strictly forbid One-Touch vs European in risk-free arbitrage list
      }

      // Find adjacent strike for tight vertical spread
      const sortedStrikes = [...group].sort((a, b) => a.strike - b.strike);
      const exactIdx = sortedStrikes.findIndex((c) => c.id === exactLeg.id);

      const longLeg =
        pm.direction === "below"
          ? sortedStrikes[exactIdx + 1] // Bear Put Spread: Long K_hi, Short K_lo
          : sortedStrikes[exactIdx - 1]; // Bull Call Spread: Long K_lo, Short K_hi
      const shortLeg = exactLeg;

      if (!longLeg || !shortLeg) continue;
      const lowerStrike = Math.min(longLeg.strike, shortLeg.strike);
      const upperStrike = Math.max(longLeg.strike, shortLeg.strike);
      const width = upperStrike - lowerStrike;
      if (width <= 0) continue;

      const longAsk = longLeg.bestAskUsd ?? longLeg.markPriceUsd ?? 0;
      const shortBid = shortLeg.bestBidUsd ?? (shortLeg.markPriceUsd ? shortLeg.markPriceUsd * 0.96 : 0);
      const longMid =
        longLeg.bestBidUsd && longLeg.bestAskUsd
          ? (longLeg.bestBidUsd + longLeg.bestAskUsd) / 2
          : longAsk * 0.985;
      const shortMid =
        shortLeg.bestBidUsd && shortLeg.bestAskUsd
          ? (shortLeg.bestBidUsd + shortLeg.bestAskUsd) / 2
          : shortBid * 1.015;

      if (longAsk <= shortBid || longAsk <= 0) continue;

      const feeLong = calculatePerContractTakerFee(
        input.spotUsd,
        longAsk,
        longLeg.feeSchedule,
        pm.asset,
      ).feePerContractUsd;
      const feeShort = calculatePerContractTakerFee(
        input.spotUsd,
        shortBid,
        shortLeg.feeSchedule,
        pm.asset,
      ).feePerContractUsd;

      const spreadAllInTaker = (longAsk - shortBid + feeLong + feeShort) / width;
      const spreadAllInMaker = Math.max(0.005, (longMid - shortMid) / width);

      const pmNoMaker = pm.noBids[0]?.price
        ? Math.min(pmNoAsk, (pm.noBids[0].price + pmNoAsk) / 2)
        : Math.max(0.01, pmNoAsk - 0.01);

      const pmTakerFeePerDollar = calculatePmFee({
        takerFeeModel: pm.takerFeeModel,
        mode: "taker",
        price: pmNoAsk,
        shares: Math.max(100, input.budgetUsd),
        takerCategoryRate: pm.takerCategoryRate,
        minFeeUsd: pm.minFeeUsd,
      }).feePerShareUsd;

      const pmMakerFeePerDollar = calculatePmFee({
        takerFeeModel: pm.takerFeeModel,
        mode: "maker",
        price: pmNoMaker,
        shares: Math.max(100, input.budgetUsd),
        takerCategoryRate: pm.takerCategoryRate,
        minFeeUsd: 0,
      }).feePerShareUsd;

      const daysToExpiry = Math.max(1, (exactLeg.expiryTimestampMs - nowMs) / MS_PER_DAY);
      const economics = computeSuperReplicationEconomics({
        spreadPerDollarTaker: spreadAllInTaker,
        spreadPerDollarMaker: spreadAllInMaker,
        pmNoAsk,
        pmNoMakerPrice: pmNoMaker,
        pmTakerFeePerDollar,
        pmMakerFeePerDollar,
        daysToExpiry,
        spreadWidthUsd: width,
      });

      // Only include meaningful locks (either taker or maker is profitable, or within 1.5c of parity)
      if (!economics.taker.isProfitable && !economics.maker.isProfitable) continue;

      const fairEuropeanProb =
        ssviSurface && ssviSurface.slices.length > 0
          ? ssviBreedenLitzenbergerProbability(
              ssviSurface,
              pm.strikePrice,
              daysToExpiry / 365,
              pm.direction,
            )
          : breedenLitzenbergerProbability({
              spot: input.spotUsd,
              strike: pm.strikePrice,
              timeYears: daysToExpiry / 365,
              iv: exactLeg.markIv ?? 0.7,
              direction: pm.direction,
            });

      const yesDisplayed = pmYesAsk ?? 1 - pmNoAsk;
      const bufferToBreakevenCents = (1 - economics.taker.lockCost) * 100;
      const isTailReversionWindow =
        fairEuropeanProb < 0.2 && yesDisplayed - fairEuropeanProb > 0.04;

      locks.push({
        id: `lock:${exactLeg.venueId}:${pm.venueId}:${pm.asset}:${lowerStrike}-${upperStrike}:${pm.expiryDate}`,
        kind:
          pm.direction === "below"
            ? "bearish_put_spread_pm_no"
            : "bullish_call_spread_pm_no",
        title:
          pm.direction === "below"
            ? `Вилка + Джекпот: Put Spread $${upperStrike}/$${lowerStrike} + ${pm.venueName} NO`
            : `Вилка + Джекпот: Call Spread $${lowerStrike}/$${upperStrike} + ${pm.venueName} NO`,
        asset: pm.asset,
        expiryDate: pm.expiryDate,
        daysToExpiry: Math.round(daysToExpiry),
        lowerStrike,
        upperStrike,
        optionVenueId: exactLeg.venueId,
        optionVenueName: exactLeg.venueName,
        optionDataStatus: exactLeg.dataStatus,
        pmVenueId: pm.venueId,
        pmVenueName: pm.venueName,
        pmDataStatus: pm.dataStatus,
        pmQuestion: pm.question,
        pmYesPrice: yesDisplayed,
        pmNoPrice: pmNoAsk,
        fairEuropeanProb,
        spreadAllInPerDollarTaker: spreadAllInTaker,
        spreadAllInPerDollarMaker: spreadAllInMaker,
        requiredCapitalUsd: input.budgetUsd,
        economics,
        compatibility,
        leggingOrder: `Шаг 1: сначала купить тонкую ногу NO на ${pm.venueName} (лимит ≤${(pmNoAsk * 100).toFixed(1)}¢). Шаг 2: сразу закрыть спред на ${exactLeg.venueName}.`,
        bufferToBreakevenCents,
        isTailReversionWindow,
      });
    }
  }

  // Deduplicate by (pmId, lowerStrike, upperStrike) keeping highest taker Excess APY
  const bestByKey = new Map<string, SuperReplicationLock>();
  for (const lock of locks) {
    const key = `${lock.pmVenueId}:${lock.lowerStrike}:${lock.upperStrike}:${lock.expiryDate}`;
    const prev = bestByKey.get(key);
    if (!prev || lock.economics.taker.excessApyPct > prev.economics.taker.excessApyPct) {
      bestByKey.set(key, lock);
    }
  }

  return [...bestByKey.values()].sort(
    (a, b) => b.economics.taker.excessApyPct - a.economics.taker.excessApyPct,
  );
}

/**
 * Engine D: Three-Leg Volatility Shield (Long Call + Long Put + PM Range).
 * Computes exact N = strangleCost / (1 - pmRangePrice) so sideways flat P&L = $0.
 */
export function calculateVolatilityShield(input: {
  asset: SupportedAsset;
  spotUsd: number;
  expiryDate: string;
  daysToExpiry: number;
  optionVenueName: string;
  pmVenueName: string;
  putStrike: number;
  callStrike: number;
  putAllInUsd: number;
  callAllInUsd: number;
  pmRangePrice: number;
  atmIv: number;
  optionExpiryMs: number;
  pmExpiryMs: number;
  pmOracle: string;
}): VolatilityShieldCombo {
  const strangleCostUsd = new Decimal(input.putAllInUsd).plus(input.callAllInUsd).toNumber();
  const safeRangePrice = Math.min(0.92, Math.max(0.05, input.pmRangePrice));
  const rangeSharesN = new Decimal(strangleCostUsd)
    .div(new Decimal(1).minus(safeRangePrice))
    .toNumber();
  const rangeCostUsd = new Decimal(rangeSharesN).mul(safeRangePrice).toNumber();
  const totalCapitalUsd = new Decimal(strangleCostUsd).plus(rangeCostUsd).toNumber();
  // In sideways flat [putStrike, callStrike]: PM pays rangeSharesN, offsetting strangle + rangeCost to $0
  const flatNetProfitUsd = new Decimal(rangeSharesN).minus(totalCapitalUsd).toNumber();

  const timeYears = Math.max(1, input.daysToExpiry) / 365;
  const qBelowCall = breedenLitzenbergerProbability({
    spot: input.spotUsd,
    strike: input.callStrike,
    timeYears,
    iv: input.atmIv,
    direction: "below",
  });
  const qBelowPut = breedenLitzenbergerProbability({
    spot: input.spotUsd,
    strike: input.putStrike,
    timeYears,
    iv: input.atmIv,
    direction: "below",
  });
  const optionsImpliedRangeProb = Math.max(0.05, Math.min(0.95, qBelowCall - qBelowPut));
  const evEdgePp = (optionsImpliedRangeProb - safeRangePrice) * 100;
  const hasPositiveEv = evEdgePp > 1.0;

  const breakoutLowerUsd = Math.max(0, input.putStrike - totalCapitalUsd);
  const breakoutUpperUsd = input.callStrike + totalCapitalUsd;

  const compatibility = assessResolutionCompatibility({
    legAPayoffType: "european_close",
    legBPayoffType: "european_close",
    legAExpiryMs: input.optionExpiryMs,
    legBExpiryMs: input.pmExpiryMs,
    legAOracle: `${input.optionVenueName} 08:00 UTC TWAP`,
    legBOracle: input.pmOracle,
  });

  const verdict = hasPositiveEv
    ? `Настоящий +EV перекос (+${evEdgePp.toFixed(1)} п.п.): коридор на ${input.pmVenueName} недооценен относительно опционов (${(optionsImpliedRangeProb * 100).toFixed(1)}% vs ${(safeRangePrice * 100).toFixed(1)}¢). Нулевой убыток во флэте + прибыль при пробое.`
    : `Трансформация профиля риска (без +EV арбитража): ставка на коридор обнуляет убыток в боковике [$${input.putStrike}–$${input.callStrike}], раздвигая безубыток пробоя до $${Math.round(breakoutLowerUsd)} / $${Math.round(breakoutUpperUsd)}.`;

  return {
    id: `shield:${input.asset}:${input.putStrike}-${input.callStrike}:${input.expiryDate}`,
    asset: input.asset,
    expiryDate: input.expiryDate,
    daysToExpiry: Math.round(input.daysToExpiry),
    optionVenueName: input.optionVenueName,
    pmVenueName: input.pmVenueName,
    putStrike: input.putStrike,
    callStrike: input.callStrike,
    strangleCostUsd,
    pmRangePrice: safeRangePrice,
    rangeSharesN,
    rangeCostUsd,
    totalCapitalUsd,
    flatNetProfitUsd: Math.abs(flatNetProfitUsd) < 1e-6 ? 0 : flatNetProfitUsd,
    breakoutLowerUsd,
    breakoutUpperUsd,
    optionsImpliedRangeProb,
    hasPositiveEv,
    evEdgePp,
    verdict,
    compatibility,
  };
}

export function scanVolatilityShields(input: {
  options: NormalizedOptionContract[];
  pmContracts: NormalizedPredictionContract[];
  spotUsd: number;
  nowMs?: number;
}): VolatilityShieldCombo[] {
  const nowMs = input.nowMs ?? Date.now();
  const shields: VolatilityShieldCombo[] = [];

  const rangeMarkets = input.pmContracts.filter(
    (pm) => pm.payoffType === "range_bucket" && pm.upperStrikePrice && pm.yesAsks[0]?.price,
  );

  for (const pm of rangeMarkets) {
    const pmExpiryMs = Date.parse(pm.expiryUtc);
    if (!Number.isFinite(pmExpiryMs) || pmExpiryMs <= nowMs) continue;
    const daysToExpiry = Math.max(1, (pmExpiryMs - nowMs) / MS_PER_DAY);

    const matchingOpts = input.options.filter(
      (o) =>
        o.asset === pm.asset &&
        o.executionMode === "clob" &&
        o.dataStatus !== "offline" &&
        Math.abs(o.expiryTimestampMs - pmExpiryMs) <= 48 * 3_600_000,
    );

    const putLeg = matchingOpts
      .filter((o) => o.optionType === "put")
      .sort((a, b) => Math.abs(a.strike - pm.strikePrice) - Math.abs(b.strike - pm.strikePrice))[0];
    const callLeg = matchingOpts
      .filter((o) => o.optionType === "call")
      .sort(
        (a, b) =>
          Math.abs(a.strike - pm.upperStrikePrice!) -
          Math.abs(b.strike - pm.upperStrikePrice!),
      )[0];

    if (!putLeg || !callLeg || !putLeg.bestAskUsd || !callLeg.bestAskUsd) continue;

    const putFee = calculatePerContractTakerFee(
      input.spotUsd,
      putLeg.bestAskUsd,
      putLeg.feeSchedule,
      pm.asset,
    ).feePerContractUsd;
    const callFee = calculatePerContractTakerFee(
      input.spotUsd,
      callLeg.bestAskUsd,
      callLeg.feeSchedule,
      pm.asset,
    ).feePerContractUsd;

    shields.push(
      calculateVolatilityShield({
        asset: pm.asset,
        spotUsd: input.spotUsd,
        expiryDate: pm.expiryDate,
        daysToExpiry,
        optionVenueName: putLeg.venueName,
        pmVenueName: pm.venueName,
        putStrike: putLeg.strike,
        callStrike: callLeg.strike,
        putAllInUsd: putLeg.bestAskUsd + putFee,
        callAllInUsd: callLeg.bestAskUsd + callFee,
        pmRangePrice: pm.yesAsks[0].price,
        atmIv: ((putLeg.markIv ?? 0.7) + (callLeg.markIv ?? 0.7)) / 2,
        optionExpiryMs: putLeg.expiryTimestampMs,
        pmExpiryMs,
        pmOracle: pm.oracleSource,
      }),
    );
  }

  return shields.sort((a, b) => b.evEdgePp - a.evEdgePp);
}

/**
 * Engine E1: Cross-Venue Dutch Book scanner inside Prediction Markets.
 */
export function scanCrossVenueDutchBooks(
  pmContracts: NormalizedPredictionContract[],
  nowMs = Date.now(),
): DutchBookOpportunity[] {
  const results: DutchBookOpportunity[] = [];
  const eligible = pmContracts.filter(
    (c) => c.yesAsks.length > 0 && c.noAsks.length > 0 && c.direction !== "range",
  );

  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const a = eligible[i];
      const b = eligible[j];
      if (a.venueId === b.venueId) continue;
      if (a.asset !== b.asset || a.direction !== b.direction) continue;
      if (Math.abs(a.strikePrice - b.strikePrice) / Math.max(1, a.strikePrice) > 0.01) continue;

      const expA = Date.parse(a.expiryUtc);
      const expB = Date.parse(b.expiryUtc);
      if (Math.abs(expA - expB) > 24 * 3_600_000) continue;

      const compatibility = assessResolutionCompatibility({
        legAPayoffType: a.payoffType,
        legBPayoffType: b.payoffType,
        legAExpiryMs: expA,
        legBExpiryMs: expB,
        legAOracle: a.oracleSource,
        legBOracle: b.oracleSource,
      });
      if (!compatibility.isArbitrageAllowed) continue;

      const pairs: Array<[NormalizedPredictionContract, NormalizedPredictionContract]> = [
        [a, b],
        [b, a],
      ];
      for (const [yesVenue, noVenue] of pairs) {
        const yesAsk = yesVenue.yesAsks[0].price;
        const noAsk = noVenue.noAsks[0].price;
        const yesMaker = yesVenue.yesBids[0]?.price
          ? (yesVenue.yesBids[0].price + yesAsk) / 2
          : Math.max(0.01, yesAsk - 0.01);
        const noMaker = noVenue.noBids[0]?.price
          ? (noVenue.noBids[0].price + noAsk) / 2
          : Math.max(0.01, noAsk - 0.01);

        const takerYesFee = calculatePmFee({
          takerFeeModel: yesVenue.takerFeeModel,
          mode: "taker",
          price: yesAsk,
          shares: 200,
          takerCategoryRate: yesVenue.takerCategoryRate,
          minFeeUsd: yesVenue.minFeeUsd,
        }).feePerShareUsd;
        const takerNoFee = calculatePmFee({
          takerFeeModel: noVenue.takerFeeModel,
          mode: "taker",
          price: noAsk,
          shares: 200,
          takerCategoryRate: noVenue.takerCategoryRate,
          minFeeUsd: noVenue.minFeeUsd,
        }).feePerShareUsd;

        const takerTotal = yesAsk + noAsk + takerYesFee + takerNoFee;
        const makerTotal = yesMaker + noMaker;

        if (takerTotal >= 1.0 && makerTotal >= 0.995) continue;

        const days = Math.max(1, (Math.max(expA, expB) - nowMs) / MS_PER_DAY);
        const takerProfitPct = ((1 - takerTotal) / takerTotal) * 100;
        const makerProfitPct = ((1 - makerTotal) / makerTotal) * 100;
        const takerApy =
          takerTotal < 1
            ? (Math.pow(1 / takerTotal, 365 / days) - 1) * 100 - DEFAULT_RISK_FREE_APY_PCT
            : takerProfitPct * (365 / days);
        const makerApy =
          makerTotal < 1
            ? (Math.pow(1 / makerTotal, 365 / days) - 1) * 100 - DEFAULT_RISK_FREE_APY_PCT
            : makerProfitPct * (365 / days);

        results.push({
          id: `dutch:${yesVenue.venueId}:${noVenue.venueId}:${yesVenue.asset}:${yesVenue.strikePrice}:${yesVenue.expiryDate}`,
          asset: yesVenue.asset,
          expiryDate: yesVenue.expiryDate,
          daysToExpiry: Math.round(days),
          question: yesVenue.question,
          yesVenueId: yesVenue.venueId,
          yesVenueName: yesVenue.venueName,
          yesAsk,
          noVenueId: noVenue.venueId,
          noVenueName: noVenue.venueName,
          noAsk,
          takerTotalCost: takerTotal,
          takerNetProfitPct: takerProfitPct,
          takerExcessApyPct: takerApy,
          makerTotalCost: makerTotal,
          makerNetProfitPct: makerProfitPct,
          makerExcessApyPct: makerApy,
          compatibility,
          leggingOrder: `Шаг 1: взять более тонкую сторону на ${yesVenue.venueName} (${(yesAsk * 100).toFixed(1)}¢). Шаг 2: закрыть NO на ${noVenue.venueName} (${(noAsk * 100).toFixed(1)}¢).`,
        });
      }
    }
  }

  return results.sort((a, b) => b.makerExcessApyPct - a.makerExcessApyPct);
}

/**
 * Engine E2: Combinatorial Monotonicity Violation Scanner (strike ladder + One-Touch time ladder).
 */
export function scanMonotonicityViolations(
  pmContracts: NormalizedPredictionContract[],
): MonotonicityViolation[] {
  const violations: MonotonicityViolation[] = [];

  // 1. Strike monotonicity for "below" on same asset, expiryDate, payoffType:
  // S <= K_low MUST be <= S <= K_high
  const byBucket = new Map<string, NormalizedPredictionContract[]>();
  for (const c of pmContracts) {
    if (c.direction === "range" || !c.yesAsks[0]?.price) continue;
    const key = `${c.asset}:${c.direction}:${c.expiryDate}:${c.payoffType}`;
    const list = byBucket.get(key) ?? [];
    list.push(c);
    byBucket.set(key, list);
  }

  for (const group of byBucket.values()) {
    const sorted = [...group].sort((a, b) => a.strikePrice - b.strikePrice);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const low = sorted[i];
        const high = sorted[j];
        if (low.strikePrice === high.strikePrice) continue;
        const lowBid = low.yesBids[0]?.price ?? low.yesAsks[0].price * 0.96;
        const highAsk = high.yesAsks[0].price;

        if (low.direction === "below" && lowBid > highAsk + 0.01) {
          violations.push({
            id: `mono:strike:${low.id}:${high.id}`,
            kind: "strike_ladder",
            asset: low.asset,
            description: `Нарушение монотонности: «${low.asset} ≤ $${low.strikePrice}» дороже, чем более вероятный «${low.asset} ≤ $${high.strikePrice}» на ту же дату ${low.expiryDate}.`,
            cheapLegLabel: `Купить YES ≤ $${high.strikePrice} (${high.venueName})`,
            cheapPrice: highAsk,
            expensiveLegLabel: `Продать YES / купить NO ≤ $${low.strikePrice} (${low.venueName})`,
            expensivePrice: lowBid,
            edgeCents: (lowBid - highAsk) * 100,
            venues: [high.venueName, low.venueName],
          });
        }
      }
    }
  }

  // 2. Time monotonicity for One-Touch on same asset + strike:
  // Touching H by earlier date MUST be <= touching H by later date
  const byTouchStrike = new Map<string, NormalizedPredictionContract[]>();
  for (const c of pmContracts) {
    if (c.payoffType !== "one_touch_hit" || !c.yesAsks[0]?.price) continue;
    const key = `${c.asset}:${c.direction}:${c.strikePrice}`;
    const list = byTouchStrike.get(key) ?? [];
    list.push(c);
    byTouchStrike.set(key, list);
  }

  for (const group of byTouchStrike.values()) {
    const sorted = [...group].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const earlier = sorted[i];
        const later = sorted[j];
        if (earlier.expiryDate === later.expiryDate) continue;
        const earlyBid = earlier.yesBids[0]?.price ?? earlier.yesAsks[0].price * 0.96;
        const lateAsk = later.yesAsks[0].price;
        if (earlyBid > lateAsk + 0.01) {
          violations.push({
            id: `mono:time:${earlier.id}:${later.id}`,
            kind: "time_onetouch",
            asset: earlier.asset,
            description: `Временная аномалия One-Touch: касание $${earlier.strikePrice} до ${earlier.expiryDate} дороже, чем до более поздней даты ${later.expiryDate}.`,
            cheapLegLabel: `Купить YES до ${later.expiryDate} (${later.venueName})`,
            cheapPrice: lateAsk,
            expensiveLegLabel: `Купить NO до ${earlier.expiryDate} (${earlier.venueName})`,
            expensivePrice: earlyBid,
            edgeCents: (earlyBid - lateAsk) * 100,
            venues: [later.venueName, earlier.venueName],
          });
        }
      }
    }
  }

  return violations.sort((a, b) => b.edgeCents - a.edgeCents);
}

/**
 * Engine F5: 30-Minute Tail Reversion Signal Detector.
 * Flags tail contracts (fairProb < 20%) where PM crowd overpays by > 4 percentage points.
 */
export function scanTailReversionSignals(input: {
  pmContracts: NormalizedPredictionContract[];
  spotUsd: number;
  atmIv: number;
  budgetUsd: number;
  nowMs?: number;
}): TailReversionSignal[] {
  const nowMs = input.nowMs ?? Date.now();
  const signals: TailReversionSignal[] = [];

  for (const pm of input.pmContracts) {
    if (pm.direction === "range" || !pm.yesAsks[0]?.price) continue;
    const expiryMs = Date.parse(pm.expiryUtc);
    if (!Number.isFinite(expiryMs) || expiryMs <= nowMs) continue;
    const days = Math.max(1, (expiryMs - nowMs) / MS_PER_DAY);

    const bench = extractProbabilityBenchmark({
      spot: input.spotUsd,
      strike: pm.strikePrice,
      daysToExpiry: days,
      atmIv: input.atmIv,
      direction: pm.direction,
    });

    const fairProb =
      pm.payoffType === "one_touch_hit" ? bench.oneTouchProb : bench.europeanProb;
    const pmYes = pm.yesAsks[0].price;
    const overpricingPp = (pmYes - fairProb) * 100;

    if (fairProb < 0.2 && overpricingPp > 4) {
      // Betting NO has fair probability (1 - fairProb) at cost (1 - pmYes)
      const noCost = pm.noAsks[0]?.price ?? Math.max(0.01, 1 - pmYes);
      const kelly = calculateKellySizing({
        fairProb: 1 - fairProb,
        marketCost: noCost,
        bankrollUsd: input.budgetUsd,
      });

      signals.push({
        id: `tail:${pm.id}`,
        asset: pm.asset,
        pmVenueName: pm.venueName,
        pmQuestion: pm.question,
        expiryDate: pm.expiryDate,
        payoffType: pm.payoffType,
        fairOptionProbPct: fairProb * 100,
        pmYesPricePct: pmYes * 100,
        overpricingPp,
        overpricingRatio: fairProb > 0.005 ? pmYes / fairProb : 1,
        kelly,
        tag: "Окно перекоса хвоста (исторически схлопывается за ~30 мин)",
      });
    }
  }

  return signals.sort((a, b) => b.overpricingPp - a.overpricingPp);
}

/**
 * Engine B: Unified 4-Instrument Forecast Comparison (Pure Option vs Vertical Spread vs PM YES/NO vs Combo).
 */
export function buildUnified4InstrumentComparison(input: {
  intent: ForecastIntent;
  options: NormalizedOptionContract[];
  pmContracts: NormalizedPredictionContract[];
  locks: SuperReplicationLock[];
  nowMs?: number;
}): UnifiedInstrumentComparison | null {
  const nowMs = input.nowMs ?? Date.now();
  const { intent, options, pmContracts, locks } = input;
  const optionType = intent.direction === "bullish" ? "call" : "put";
  const direction = intent.direction === "bullish" ? "above" : "below";

  const clobOptions = options.filter(
    (o) =>
      o.asset === intent.asset &&
      o.optionType === optionType &&
      o.executionMode === "clob" &&
      o.dataStatus !== "offline",
  );
  if (clobOptions.length === 0) return null;

  // Restrict comparison strictly to the expiry corridor around intent.targetDate
  // (never let a 1-day option distort an 80-day forecast probability/comparison!)
  const targetTs = Date.parse(`${intent.targetDate}T08:00:00Z`) || nowMs + intent.horizonDays * MS_PER_DAY;
  const expiryMap = new Map<string, number>();
  for (const o of clobOptions) {
    if (!expiryMap.has(o.expiryDate)) expiryMap.set(o.expiryDate, o.expiryTimestampMs);
  }
  const sortedExp = [...expiryMap.entries()].sort((a, b) => a[1] - b[1]);
  const beforeExp = sortedExp.filter(([, ts]) => ts <= targetTs);
  const afterExp = sortedExp.filter(([, ts]) => ts > targetTs);
  const corridorDates = new Set<string>([
    ...(beforeExp.length > 0 ? [beforeExp[beforeExp.length - 1][0]] : []),
    ...afterExp.slice(0, 2).map(([d]) => d),
  ]);
  const corridorOptions =
    corridorDates.size > 0
      ? clobOptions.filter((o) => corridorDates.has(o.expiryDate))
      : clobOptions;

  // Pick best Pure Option around target inside the horizon corridor
  const evaluated = corridorOptions
    .map((o) => evaluateContractForIntent(o, intent, { nowMs }))
    .filter((v) => !v.isStrikeTargetTrap && v.execution.filledContracts > 0);
  const bestPure =
    [...evaluated].sort((a, b) => b.settlement.usdRoiPct - a.settlement.usdRoiPct)[0] ??
    evaluateContractForIntent(corridorOptions[0], intent, { nowMs });

  const expiryDate = bestPure.contract.expiryDate;
  const daysToExpiry = Math.max(1, Math.round(bestPure.daysToExpiry));
  const atmIv = bestPure.contract.markIv ?? 0.705;

  const probBench = extractProbabilityBenchmark({
    spot: intent.currentSpot,
    strike: intent.targetPrice,
    daysToExpiry,
    atmIv,
    direction,
  });

  // Construct best Vertical Spread ending at targetPrice (e.g. Put Spread $1000/$900)
  const sameExpiry = clobOptions
    .filter((o) => o.expiryDate === expiryDate)
    .sort((a, b) => a.strike - b.strike);
  const targetLeg = [...sameExpiry].sort(
    (a, b) => Math.abs(a.strike - intent.targetPrice) - Math.abs(b.strike - intent.targetPrice),
  )[0];
  const innerLeg =
    direction === "below"
      ? sameExpiry.find((o) => o.strike > (targetLeg?.strike ?? intent.targetPrice))
      : [...sameExpiry].reverse().find((o) => o.strike < (targetLeg?.strike ?? intent.targetPrice));

  const lowerStrike = Math.min(
    targetLeg?.strike ?? intent.targetPrice,
    innerLeg?.strike ?? intent.targetPrice + 100,
  );
  const upperStrike = Math.max(
    targetLeg?.strike ?? intent.targetPrice,
    innerLeg?.strike ?? intent.targetPrice + 100,
  );
  const spreadWidth = Math.max(10, upperStrike - lowerStrike);
  const rawSpreadCost =
    innerLeg && targetLeg && innerLeg.bestAskUsd && targetLeg.bestBidUsd
      ? Math.max(
          spreadWidth * 0.04,
          innerLeg.bestAskUsd - targetLeg.bestBidUsd + 0.88,
        )
      : spreadWidth * Math.max(0.08, probBench.europeanProb * 1.45);
  const spreadCostPerDollar = Math.min(0.92, rawSpreadCost / spreadWidth);
  const spreadContracts = intent.budgetUsd / (spreadCostPerDollar * spreadWidth);

  const spreadPayoutAt = (priceUsd: number) => {
    const longVal = intrinsicValue(
      priceUsd,
      direction === "below" ? upperStrike : lowerStrike,
      optionType,
    );
    const shortVal = intrinsicValue(
      priceUsd,
      direction === "below" ? lowerStrike : upperStrike,
      optionType,
    );
    return Math.max(0, longVal - shortVal) * spreadContracts;
  };
  const spreadPayoutAtTarget = spreadPayoutAt(intent.targetPrice);
  const spreadRoiAtTarget = ((spreadPayoutAtTarget - intent.budgetUsd) / intent.budgetUsd) * 100;

  // Pick best Prediction Market matching asset & direction nearest targetPrice
  const matchingPms = pmContracts.filter(
    (pm) => pm.asset === intent.asset && pm.direction === direction && pm.yesAsks.length > 0,
  );
  const bestPm = [...matchingPms].sort((a, b) => {
    // Prefer European close for direct comparison, then nearest strike, then cheapest YES ask
    const euroDiff =
      Number(a.payoffType !== "european_close") - Number(b.payoffType !== "european_close");
    if (euroDiff !== 0) return euroDiff;
    const kDiff =
      Math.abs(a.strikePrice - intent.targetPrice) -
      Math.abs(b.strikePrice - intent.targetPrice);
    if (Math.abs(kDiff) > intent.targetPrice * 0.05) return kDiff;
    return a.yesAsks[0].price - b.yesAsks[0].price;
  })[0];

  let pmSummary: UnifiedInstrumentComparison["predictionMarket"] = null;
  let pmShares = 0;

  if (bestPm) {
    const sweep = sweepPmOrderbook({
      asks: bestPm.yesAsks,
      budgetUsd: intent.budgetUsd,
      mode: "taker",
      takerFeeModel: bestPm.takerFeeModel,
      takerCategoryRate: bestPm.takerCategoryRate,
      minFeeUsd: bestPm.minFeeUsd,
    });
    pmShares = sweep.filledShares;
    const payout = pmShares; // $1 per share if event occurs
    const roi = intent.budgetUsd > 0 ? ((payout - intent.budgetUsd) / intent.budgetUsd) * 100 : 0;
    const fairForPm =
      bestPm.payoffType === "one_touch_hit" ? probBench.oneTouchProb : probBench.europeanProb;
    const kelly = calculateKellySizing({
      fairProb: fairForPm,
      marketCost: sweep.allInPricePerShare || bestPm.yesAsks[0].price,
      bankrollUsd: intent.budgetUsd,
    });

    pmSummary = {
      label: `YES ${direction === "below" ? "≤" : "≥"} $${bestPm.strikePrice.toLocaleString("en-US")} (${bestPm.payoffType === "one_touch_hit" ? "One-Touch" : "European"})`,
      venueName: bestPm.venueName,
      dataStatus: bestPm.dataStatus,
      payoffType: bestPm.payoffType,
      askPrice: bestPm.yesAsks[0].price,
      allInCostPerShare: sweep.allInPricePerShare || bestPm.yesAsks[0].price,
      payoutAtTargetUsd: payout,
      roiAtTargetPct: roi,
      evPct: kelly.evPct,
      kelly,
    };
  }

  const bestLock = locks[0] ?? null;

  const purePayoutAt = (priceUsd: number) =>
    intrinsicValue(priceUsd, bestPure.contract.strike, optionType) *
    bestPure.execution.filledContracts;

  const pmPayoutAt = (priceUsd: number) => {
    if (!bestPm) return 0;
    const hit =
      direction === "below" ? priceUsd <= bestPm.strikePrice : priceUsd >= bestPm.strikePrice;
    return hit ? pmShares : 0;
  };

  // 4 realistic scenario rows
  const scenarioPrices =
    direction === "below"
      ? [
          { label: "Недолет (+5% выше цели)", priceUsd: Math.round(intent.targetPrice * 1.055) },
          { label: "Точно в цель", priceUsd: intent.targetPrice },
          { label: "Перелет (−17% глубже)", priceUsd: Math.round(intent.targetPrice * 0.83) },
          { label: "Экстрим-хвост (−33%)", priceUsd: Math.round(intent.targetPrice * 0.67) },
        ]
      : [
          { label: "Недолет (−5% ниже цели)", priceUsd: Math.round(intent.targetPrice * 0.945) },
          { label: "Точно в цель", priceUsd: intent.targetPrice },
          { label: "Перелет (+17% выше)", priceUsd: Math.round(intent.targetPrice * 1.17) },
          { label: "Экстрим-хвост (+33%)", priceUsd: Math.round(intent.targetPrice * 1.33) },
        ];

  const scenarios: ScenarioRow[] = scenarioPrices.map((s) => ({
    label: s.label,
    priceUsd: s.priceUsd,
    pureOptionPayoutUsd: purePayoutAt(s.priceUsd),
    verticalSpreadPayoutUsd: spreadPayoutAt(s.priceUsd),
    predictionMarketPayoutUsd: pmPayoutAt(s.priceUsd),
    comboPayoutUsd: bestLock
      ? s.priceUsd > bestLock.lowerStrike && s.priceUsd < bestLock.upperStrike
        ? intent.budgetUsd * (1 + bestLock.economics.taker.goldenMiddleJackpotRoiPct / 100)
        : intent.budgetUsd * (1 + bestLock.economics.taker.guaranteedMinProfitPct / 100)
      : null,
  }));

  // Multi-curve overlay points (Pure Option vs Vertical Spread vs PM step function)
  const lowP = Math.max(intent.currentSpot * 0.35, Math.min(intent.targetPrice * 0.65, lowerStrike * 0.7));
  const highP = Math.max(intent.currentSpot * 1.25, upperStrike * 1.18);
  const curveSteps = 32;
  const priceSet = new Set<number>([
    intent.targetPrice,
    lowerStrike,
    upperStrike,
    bestPure.contract.strike,
    intent.currentSpot,
  ]);
  for (let i = 0; i <= curveSteps; i++) {
    priceSet.add(Math.round(lowP + ((highP - lowP) * i) / curveSteps));
  }
  const multiCurve: MultiCurvePoint[] = [...priceSet]
    .sort((a, b) => a - b)
    .map((priceUsd) => ({
      priceUsd,
      pureOptionNetUsd: purePayoutAt(priceUsd) - intent.budgetUsd,
      verticalSpreadNetUsd: spreadPayoutAt(priceUsd) - intent.budgetUsd,
      predictionMarketNetUsd: pmPayoutAt(priceUsd) - intent.budgetUsd,
    }));

  // Verdict logic in plain Russian
  let winner: UnifiedInstrumentComparison["winner"] = "pure_option";
  let verdictHeadline = `Обычный ${optionType === "put" ? "Put" : "Call"} $${bestPure.contract.strike} лучше при сильном движении`;
  let verdictExplanation = `Он сохраняет прибыль при «недолете» и не ограничен сверху в хвосте распределения.`;

  if (bestLock && bestLock.economics.taker.isProfitable) {
    winner = "combo";
    verdictHeadline = `Обнаружена плюсовая вилка: +${bestLock.economics.taker.guaranteedMinProfitPct.toFixed(1)}% минимум и до +${bestLock.economics.taker.goldenMiddleJackpotRoiPct.toFixed(0)}% в «золотой середине»`;
    verdictExplanation = `Толпа на ${bestLock.pmVenueName} перегрела хвост (${(bestLock.pmYesPrice * 100).toFixed(1)}¢ против оценки опционов ${(bestLock.fairEuropeanProb * 100).toFixed(1)}%). Покупка спреда на ${bestLock.optionVenueName} + NO на ${bestLock.pmVenueName} фиксирует плюс при любом исходе.`;
  } else if (
    pmSummary &&
    pmSummary.payoutAtTargetUsd > spreadPayoutAtTarget &&
    pmSummary.payoutAtTargetUsd > bestPure.settlement.usdNetPayout &&
    pmSummary.allInCostPerShare <= probBench.europeanProb * 1.35
  ) {
    winner = "prediction_market";
    verdictHeadline = `Ставка на ${pmSummary.venueName} дает максимальную выплату при достижении $${intent.targetPrice}`;
    verdictExplanation = `Цена входа (${(pmSummary.allInCostPerShare * 100).toFixed(1)}¢) близка к оценке опционного рынка (${(probBench.europeanProb * 100).toFixed(1)}%), что дает ${Math.round(pmSummary.payoutAtTargetUsd).toLocaleString("en-US")}$ с $${intent.budgetUsd}. Минус: при небольшом недолете выплата равна $0.`;
  } else if (spreadPayoutAtTarget > bestPure.settlement.usdNetPayout) {
    winner = "vertical_spread";
    verdictHeadline = `Вертикальный спред $${upperStrike}/$${lowerStrike} выгоднее чистого опциона и перегретых прогнозов`;
    verdictExplanation = `Спред дешевле за счет продажи дальнего страйка, выплачивает больше при точном попадании в $${intent.targetPrice} и страхует от недолета (в отличие от бинарной ставки «всё или ничего»).`;
  }

  return {
    asset: intent.asset,
    budgetUsd: intent.budgetUsd,
    targetPrice: intent.targetPrice,
    expiryDate,
    daysToExpiry,
    fairDigitalProbPct: probBench.europeanProb * 100,
    oneTouchProbPct: probBench.oneTouchProb * 100,
    oneTouchRatio: probBench.oneTouchToEuropeanRatio,
    pureOption: {
      label: `${optionType === "put" ? "Put" : "Call"} $${bestPure.contract.strike}`,
      venueName: bestPure.contract.venueName,
      costUsd: bestPure.execution.totalSpentUsd,
      payoutAtTargetUsd: bestPure.settlement.usdNetPayout,
      roiAtTargetPct: bestPure.settlement.usdRoiPct,
    },
    verticalSpread: {
      label: `${direction === "below" ? "Put" : "Call"} Spread $${upperStrike}/$${lowerStrike}`,
      venueName: innerLeg?.venueName ?? bestPure.contract.venueName,
      lowerStrike,
      upperStrike,
      spreadCostPerDollar,
      payoutAtTargetUsd: spreadPayoutAtTarget,
      roiAtTargetPct: spreadRoiAtTarget,
    },
    predictionMarket: pmSummary,
    bestLock,
    winner,
    verdictHeadline,
    verdictExplanation,
    scenarios,
    multiCurve,
  };
}
