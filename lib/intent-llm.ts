import { z } from "zod";
import {
  DEFAULT_REFERENCE_SPOTS,
  parseForecastDeterministic,
  type ForecastIntent,
  type SupportedAsset,
} from "@/packages/quant-engine";

const llmIntentSchema = z.object({
  asset: z.enum(["BTC", "ETH", "SOL", "XRP", "HYPE", "BNB", "DOGE", "AVAX", "TRX"]),
  targetPrice: z.number().positive(),
  horizonDays: z.number().int().min(1).max(365),
  direction: z.enum(["bearish", "bullish", "volatile"]),
  budgetUsd: z.number().min(25).max(1_000_000),
  settlementPreference: z.enum(["any", "stablecoin", "coin"]),
  riskProfile: z.enum(["max_roi", "balanced", "high_prob"]),
});

/**
 * Parses natural-language user forecast into structured ForecastIntent.
 * Always runs deterministic parser first (<1ms); optionally refines via configured
 * OpenAI-compatible Gemini endpoint ONLY for JSON extraction (zero financial math by LLM).
 */
export async function parseForecastIntent(
  rawQuery: string,
  spotOverrides?: Partial<Record<SupportedAsset, number>>,
  useLlm = false,
): Promise<ForecastIntent> {
  const baseline = parseForecastDeterministic(rawQuery, spotOverrides);

  if (
    !useLlm ||
    !process.env.LLM_API_KEY ||
    !process.env.LLM_BASE_URL ||
    !process.env.LLM_MODEL
  ) {
    return baseline;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const baseUrl = process.env.LLM_BASE_URL.replace(/\/$/, "");
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (process.env.LLM_AUTH_MODE === "google-key") {
      headers["x-goog-api-key"] = process.env.LLM_API_KEY;
    } else {
      headers.Authorization = `Bearer ${process.env.LLM_API_KEY}`;
    }

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: process.env.LLM_MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "Extract ONLY a JSON ForecastIntent from the user's crypto price forecast. Never compute option prices, ROI, or Greeks. Return JSON with keys: asset (BTC|ETH|SOL|XRP|HYPE|BNB|DOGE|AVAX|TRX), targetPrice (number), horizonDays (int 1..365), direction (bearish|bullish|volatile), budgetUsd (number), settlementPreference (any|stablecoin|coin), riskProfile (max_roi|balanced|high_prob).",
          },
          {
            role: "user",
            content: `Current spot for ${baseline.asset} is $${baseline.currentSpot}. User text: ${rawQuery}`,
          },
        ],
      }),
    });

    if (!res.ok) return baseline;
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) return baseline;

    const cleaned = content
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "");
    const parsed = llmIntentSchema.safeParse(JSON.parse(cleaned));
    if (!parsed.success) return baseline;

    const targetDate = new Date(
      Date.now() + parsed.data.horizonDays * 86_400_000,
    )
      .toISOString()
      .slice(0, 10);

    const resolvedSpot =
      spotOverrides?.[parsed.data.asset] ??
      (parsed.data.asset === baseline.asset
        ? baseline.currentSpot
        : DEFAULT_REFERENCE_SPOTS[parsed.data.asset]);

    return {
      ...baseline,
      ...parsed.data,
      currentSpot: resolvedSpot,
      targetDate,
      parseSource: "llm",
    };
  } catch {
    return baseline;
  } finally {
    clearTimeout(timer);
  }
}
