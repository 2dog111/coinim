import { NextRequest, NextResponse } from "next/server";
import { fetchLiveOrderbook } from "@/lib/venues/adapters/cex";

export const dynamic = "force-dynamic";

const ALLOWED_VENUES = new Set([
  "deribit",
  "okx",
  "bybit",
  "binance",
  "derive",
  "delta",
  "paradex",
  "coincall",
  "aevo",
  "kraken",
]);
const SAFE_SYMBOL_RE = /^[A-Za-z0-9._:-]{3,64}$/;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const venue = (searchParams.get("venue") ?? "").toLowerCase();
  const symbol = searchParams.get("symbol") ?? "";
  const spot = Number(searchParams.get("spot") ?? "0");
  const isInverse = searchParams.get("inverse") === "1";

  if (!ALLOWED_VENUES.has(venue) || !SAFE_SYMBOL_RE.test(symbol) || !Number.isFinite(spot) || spot <= 0) {
    return NextResponse.json(
      { error: "Invalid or missing required parameters: venue, symbol, spot" },
      { status: 400 },
    );
  }

  const book = await fetchLiveOrderbook(venue, symbol, spot, isInverse);
  if (!book) {
    return NextResponse.json(
      { live: false, asks: [], bids: [], note: "Live L2 book unavailable for this venue/symbol" },
      { status: 200 },
    );
  }

  return NextResponse.json(
    { live: true, ...book, updatedAtMs: Date.now() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
