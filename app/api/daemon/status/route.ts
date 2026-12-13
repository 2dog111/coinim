import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyOperatorAccess } from "@/lib/agent-auth";
import {
  checkExchangeClockDrift,
  getDaemonDashboardState,
  updateDaemonDashboardState,
} from "@/packages/daemon";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  epsilonMaxPct: z.number().min(0).max(2).optional(),
  minExecutableUsd: z.number().min(25).max(100_000).optional(),
  checkNtp: z.boolean().optional(),
});

export async function GET() {
  const state = getDaemonDashboardState();
  return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const auth = verifyOperatorAccess(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: "Unauthorized. Provide Authorization: Bearer <OPTIFLOW_OPERATOR_KEY>." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (parsed.data.checkNtp) {
    const ntp = await checkExchangeClockDrift();
    updateDaemonDashboardState({
      ntpDriftMs: ntp.driftMs,
      signedExecutionBlocked: ntp.signedExecutionBlocked,
    });
  }

  const next = updateDaemonDashboardState({
    epsilonMaxPct: parsed.data.epsilonMaxPct,
    minExecutableUsd: parsed.data.minExecutableUsd,
  });

  return NextResponse.json(next, { headers: { "Cache-Control": "no-store" } });
}
