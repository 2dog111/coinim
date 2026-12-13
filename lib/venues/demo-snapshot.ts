import {
  blackScholesPrice,
  type NormalizedOptionContract,
  type OptionType,
  type OrderBookLevel,
  type SupportedAsset,
  type VenueId,
} from "@/packages/quant-engine";
import { VENUE_BY_ID } from "./registry";

const MS_PER_DAY = 86_400_000;

interface VenueProfile {
  spreadPct: number;
  ivOffset: number;
  depthFactor: number;
  oiBaseUsd: number;
}

const DEMO_VENUE_PROFILES: Record<VenueId, VenueProfile> = {
  deribit: { spreadPct: 0.014, ivOffset: 0.0, depthFactor: 18, oiBaseUsd: 48_000_000 },
  okx: { spreadPct: 0.018, ivOffset: 0.008, depthFactor: 11, oiBaseUsd: 16_000_000 },
  bybit: { spreadPct: 0.015, ivOffset: -0.004, depthFactor: 15, oiBaseUsd: 24_000_000 },
  binance: { spreadPct: 0.016, ivOffset: 0.005, depthFactor: 12, oiBaseUsd: 14_000_000 },
  derive: { spreadPct: 0.022, ivOffset: 0.01, depthFactor: 7.5, oiBaseUsd: 8_500_000 },
  delta: { spreadPct: 0.024, ivOffset: 0.012, depthFactor: 6, oiBaseUsd: 5_200_000 },
  paradex: { spreadPct: 0.026, ivOffset: 0.006, depthFactor: 4.5, oiBaseUsd: 3_400_000 },
  coincall: { spreadPct: 0.045, ivOffset: 0.022, depthFactor: 2.2, oiBaseUsd: 1_200_000 },
  aevo: { spreadPct: 0.032, ivOffset: 0.015, depthFactor: 3.1, oiBaseUsd: 950_000 },
  kraken: { spreadPct: 0.025, ivOffset: 0.01, depthFactor: 10, oiBaseUsd: 4_000_000 },
};

function roundStrike(raw: number): number {
  if (raw >= 20000) return Math.round(raw / 1000) * 1000;
  if (raw >= 2000) return Math.round(raw / 100) * 100;
  if (raw >= 300) return Math.round(raw / 50) * 50;
  if (raw >= 50) return Math.round(raw / 5) * 5;
  if (raw >= 5) return Math.round(raw * 2) / 2;
  return Number(raw.toFixed(2));
}

/**
 * Generates explicit, non-silent DEMO SNAPSHOT contracts anchored to live spot
 * for any venue that is geo-blocked, timed out, RFQ-only, or missing the reference expiry grid.
 * ALWAYS tagged with dataStatus: "demo_snapshot" (or "rfq_only" for Kraken Pro).
 */
export function buildAnchoredDemoContractsForVenue(
  venueId: VenueId,
  asset: SupportedAsset,
  spotUsd: number,
  nowMs = Date.now(),
  reason?: string,
): NormalizedOptionContract[] {
  const meta = VENUE_BY_ID[venueId];
  if (!meta.supportedAssets.includes(asset)) return [];

  const profile = DEMO_VENUE_PROFILES[venueId];
  const baseIv = asset === "BTC" ? 0.58 : asset === "ETH" ? 0.705 : 0.85;

  // Standard crypto Friday expiries spanning 14d, 30d, 75d (e.g. 2027-02-26), 103d (2027-03-26), 165d
  const dayOffsets = [14, 30, 60, 75, 103, 165];
  const expiryDates = dayOffsets.map((d) => {
    const dt = new Date(nowMs + d * MS_PER_DAY);
    return {
      iso: dt.toISOString().slice(0, 10),
      ts: Date.parse(`${dt.toISOString().slice(0, 10)}T08:00:00Z`),
      days: d,
    };
  });

  // Strike ladder centered around spot + exact key levels (including 0.614*spot ≈ $900 when ETH=$1,465)
  const ratios = [0.6143, 0.6826, 0.7508, 0.8191, 0.8874, 0.9556, 1.0, 1.092, 1.195, 1.297, 1.433];
  const strikes = [...new Set(ratios.map((r) => roundStrike(spotUsd * r)))].filter((k) => k > 0);

  const contracts: NormalizedOptionContract[] = [];
  const optionTypes: OptionType[] = ["put", "call"];

  for (const exp of expiryDates) {
    const timeYears = exp.days / 365;
    for (const strike of strikes) {
      const moneyness = Math.abs(Math.log(strike / spotUsd));
      for (const optionType of optionTypes) {
        // Realistic crypto volatility smile (higher IV for OTM puts)
        const skewAdj =
          optionType === "put" && strike < spotUsd
            ? moneyness * 0.14
            : moneyness * 0.08;
        const markIv = Number(Math.max(0.25, baseIv + profile.ivOffset + skewAdj).toFixed(4));
        const bs = blackScholesPrice({
          spot: spotUsd,
          strike,
          timeYears,
          iv: markIv,
          optionType,
        });
        if (bs.price < spotUsd * 0.001) continue;

        const halfSpread = Math.max(bs.price * (profile.spreadPct / 2), 0.15);
        const bestAskUsd = Number((bs.price + halfSpread).toFixed(2));
        const bestBidUsd = Number(Math.max(0.05, bs.price - halfSpread).toFixed(2));

        // Scale contract size naturally with asset price
        const unitScale = spotUsd > 10000 ? 0.15 : spotUsd > 500 ? 1 : 10;
        const l1Qty = Number(Math.max(0.25, profile.depthFactor * unitScale * (1 / (1 + moneyness * 2))).toFixed(2));
        const asks: OrderBookLevel[] = [
          { priceUsd: bestAskUsd, priceNative: bestAskUsd, sizeContracts: l1Qty },
          {
            priceUsd: Number((bestAskUsd * (1 + profile.spreadPct * 0.9)).toFixed(2)),
            priceNative: Number((bestAskUsd * (1 + profile.spreadPct * 0.9)).toFixed(2)),
            sizeContracts: Number((l1Qty * 1.6).toFixed(2)),
          },
          {
            priceUsd: Number((bestAskUsd * (1 + profile.spreadPct * 2.1)).toFixed(2)),
            priceNative: Number((bestAskUsd * (1 + profile.spreadPct * 2.1)).toFixed(2)),
            sizeContracts: Number((l1Qty * 2.8).toFixed(2)),
          },
        ];
        const bids: OrderBookLevel[] = [
          { priceUsd: bestBidUsd, priceNative: bestBidUsd, sizeContracts: l1Qty },
        ];

        const settlementCurrency =
          meta.settlementType === "inverse"
            ? asset === "BTC"
              ? "BTC"
              : "ETH"
            : meta.settlementCurrency;

        const isRfq = meta.executionMode === "rfq";
        const symbol = `${asset}-${exp.iso.replace(/-/g, "")}-${strike}-${optionType === "put" ? "P" : "C"}`;

        contracts.push({
          id: `${venueId}:demo:${symbol}`,
          venueId,
          venueName: meta.name,
          venueType: meta.type,
          symbol,
          asset,
          optionType,
          strike,
          expiryDate: exp.iso,
          expiryTimestampMs: exp.ts,
          settlementType: meta.settlementType,
          settlementCurrency,
          marginStyle: meta.marginStyle,
          executionMode: meta.executionMode,
          spotIndexUsd: spotUsd,
          bestBidUsd,
          bestAskUsd,
          markPriceUsd: Number(bs.price.toFixed(2)),
          markIv,
          greeks: {
            delta: Number(bs.delta.toFixed(4)),
            gamma: Number(bs.gamma.toFixed(6)),
            theta: Number(bs.thetaPerDay.toFixed(4)),
            vega: Number(bs.vegaPer1Pct.toFixed(4)),
          },
          skew25d: optionType === "put" ? Number((-3.2 - profile.ivOffset * 50).toFixed(2)) : null,
          openInterestUsd: Math.round(profile.oiBaseUsd / (1 + moneyness * 4)),
          volume24hUsd: Math.round((profile.oiBaseUsd * 0.14) / (1 + moneyness * 3)),
          asks,
          bids,
          minLotUnderlying: asset === "BTC" ? meta.minLotBtc : meta.minLotEth,
          feeSchedule: meta.feeSchedule,
          dataStatus: isRfq ? "rfq_only" : "demo_snapshot",
          statusNote: isRfq
            ? "RFQ quote-on-request · Futures-style margin (no upfront premium)"
            : reason
              ? `DEMO SNAPSHOT — indicative curve, not a live book (${reason})`
              : "DEMO SNAPSHOT — indicative curve anchored to live spot",
          venueUrl: meta.url,
          updatedAtMs: nowMs,
        });
      }
    }
  }

  return contracts;
}
