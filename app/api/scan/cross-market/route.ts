import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runOnDemandCrossMarketScan } from "@/lib/prediction-markets/aggregator";

const scanSchema = z.object({
  asset: z
    .enum(["BTC", "ETH", "SOL", "XRP", "HYPE", "BNB", "DOGE", "AVAX", "TRX"])
    .default("ETH"),
  budgetUsd: z.number().min(25).max(1_000_000).default(500),
  targetPrice: z.number().positive().optional(),
  horizonDays: z.number().int().min(1).max(365).optional(),
  rawQuery: z.string().max(600).optional(),
  includeDemoFallback: z.boolean().optional(),
  forceRefresh: z.boolean().optional(),
});

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = scanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid scan payload", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const result = await runOnDemandCrossMarketScan(parsed.data);
  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}
