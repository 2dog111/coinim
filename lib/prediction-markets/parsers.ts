import Decimal from "decimal.js";
import type {
  PayoffType,
  PredictionBookLevel,
  SupportedAsset,
} from "@/packages/quant-engine";

function complementProb(price: number): number {
  return new Decimal(1).minus(new Decimal(price)).toDecimalPlaces(4).toNumber();
}

/**
 * Pure parser for Kalshi v2 orderbook_fp (decimal dollar strings, BIDS ONLY).
 * Derives YES asks strictly as 1.00 - noBid and NO asks as 1.00 - yesBid.
 */
export function parseKalshiOrderbookFp(orderbookFp: {
  yes_dollars?: Array<[string | number, string | number]>;
  no_dollars?: Array<[string | number, string | number]>;
}): {
  yesBids: PredictionBookLevel[];
  yesAsks: PredictionBookLevel[];
  noBids: PredictionBookLevel[];
  noAsks: PredictionBookLevel[];
} {
  const parseSide = (raw: Array<[string | number, string | number]> = []): PredictionBookLevel[] =>
    raw
      .map(([p, s]) => ({ price: Number(p), sizeShares: Number(s) }))
      .filter((l) => Number.isFinite(l.price) && l.price > 0 && l.price < 1 && Number.isFinite(l.sizeShares) && l.sizeShares > 0)
      .sort((a, b) => b.price - a.price);

  const yesBids = parseSide(orderbookFp.yes_dollars);
  const noBids = parseSide(orderbookFp.no_dollars);

  // Kalshi returns BIDS ONLY: Best YES Ask = 1 - Best NO Bid (exact Decimal arithmetic)
  const yesAsks: PredictionBookLevel[] = noBids
    .map((lvl) => ({
      price: complementProb(lvl.price),
      sizeShares: lvl.sizeShares,
    }))
    .filter((l) => l.price > 0 && l.price < 1)
    .sort((a, b) => a.price - b.price);

  const noAsks: PredictionBookLevel[] = yesBids
    .map((lvl) => ({
      price: complementProb(lvl.price),
      sizeShares: lvl.sizeShares,
    }))
    .filter((l) => l.price > 0 && l.price < 1)
    .sort((a, b) => a.price - b.price);

  return { yesBids, yesAsks, noBids, noAsks };
}

/**
 * Pure encoder for Hyperliquid Outcomes (HIP-4):
 * encoding = 10 * outcome + side (side: 0 = YES, 1 = NO).
 * Orderbook coin uses `#<encoding>`, balance coin uses `+<encoding>`.
 */
export function encodeHyperliquidHip4Outcome(
  outcomeId: number,
  side: "yes" | "no",
): {
  encoding: number;
  bookCoin: string;
  balanceCoin: string;
} {
  const sideBit = side === "yes" ? 0 : 1;
  const encoding = 10 * outcomeId + sideBit;
  return {
    encoding,
    bookCoin: `#${encoding}`,
    balanceCoin: `+${encoding}`,
  };
}

/**
 * Pure inverter for Limitless Exchange (returns YES side only).
 * Derives NO asks from YES bids (1 - yesBid) and NO bids from YES asks (1 - yesAsk).
 */
export function invertLimitlessYesBook(
  yesBids: PredictionBookLevel[],
  yesAsks: PredictionBookLevel[],
): {
  yesBids: PredictionBookLevel[];
  yesAsks: PredictionBookLevel[];
  noBids: PredictionBookLevel[];
  noAsks: PredictionBookLevel[];
} {
  const normYesBids = [...yesBids]
    .filter((l) => l.price > 0 && l.price < 1 && l.sizeShares > 0)
    .sort((a, b) => b.price - a.price);
  const normYesAsks = [...yesAsks]
    .filter((l) => l.price > 0 && l.price < 1 && l.sizeShares > 0)
    .sort((a, b) => a.price - b.price);

  const noAsks = normYesBids
    .map((b) => ({ price: complementProb(b.price), sizeShares: b.sizeShares }))
    .filter((l) => l.price > 0 && l.price < 1)
    .sort((a, b) => a.price - b.price);

  const noBids = normYesAsks
    .map((a) => ({ price: complementProb(a.price), sizeShares: a.sizeShares }))
    .filter((l) => l.price > 0 && l.price < 1)
    .sort((a, b) => b.price - a.price);

  return { yesBids: normYesBids, yesAsks: normYesAsks, noBids, noAsks };
}

/**
 * Extracts YES/NO token IDs from Polymarket market payloads (supports both v1 clobTokenIds and v2 positionIds).
 */
export function extractPolymarketTokenIds(market: {
  clobTokenIds?: string | string[];
  positionIds?: string | string[];
}): { yesTokenId: string; noTokenId: string; protocolVersion: "v1" | "v2" } | null {
  const parseArr = (raw: string | string[] | undefined): string[] => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.map(String);
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  };

  const v2 = parseArr(market.positionIds);
  if (v2.length >= 2) {
    return { yesTokenId: v2[0], noTokenId: v2[1], protocolVersion: "v2" };
  }
  const v1 = parseArr(market.clobTokenIds);
  if (v1.length >= 2) {
    return { yesTokenId: v1[0], noTokenId: v1[1], protocolVersion: "v1" };
  }
  return null;
}

const ASSET_MATCHERS: Array<{ asset: SupportedAsset; regex: RegExp }> = [
  { asset: "ETH", regex: /\b(eth|ethereum)\b/i },
  { asset: "BTC", regex: /\b(btc|bitcoin)\b/i },
  { asset: "SOL", regex: /\b(sol|solana)\b/i },
  { asset: "XRP", regex: /\b(xrp|ripple)\b/i },
  { asset: "HYPE", regex: /\b(hype|hyperliquid)\b/i },
  { asset: "BNB", regex: /\b(bnb)\b/i },
  { asset: "DOGE", regex: /\b(doge|dogecoin)\b/i },
  { asset: "AVAX", regex: /\b(avax|avalanche)\b/i },
  { asset: "TRX", regex: /\b(trx|tron)\b/i },
];

/**
 * Parses a natural-language prediction market question into structured crypto strike/payoff terms.
 */
export function parseCryptoQuestionTerms(
  question: string,
): {
  asset: SupportedAsset;
  strikePrice: number;
  upperStrikePrice?: number;
  direction: "below" | "above" | "range";
  payoffType: PayoffType;
} | null {
  let asset: SupportedAsset | null = null;
  for (const m of ASSET_MATCHERS) {
    if (m.regex.test(question)) {
      asset = m.asset;
      break;
    }
  }
  if (!asset) return null;

  // Range pattern: "between $1,150 and $1,800"
  const rangeMatch = question.match(
    /between\s+\$?([\d,]+(?:\.\d+)?)\s*(?:and|to|-|–)\s*\$?([\d,]+(?:\.\d+)?)/i,
  );
  if (rangeMatch) {
    const low = Number(rangeMatch[1].replace(/,/g, ""));
    const high = Number(rangeMatch[2].replace(/,/g, ""));
    if (Number.isFinite(low) && Number.isFinite(high) && high > low) {
      return {
        asset,
        strikePrice: low,
        upperStrikePrice: high,
        direction: "range",
        payoffType: "range_bucket",
      };
    }
  }

  const priceMatch = question.match(/\$\s*([\d,]+(?:\.\d+)?)(k)?/i);
  if (!priceMatch) return null;
  let strikePrice = Number(priceMatch[1].replace(/,/g, ""));
  if (priceMatch[2]?.toLowerCase() === "k") strikePrice *= 1000;
  if (!Number.isFinite(strikePrice) || strikePrice <= 0) return null;

  const isOneTouch = /\b(hit|touch|reach|dip\s+to|drop\s+to|fall\s+to|climb\s+to|before|by\s+any\s+time)\b/i.test(
    question,
  );
  const isExplicitClose = /\b(close|settle|finish|end)\b/i.test(question);
  const isBelow =
    /(<=|≤|<)/.test(question) ||
    /\b(below|under|dip|drop|fall|less\s+than|at\s+or\s+below|lower)\b/i.test(question);
  const isAbove =
    /(>=|≥|>)/.test(question) ||
    /\b(above|over|exceed|higher|at\s+or\s+above|more\s+than)\b/i.test(question);

  const direction: "below" | "above" =
    isBelow && !isAbove ? "below" : isAbove && !isBelow ? "above" : isBelow ? "below" : "above";

  const payoffType: PayoffType =
    isOneTouch && !isExplicitClose ? "one_touch_hit" : "european_close";

  return {
    asset,
    strikePrice,
    direction,
    payoffType,
  };
}
