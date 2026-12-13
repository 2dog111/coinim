import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseForecastIntent } from "@/lib/intent-llm";
import type { SupportedAsset } from "@/packages/quant-engine";

const intentRequestSchema = z.object({
  query: z.string().min(1).max(600),
  spots: z.record(z.string(), z.number().positive()).optional(),
  useLlm: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = intentRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const intent = await parseForecastIntent(
    parsed.data.query,
    parsed.data.spots as Partial<Record<SupportedAsset, number>> | undefined,
    Boolean(parsed.data.useLlm),
  );

  return NextResponse.json(intent, { headers: { "Cache-Control": "no-store" } });
}
