import { NextRequest, NextResponse } from "next/server";
import type { SupportedAsset } from "@/packages/quant-engine";
import { getAggregatedMarket } from "@/lib/venues/aggregator";

const ALLOWED_ASSETS = new Set<SupportedAsset>([
  "BTC",
  "ETH",
  "SOL",
  "XRP",
  "HYPE",
  "BNB",
  "DOGE",
  "AVAX",
  "TRX",
]);

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawAsset = (searchParams.get("asset") ?? "ETH").toUpperCase() as SupportedAsset;
  const asset: SupportedAsset = ALLOWED_ASSETS.has(rawAsset) ? rawAsset : "ETH";
  const includeDemoFallback = searchParams.get("demo") !== "0";
  const forceRefresh = searchParams.get("refresh") === "1";

  const snapshot = await getAggregatedMarket(asset, {
    includeDemoFallback,
    forceRefresh,
  });

  return NextResponse.json(snapshot, {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
