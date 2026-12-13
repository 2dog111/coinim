import {
  extractProbabilityBenchmark,
  type NormalizedPredictionContract,
  type PredictionVenueId,
  type SupportedAsset,
} from "@/packages/quant-engine";
import { PM_VENUE_BY_ID } from "./registry";

const MS_PER_DAY = 86_400_000;

function roundStrike(raw: number): number {
  if (raw >= 20000) return Math.round(raw / 1000) * 1000;
  if (raw >= 2000) return Math.round(raw / 100) * 100;
  if (raw >= 300) return Math.round(raw / 50) * 50;
  if (raw >= 50) return Math.round(raw / 5) * 5;
  return Number(raw.toFixed(2));
}

function makeBook(yesPrice: number, depthShares = 1200) {
  const clamped = Math.min(0.96, Math.max(0.03, Number(yesPrice.toFixed(4))));
  const noPrice = Number((1 - clamped).toFixed(4));
  const halfSpread = 0.008;
  const yesAsk = Math.min(0.98, Number((clamped + halfSpread).toFixed(4)));
  const yesBid = Math.max(0.01, Number((clamped - halfSpread).toFixed(4)));
  const noAsk = Math.min(0.98, Number((noPrice + halfSpread).toFixed(4)));
  const noBid = Math.max(0.01, Number((noPrice - halfSpread).toFixed(4)));

  return {
    yesBids: [{ price: yesBid, sizeShares: depthShares }],
    yesAsks: [
      { price: yesAsk, sizeShares: depthShares },
      { price: Math.min(0.99, Number((yesAsk + 0.015).toFixed(4))), sizeShares: depthShares * 2 },
    ],
    noBids: [{ price: noBid, sizeShares: depthShares }],
    noAsks: [
      { price: noAsk, sizeShares: depthShares },
      { price: Math.min(0.99, Number((noAsk + 0.015).toFixed(4))), sizeShares: depthShares * 2 },
    ],
  };
}

/**
 * Generates explicitly labeled [DEMO SNAPSHOT] prediction market contracts anchored to live spot
 * & Breeden-Litzenberger option probabilities (modeling realistic retail favorite-longshot tail bias).
 * NEVER labeled as live_snapshot.
 */
export function buildDemoPredictionSnapshot(
  asset: SupportedAsset,
  spotUsd: number,
  nowMs = Date.now(),
  targetVenueIds?: PredictionVenueId[],
): NormalizedPredictionContract[] {
  const venues: PredictionVenueId[] = targetVenueIds ?? [
    "polymarket",
    "kalshi",
    "predict_fun",
    "hyperliquid_hip4",
    "limitless",
    "opinion",
    "xo_market",
    "polymarket_us",
    "magic_markets",
    "gemini_titan",
  ];

  const atmIv = asset === "BTC" ? 0.58 : asset === "ETH" ? 0.705 : 0.85;
  const exp75Date = new Date(nowMs + 75 * MS_PER_DAY).toISOString().slice(0, 10);
  const exp103Date = new Date(nowMs + 103 * MS_PER_DAY).toISOString().slice(0, 10);
  const exp75Utc = `${exp75Date}T08:00:00.000Z`;
  const exp103Utc = `${exp103Date}T08:00:00.000Z`;
  const exp103PinUtc = `${exp103Date}T12:00:00.000Z`; // 4h gap -> demonstrates Pin Risk Guard!

  const strikeLow = roundStrike(spotUsd * 0.6143); // ~$900 for ETH=$1,465
  const strikeMidLow = roundStrike(spotUsd * 0.785); // ~$1,150
  const strikeHigh = roundStrike(spotUsd * 1.23); // ~$1,800

  const b75Low = extractProbabilityBenchmark({
    spot: spotUsd,
    strike: strikeLow,
    daysToExpiry: 75,
    atmIv,
    direction: "below",
  });
  const b103Low = extractProbabilityBenchmark({
    spot: spotUsd,
    strike: strikeLow,
    daysToExpiry: 103,
    atmIv,
    direction: "below",
  });
  const b103High = extractProbabilityBenchmark({
    spot: spotUsd,
    strike: strikeHigh,
    daysToExpiry: 103,
    atmIv,
    direction: "above",
  });

  const list: NormalizedPredictionContract[] = [];

  for (const venueId of venues) {
    const meta = PM_VENUE_BY_ID[venueId];
    const baseCommon = {
      venueId,
      venueName: meta.name,
      asset,
      makerFeeRate: meta.makerFeeRate,
      makerRebateNote: meta.makerRebateNote,
      takerFeeModel: meta.takerFeeModel,
      takerCategoryRate: meta.takerCategoryRate,
      minOrderUsd: meta.minOrderUsd,
      minFeeUsd: meta.minFeeUsd,
      dataStatus: "demo_snapshot" as const,
      statusNote: "DEMO SNAPSHOT — не реальный стакан (привязан к живому споту и IV)",
      marketUrl: meta.url,
      fetchedAt: nowMs,
    };

    if (venueId === "polymarket") {
      // 1) European Close 103d with realistic retail Favorite-Longshot tail overpricing (~24c vs ~13.8% fair)
      const tailOverpriced = Math.min(0.45, Math.max(0.24, b103Low.europeanProb * 1.85));
      list.push({
        ...baseCommon,
        id: `polymarket:demo:${asset}-close-${strikeLow}-${exp103Date}`,
        marketId: `pm-demo-${asset.toLowerCase()}-${strikeLow}-103d`,
        question: `Will ${asset} close at or below $${strikeLow.toLocaleString("en-US")} on ${exp103Date} (08:00 UTC)?`,
        strikePrice: strikeLow,
        direction: "below",
        expiryUtc: exp103Utc,
        expiryDate: exp103Date,
        payoffType: "european_close",
        oracleSource: "UMA / Binance 08:00 UTC Close",
        resolutionRuleSummary: "Европейское закрытие 08:00 UTC (совместимо с опционами)",
        ...makeBook(tailOverpriced, 1800),
      });

      // 2) European Close 75d fairly priced (~11.5c) for Unified 4-Instrument Comparison
      list.push({
        ...baseCommon,
        id: `polymarket:demo:${asset}-close-${strikeLow}-${exp75Date}`,
        marketId: `pm-demo-${asset.toLowerCase()}-${strikeLow}-75d`,
        question: `Will ${asset} finish <= $${strikeLow.toLocaleString("en-US")} on ${exp75Date}?`,
        strikePrice: strikeLow,
        direction: "below",
        expiryUtc: exp75Utc,
        expiryDate: exp75Date,
        payoffType: "european_close",
        oracleSource: "UMA / Binance 08:00 UTC Close",
        resolutionRuleSummary: "Европейское закрытие 08:00 UTC",
        ...makeBook(Math.min(0.35, b75Low.europeanProb + 0.015), 2200),
      });

      // 3) One-Touch contract (demonstrates Reflection Principle 2.3x + INCOMPATIBLE_PAYOFF blocker!)
      list.push({
        ...baseCommon,
        id: `polymarket:demo:${asset}-touch-${strikeLow}-${exp103Date}`,
        marketId: `pm-demo-${asset.toLowerCase()}-touch-${strikeLow}`,
        question: `Will ${asset} touch $${strikeLow.toLocaleString("en-US")} at any time before ${exp103Date}?`,
        strikePrice: strikeLow,
        direction: "below",
        expiryUtc: exp103Utc,
        expiryDate: exp103Date,
        payoffType: "one_touch_hit",
        oracleSource: "Binance 1m Low (One-Touch)",
        resolutionRuleSummary: "Барьерный One-Touch: срабатывает при любом касании до экспирации",
        ...makeBook(Math.min(0.65, b103Low.oneTouchProb + 0.05), 1400),
      });

      // 4) Range bucket for 3-Leg Volatility Shield [strikeMidLow, strikeHigh]
      list.push({
        ...baseCommon,
        id: `polymarket:demo:${asset}-range-${strikeMidLow}-${strikeHigh}-${exp75Date}`,
        marketId: `pm-demo-${asset.toLowerCase()}-range-75d`,
        question: `Will ${asset} stay between $${strikeMidLow.toLocaleString("en-US")} and $${strikeHigh.toLocaleString("en-US")} on ${exp75Date}?`,
        strikePrice: strikeMidLow,
        upperStrikePrice: strikeHigh,
        direction: "range",
        expiryUtc: exp75Utc,
        expiryDate: exp75Date,
        payoffType: "range_bucket",
        oracleSource: "UMA / Binance 08:00 UTC Close",
        resolutionRuleSummary: "Диапазонный контракт на закрытие внутри коридора в 08:00 UTC",
        ...makeBook(0.49, 2500),
      });
    } else if (venueId === "predict_fun") {
      // Slightly cheaper YES on same 103d close -> creates Cross-Venue Dutch Book opportunity vs Polymarket!
      list.push({
        ...baseCommon,
        id: `predict_fun:demo:${asset}-close-${strikeLow}-${exp103Date}`,
        marketId: `pf-demo-${asset.toLowerCase()}-${strikeLow}-103d`,
        question: `${asset} <= $${strikeLow.toLocaleString("en-US")} on ${exp103Date} (08:00 UTC)?`,
        strikePrice: strikeLow,
        direction: "below",
        expiryUtc: exp103Utc,
        expiryDate: exp103Date,
        payoffType: "european_close",
        oracleSource: "UMA + Chainlink Data Streams",
        resolutionRuleSummary: "Европейское закрытие 08:00 UTC (BNB Chain CLOB)",
        ...makeBook(Math.max(0.08, b103Low.europeanProb + 0.02), 950),
      });
    } else if (venueId === "opinion") {
      // Bullish upside tail overpricing with 4h expiry gap (Quasi-Arbitrage Pin Risk example + $0.25 fee floor!)
      list.push({
        ...baseCommon,
        id: `opinion:demo:${asset}-above-${strikeHigh}-${exp103Date}`,
        marketId: `op-demo-${asset.toLowerCase()}-${strikeHigh}-103d`,
        question: `Will ${asset} close >= $${strikeHigh.toLocaleString("en-US")} on ${exp103Date} (12:00 UTC)?`,
        strikePrice: strikeHigh,
        direction: "above",
        expiryUtc: exp103PinUtc,
        expiryDate: exp103Date,
        payoffType: "european_close",
        oracleSource: "Chainlink 12:00 UTC Close",
        resolutionRuleSummary: "Закрытие 12:00 UTC (разрыв 4ч с опционами 08:00 UTC · Pin Risk)",
        ...makeBook(Math.min(0.48, b103High.europeanProb * 1.7), 600),
      });
    } else if (venueId === "hyperliquid_hip4" || venueId === "limitless" || venueId === "kalshi") {
      list.push({
        ...baseCommon,
        id: `${venueId}:demo:${asset}-close-${strikeLow}-${exp75Date}`,
        marketId: `${venueId}-demo-${asset.toLowerCase()}-${strikeLow}`,
        question: `${asset} <= $${strikeLow.toLocaleString("en-US")} on ${exp75Date}`,
        strikePrice: strikeLow,
        direction: "below",
        expiryUtc: exp75Utc,
        expiryDate: exp75Date,
        payoffType: "european_close",
        oracleSource: meta.oracleDefault,
        resolutionRuleSummary: meta.apiNote,
        ...makeBook(Math.min(0.4, b75Low.europeanProb + 0.025), 900),
      });
    }
  }

  return list;
}
