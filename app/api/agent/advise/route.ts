import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyOperatorAccess } from "@/lib/agent-auth";
import { buildInvestmentPlaybook } from "@/lib/agent-advisor";

const adviseSchema = z.object({
  question: z.string().min(3).max(1200),
  asset: z.enum(["BTC", "ETH", "SOL", "XRP", "HYPE", "BNB", "DOGE", "AVAX", "TRX"]).optional(),
  budgetUsd: z.number().min(25).max(1_000_000).optional(),
  includeDemoFallback: z.boolean().optional(),
});

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = verifyOperatorAccess(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: "Unauthorized: provide Authorization: Bearer <OPTIFLOW_OPERATOR_KEY>" },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = adviseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  try {
    const playbook = await buildInvestmentPlaybook({
      question: parsed.data.question,
      assetOverride: parsed.data.asset,
      budgetOverrideUsd: parsed.data.budgetUsd,
      includeDemoFallback: parsed.data.includeDemoFallback,
    });

    return NextResponse.json(playbook, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json(
      { error: "Upstream market data temporarily unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
