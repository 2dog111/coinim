import type { ForecastIntent, SupportedAsset } from "./types";

const MS_PER_DAY = 86_400_000;

export const DEFAULT_REFERENCE_SPOTS: Record<SupportedAsset, number> = {
  BTC: 47750,
  ETH: 1465,
  SOL: 128,
  XRP: 1.85,
  HYPE: 24.5,
  BNB: 590,
  DOGE: 0.24,
  AVAX: 26,
  TRX: 0.22,
};

const ASSET_PATTERNS: Array<{ asset: SupportedAsset; regex: RegExp }> = [
  { asset: "BTC", regex: /(?<![\p{L}\p{N}])(btc|bitcoin|бтс|биткоин[\p{L}]*|биткойн[\p{L}]*|биток[\p{L}]*|битк[\p{L}]*)(?![\p{L}\p{N}])/iu },
  { asset: "ETH", regex: /(?<![\p{L}\p{N}])(eth|ethereum|эфириум[\p{L}]*|эфир[\p{L}]*)(?![\p{L}\p{N}])/iu },
  { asset: "SOL", regex: /(?<![\p{L}\p{N}])(sol|solana|солан[\p{L}]*)(?![\p{L}\p{N}])/iu },
  { asset: "XRP", regex: /(?<![\p{L}\p{N}])(xrp|ripple|рипл[\p{L}]*)(?![\p{L}\p{N}])/iu },
  { asset: "HYPE", regex: /(?<![\p{L}\p{N}])(hype|hyperliquid|хайп[\p{L}]*)(?![\p{L}\p{N}])/iu },
  { asset: "BNB", regex: /(?<![\p{L}\p{N}])(bnb|бинанс\s*коин)(?![\p{L}\p{N}])/iu },
  { asset: "DOGE", regex: /(?<![\p{L}\p{N}])(doge|dogecoin|доги[\p{L}]*|догкоин[\p{L}]*)(?![\p{L}\p{N}])/iu },
  { asset: "AVAX", regex: /(?<![\p{L}\p{N}])(avax|avalanche|авакс[\p{L}]*)(?![\p{L}\p{N}])/iu },
  { asset: "TRX", regex: /(?<![\p{L}\p{N}])(trx|tron|трон[\p{L}]*)(?![\p{L}\p{N}])/iu },
];

function parseNumericToken(raw: string): number | null {
  const normalized = raw.replace(/\s+/g, "").replace(/,/g, ".").replace(/k$/i, "");
  const multiplier = /k$/i.test(raw.trim()) ? 1000 : 1;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed * multiplier;
}

function addUtcDays(nowMs: number, days: number): string {
  const target = new Date(nowMs + Math.round(days) * MS_PER_DAY);
  return target.toISOString().slice(0, 10);
}

export function parseForecastDeterministic(
  rawQuery: string,
  spotOverrides?: Partial<Record<SupportedAsset, number>>,
  nowMs = Date.now(),
): ForecastIntent {
  const text = rawQuery.trim();
  const spots: Record<SupportedAsset, number> = {
    ...DEFAULT_REFERENCE_SPOTS,
    ...spotOverrides,
  };

  // 1. Asset detection
  let asset: SupportedAsset = "ETH";
  for (const entry of ASSET_PATTERNS) {
    if (entry.regex.test(text)) {
      asset = entry.asset;
      break;
    }
  }
  const currentSpot = spots[asset] ?? DEFAULT_REFERENCE_SPOTS[asset];

  // 2. Horizon days detection
  let horizonDays = 80;
  const daysMatch =
    text.match(/(?:через|за|in|within|over|на)\s*(\d{1,3})\s*(?:дн(?:ей|я|\.)?|day(?:s)?|d(?![\p{L}]))/iu) ??
    text.match(/(\d{1,3})\s*(?:дн(?:ей|я|\.)?|day(?:s)?)(?![\p{L}])/iu);
  const weeksMatch = text.match(/(?:через|за|in|на)?\s*(\d{1,2})\s*(?:недел[\p{L}]*|week(?:s)?|w(?![\p{L}]))/iu);
  const monthsMatch = text.match(/(?:через|за|in|на)?\s*(\d{1,2})?\s*(?:месяц[\p{L}]*|мес\.?|month(?:s)?)(?![\p{L}])/iu);
  const isoDateMatch = text.match(/\b(202\d-\d{2}-\d{2})\b/);

  if (daysMatch) {
    horizonDays = Math.min(365, Math.max(1, Number(daysMatch[1])));
  } else if (weeksMatch) {
    horizonDays = Math.min(365, Math.max(1, Number(weeksMatch[1]) * 7));
  } else if (monthsMatch) {
    const count = monthsMatch[1] ? Number(monthsMatch[1]) : 1;
    horizonDays = Math.min(365, Math.max(7, count * 30));
  } else if (/квартал|quarter/i.test(text)) {
    horizonDays = 90;
  } else if (isoDateMatch) {
    const parsedDate = Date.parse(`${isoDateMatch[1]}T08:00:00Z`);
    if (Number.isFinite(parsedDate)) {
      horizonDays = Math.min(365, Math.max(1, Math.round((parsedDate - nowMs) / MS_PER_DAY)));
    }
  }

  // 3. Budget detection
  let budgetUsd = 500;
  const explicitBudgetMatch =
    text.match(/(?:бюджет|budget|на\s+сумму|потратить|spend|риск)\s*[:=]?\s*\$?\s*(\d[\d\s.,]*k?)\s*(?:\$|доллар\w*|usd[tc]?)?/i) ??
    text.match(/\(\s*\$\s*(\d[\d\s.,]*k?)\s*\)/i);

  if (explicitBudgetMatch) {
    const val = parseNumericToken(explicitBudgetMatch[1]);
    if (val !== null) budgetUsd = Math.max(25, Math.min(1_000_000, val));
  }

  // Detect hedge intent (e.g., "Защитить 1 ETH от падения")
  const isHedgeIntent = /(?:защит\w*|хедж\w*|страхов\w*|hedge|protect)/i.test(text);
  const hedgeQtyMatch = text.match(/(?:защит\w*|хедж\w*|protect|hedge)\s+(\d+(?:[.,]\d+)?)\s*(?:eth|btc|sol|xrp|hype|эфир\w*|битк\w*)/i);
  if (isHedgeIntent && !explicitBudgetMatch) {
    const qty = hedgeQtyMatch ? Number(hedgeQtyMatch[1].replace(",", ".")) : 1;
    const notional = (Number.isFinite(qty) && qty > 0 ? qty : 1) * currentSpot;
    budgetUsd = Math.max(100, Math.round(notional * 0.08));
  }

  // 4. Target price detection (explicit target or percentage move)
  let targetPrice: number | null = null;
  const pctMatch = text.match(/([+-]?\s*\d{1,3}(?:[.,]\d+)?)\s*%/);
  const explicitTargetMatch =
    text.match(/(?:будет\s+стоить|стоить|цель|target|до|to|→|->|=|упадет\s+до|вырастет\s+до|hits?|reaches?)\s*\$?\s*(\d[\d\s.,]*k?)\s*(?:\$|доллар\w*|usd[tc]?)?/i);

  const bearishWords = /(?:паден\w*|упад\w*|обвал\w*|сниж\w*|шорт\w*|put|пут|down|drop|crash|bear|защит\w*|хедж\w*|protect)/i.test(
    text,
  );
  const bullishWords = /(?:рост\w*|выраст\w*|взлет\w*|ралли|лонг\w*|call|колл|up|rally|bull|pump|moon)/i.test(
    text,
  );

  if (explicitTargetMatch) {
    const parsed = parseNumericToken(explicitTargetMatch[1]);
    if (parsed !== null) {
      targetPrice = parsed;
    }
  } else if (pctMatch) {
    const rawPct = Number(pctMatch[1].replace(/\s+/g, "").replace(",", "."));
    if (Number.isFinite(rawPct)) {
      let signedPct = rawPct;
      if (rawPct > 0 && bearishWords && !bullishWords && !pctMatch[1].includes("+")) {
        signedPct = -rawPct;
      }
      targetPrice = Math.max(currentSpot * 0.05, Number((currentSpot * (1 + signedPct / 100)).toFixed(2)));
    }
  }

  if (targetPrice === null) {
    // Fallback: look for any standalone price token not equal to budget or horizon
    const dollarMatches = [...text.matchAll(/\$\s*(\d[\d\s.,]*k?)|(\d[\d\s.,]*k?)\s*(?:\$|доллар\w*|usd)/gi)];
    for (const m of dollarMatches) {
      const candidate = parseNumericToken(m[1] ?? m[2] ?? "");
      if (candidate !== null && Math.abs(candidate - budgetUsd) > 1e-6 && candidate !== horizonDays) {
        targetPrice = candidate;
        break;
      }
    }
  }

  if (targetPrice === null) {
    if (isHedgeIntent || bearishWords) {
      targetPrice = Number((currentSpot * 0.75).toFixed(2));
    } else if (bullishWords) {
      targetPrice = Number((currentSpot * 1.25).toFixed(2));
    } else {
      targetPrice = Number((currentSpot * 0.65).toFixed(2));
    }
  }

  // 5. Settlement preference
  let settlementPreference: ForecastIntent["settlementPreference"] = "any";
  if (/\b(usdt|usdc|стейбл\w*|stable\w*|линейн\w*|linear)\b/i.test(text)) {
    settlementPreference = "stablecoin";
  } else if (/\b(инверс\w*|inverse|в\s+монете|coin-margined)\b/i.test(text)) {
    settlementPreference = "coin";
  }

  // 6. Direction
  let direction: ForecastIntent["direction"] =
    targetPrice < currentSpot ? "bearish" : targetPrice > currentSpot ? "bullish" : "volatile";
  if (Math.abs(targetPrice - currentSpot) / currentSpot < 0.01) {
    direction = bearishWords ? "bearish" : bullishWords ? "bullish" : "volatile";
  }

  const targetDate = addUtcDays(nowMs, horizonDays);

  return {
    rawQuery: text || "Эфириум через 80 дней будет стоить 900 долларов, бюджет 500$",
    asset,
    currentSpot,
    targetPrice,
    targetDate,
    horizonDays,
    direction,
    budgetUsd,
    settlementPreference,
    riskProfile: "balanced",
    parseSource: "deterministic",
    isHedgeIntent,
  };
}
