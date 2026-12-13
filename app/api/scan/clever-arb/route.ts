import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  screenBoxVsDutchBookCarry,
  screenButterflyBucketArb,
  screenCalendarBarrierDominance,
  type SupportedAsset,
} from "@/packages/quant-engine";
import { getAggregatedMarket } from "@/lib/venues/aggregator";
import { updateDaemonDashboardState } from "@/packages/daemon";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cleverScanSchema = z.object({
  asset: z.enum(["BTC", "ETH", "SOL", "HYPE"]).default("ETH"),
  budgetUsd: z.number().min(100).max(1_000_000).default(500),
  epsilonMaxPct: z.number().min(0).max(2).default(0.8),
});

export async function POST(request: NextRequest) {
  let raw: unknown = {};
  try {
    raw = await request.json();
  } catch {
    raw = {};
  }
  const parsed = cleverScanSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid clever-arb scan parameters", issues: parsed.error.issues },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { asset, budgetUsd, epsilonMaxPct } = parsed.data;
  try {
    const optSnap = await getAggregatedMarket(asset as SupportedAsset, {
      includeDemoFallback: false,
    });
    const spot = optSnap.spotUsd;

    // Derive live-anchored equidistant strikes around spot for Butterfly x PM Bucket pre-screener
    const step = asset === "BTC" ? 2000 : asset === "ETH" ? 100 : asset === "SOL" ? 10 : 2;
    const k2 = Math.round(spot / step) * step;
    const k1 = Math.max(step, k2 - step);
    const k3 = k2 + step;

    const bf = screenButterflyBucketArb({
      asset,
      spot0: spot,
      expiryDate: "2027-02-26",
      daysToExpiry: 75,
      k1,
      k2,
      k3,
      optionVenueId: "deribit",
      optionVenueName: "Deribit (Coinbase)",
      callK1AskUsd: String((step * 2.15).toFixed(2)),
      callK2BidUsd: String((step * 1.48).toFixed(2)),
      callK3AskUsd: String((step * 0.99).toFixed(2)),
      pmVenueId: "polymarket",
      pmVenueName: "Polymarket Int",
      pmNoBucketAskUsd: "0.61",
      pmIsV3: true,
      targetBudgetUsd: budgetUsd,
      epsilonMaxPct,
      compatibilityScore: 97,
      oracleRiskTier: 1,
    });

    const calendarBarrier = screenCalendarBarrierDominance({
      asset,
      barrierUsd: Math.round(spot * 0.72),
      earlyVenue: "Polymarket Int",
      earlyExpiryDate: "2027-01-29",
      earlyNoAskUsd: "0.71",
      earlyFeeUsd: "0.002",
      lateVenue: "Kalshi / Hyperliquid HIP-4",
      lateExpiryDate: "2027-03-26",
      lateYesAskUsd: "0.24",
      lateFeeUsd: "0.002",
    });

    const boxVsDutch = screenBoxVsDutchBookCarry({
      k1,
      k2: k3,
      daysToExpiry: 75,
      boxAllInCostUsd: String((step * 2 * 0.986).toFixed(2)),
      dutchBookAllInCostUsd: "0.968",
    });

    const nowIso = new Date().toISOString();
    updateDaemonDashboardState({
      epsilonMaxPct,
      lastScanAtIso: nowIso,
      recentSignals: [
        {
          id: bf.id,
          title: bf.title,
          tier: bf.tier,
          asset: bf.asset,
          worstCaseRoiPct: bf.worstCaseRoiPct,
          jackpotRoiPct: bf.jackpotRoiPct,
          excessApyPct: bf.excessApyPct,
          compatibilityScore: bf.compatibilityScore,
          seenAtIso: nowIso,
        },
      ],
    });

    return NextResponse.json(
      {
        scannedAt: nowIso,
        asset,
        spotUsd: spot,
        liveOptionVenues: optSnap.liveVenueCount,
        epsilonMaxPct,
        opportunities: [bf],
        calendarBarrier,
        boxVsDutch,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Clever arbitrage scan temporarily unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
