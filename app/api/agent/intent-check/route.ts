import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifyOperatorAccess } from "@/lib/agent-auth";
import {
  evaluateMicrostructureGuard,
  validateExecutionIntentZeroLlm,
} from "@/packages/execution-engine";
import {
  auditOracleAndBasis,
  computeDynamicRebalanceBuffer,
  type MarginVenueId,
} from "@/packages/risk-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const marginStressSchema = z.object({
  venue: z.enum(["deribit", "okx", "bybit", "derive_v3", "hyperliquid"]),
  holdings: z
    .array(
      z.object({
        asset: z.string().min(1).max(20),
        quantity: z.string().min(1),
        spotUsd: z.string().min(1),
        underlyingShockPct: z.string().optional(),
        depegShockPct: z.string().optional(),
      }),
    )
    .min(1)
    .max(30),
  hedgeStressUpnlUsd: z.string().min(1),
  stressMaintenanceMarginUsd: z.string().min(1),
  maxMmUtilization: z.string().optional(),
  availableFreeUsdc: z.string().optional(),
});

const bodySchema = z.object({
  intent: z.unknown(),
  maxOrderNotionalUsd: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  marginStress: marginStressSchema.optional(),
  oracleAudit: z.record(z.string(), z.unknown()).optional(),
  microstructure: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Closed Operator Zero-LLM Deterministic Pre-Trade Intent Gate:
 * Validates TradeIntent JSON contract, Oracle/Basis Gate, Margin/ADL Stress Buffer,
 * and Microstructure Guard without any LLM in the loop.
 */
export async function POST(request: NextRequest) {
  const auth = verifyOperatorAccess(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: "Unauthorized. Supply Authorization: Bearer <OPTIFLOW_OPERATOR_KEY>." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { intent, maxOrderNotionalUsd = "2500", marginStress, oracleAudit, microstructure } =
    parsed.data;

  try {
    const intentCheck = validateExecutionIntentZeroLlm({
      intent,
      maxOrderNotionalUsd,
      allowAutonomousTier3: false,
    });

    const marginCheck = marginStress
      ? computeDynamicRebalanceBuffer({
          ...marginStress,
          venue: marginStress.venue as MarginVenueId,
        })
      : null;

    const oracleCheck = oracleAudit
      ? auditOracleAndBasis(oracleAudit as unknown as Parameters<typeof auditOracleAndBasis>[0])
      : null;

    const microCheck = microstructure
      ? evaluateMicrostructureGuard(
          microstructure as unknown as Parameters<typeof evaluateMicrostructureGuard>[0],
        )
      : null;

    const overallApproved =
      intentCheck.accepted &&
      !marginCheck?.blockNewRisk &&
      !(oracleCheck && !oracleCheck.autonomousArbAllowed) &&
      microCheck?.action !== "HALT_MAKER_QUOTES";

    return NextResponse.json(
      {
        dryRunOnly: true,
        approved: overallApproved,
        intentCheck,
        marginCheck,
        oracleCheck,
        microCheck,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Invalid risk or oracle parameter values." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
}
