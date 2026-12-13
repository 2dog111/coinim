import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { paperExecutionAdapter } from "@/lib/execution/paper-adapter";
import { createDefaultAgentPolicy, type AgentSessionPolicy, type TradeTicketRequest } from "@/lib/execution/types";

const venueEnum = z.enum([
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

const ticketSchema = z.object({
  venueId: venueEnum,
  venueName: z.string().min(1).max(80),
  venueType: z.enum(["CEX", "DeFi"]),
  symbol: z.string().min(1).max(80),
  asset: z.enum(["BTC", "ETH", "SOL", "XRP", "HYPE", "BNB", "DOGE", "AVAX", "TRX"]),
  optionType: z.enum(["put", "call"]),
  side: z.enum(["buy", "sell_uncovered"]),
  strike: z.number().positive(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  spendUsd: z.number().positive().max(1_000_000),
  estimatedContracts: z.number().nonnegative(),
  allInPriceUsd: z.number().positive(),
  estimatedFeeUsd: z.number().nonnegative(),
  slippagePct: z.number().nonnegative(),
  manuallyApproved: z.boolean(),
});

const policyOverrideSchema = z.object({
  killSwitchActive: z.boolean(),
  requireManualApproval: z.boolean(),
  maxTradeUsd: z.number().positive().max(1_000_000),
  dailyCapUsd: z.number().positive().max(5_000_000),
  dailySpentUsd: z.number().nonnegative().max(5_000_000),
  maxSlippagePct: z.number().min(0.1).max(50),
  venueWhitelist: z.array(venueEnum),
  validUntil: z.string().min(10),
});

const bodySchema = z.object({
  ticket: ticketSchema,
  policy: policyOverrideSchema,
});

export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const basePolicy = createDefaultAgentPolicy();
  const effectivePolicy: AgentSessionPolicy = {
    ...basePolicy,
    ...parsed.data.policy,
    allowedOptionSides: "long_only", // Hard-enforced server-side
  };

  const result = await paperExecutionAdapter.simulateAndExecute(
    parsed.data.ticket as TradeTicketRequest,
    effectivePolicy,
  );

  return NextResponse.json(result, {
    status: result.risk.allowed ? 200 : 422,
    headers: { "Cache-Control": "no-store" },
  });
}
