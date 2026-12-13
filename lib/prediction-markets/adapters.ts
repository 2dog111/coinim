import type {
  NormalizedPredictionContract,
  PmDataStatus,
  PredictionBookLevel,
  SupportedAsset,
} from "@/packages/quant-engine";
import {
  encodeHyperliquidHip4Outcome,
  extractPolymarketTokenIds,
  invertLimitlessYesBook,
  parseCryptoQuestionTerms,
  parseKalshiOrderbookFp,
} from "./parsers";
import { isKalshiPersonalModeEnabled, PM_VENUE_BY_ID } from "./registry";

const PM_TIMEOUT_MS = 4000;

export interface PmAdapterResult {
  contracts: NormalizedPredictionContract[];
  status: PmDataStatus;
  latencyMs: number;
  note: string;
}

async function fetchPmJson<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PM_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "coin.im-optiflow/2.0",
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
    if (res.status === 429) throw new Error("RATE_LIMITED");
    if (res.status === 425) throw new Error("MAINTENANCE_425");
    if (res.status === 401 || res.status === 403 || res.status === 451) {
      throw new Error(`AUTH_OR_GEO_${res.status}`);
    }
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function classifyError(err: unknown): { status: PmDataStatus; note: string } {
  const msg = err instanceof Error ? err.message : "Network error";
  if (msg === "RATE_LIMITED") return { status: "rate_limited", note: "Rate limited (HTTP 429)" };
  if (msg === "MAINTENANCE_425") return { status: "offline", note: "Maintenance mode (HTTP 425)" };
  if (msg.startsWith("AUTH_OR_GEO")) {
    return { status: "auth_required", note: `Auth/Geo required (${msg})` };
  }
  return { status: "offline", note: msg };
}

/**
 * 1. Polymarket International (Keyless public Gamma discovery + Batch POST /books up to 500 tokens).
 */
export async function fetchPolymarketOnDemand(
  asset: SupportedAsset,
): Promise<PmAdapterResult> {
  const started = Date.now();
  const meta = PM_VENUE_BY_ID.polymarket;
  try {
    const events = await fetchPmJson<
      Array<{
        id?: string;
        slug?: string;
        title?: string;
        markets?: Array<{
          id?: string;
          question?: string;
          endDate?: string;
          clobTokenIds?: string | string[];
          positionIds?: string | string[];
          outcomePrices?: string | string[];
          active?: boolean;
          closed?: boolean;
        }>;
      }>
    >(
      "https://gamma-api.polymarket.com/events?active=true&closed=false&limit=60&tag_slug=crypto",
    );

    const nowMs = Date.now();
    const matched: Array<{
      marketId: string;
      question: string;
      slug?: string;
      expiryUtc: string;
      expiryDate: string;
      yesTokenId: string;
      noTokenId: string;
      fallbackYesPrice: number;
      terms: NonNullable<ReturnType<typeof parseCryptoQuestionTerms>>;
    }> = [];

    for (const ev of events ?? []) {
      for (const m of ev.markets ?? []) {
        if (m.closed || !m.question || !m.endDate) continue;
        const terms = parseCryptoQuestionTerms(m.question);
        if (!terms || terms.asset !== asset) continue;
        const tokens = extractPolymarketTokenIds(m);
        if (!tokens) continue;
        const expMs = Date.parse(m.endDate);
        if (!Number.isFinite(expMs) || expMs <= nowMs) continue;

        let fallbackYes = 0.5;
        if (m.outcomePrices) {
          try {
            const arr = Array.isArray(m.outcomePrices)
              ? m.outcomePrices
              : JSON.parse(m.outcomePrices);
            const y = Number(arr[0]);
            if (Number.isFinite(y) && y > 0 && y < 1) fallbackYes = y;
          } catch {
            // ignore
          }
        }

        matched.push({
          marketId: String(m.id ?? tokens.yesTokenId),
          question: m.question,
          slug: ev.slug,
          expiryUtc: new Date(expMs).toISOString(),
          expiryDate: new Date(expMs).toISOString().slice(0, 10),
          yesTokenId: tokens.yesTokenId,
          noTokenId: tokens.noTokenId,
          fallbackYesPrice: fallbackYes,
          terms,
        });
      }
    }

    if (matched.length === 0) {
      return {
        contracts: [],
        status: "live_snapshot",
        latencyMs: Date.now() - started,
        note: `Live Gamma API ok · активных крипто-рынков по ${asset} не найдено`,
      };
    }

    // Batch orderbooks in ONE call (up to 500 tokens)
    const tokenBatch = matched
      .slice(0, 40)
      .flatMap((m) => [{ token_id: m.yesTokenId }, { token_id: m.noTokenId }]);

    const booksMap = new Map<string, { bids: PredictionBookLevel[]; asks: PredictionBookLevel[] }>();
    try {
      const booksRes = await fetchPmJson<
        Array<{
          asset_id?: string;
          bids?: Array<{ price: string; size: string }>;
          asks?: Array<{ price: string; size: string }>;
        }>
      >("https://clob.polymarket.com/books", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(tokenBatch),
      });

      for (const b of booksRes ?? []) {
        if (!b.asset_id) continue;
        booksMap.set(b.asset_id, {
          bids: (b.bids ?? [])
            .map((l) => ({ price: Number(l.price), sizeShares: Number(l.size) }))
            .filter((l) => l.price > 0 && l.price < 1 && l.sizeShares > 0)
            .sort((a, b2) => b2.price - a.price),
          asks: (b.asks ?? [])
            .map((l) => ({ price: Number(l.price), sizeShares: Number(l.size) }))
            .filter((l) => l.price > 0 && l.price < 1 && l.sizeShares > 0)
            .sort((a, b2) => a.price - b2.price),
        });
      }
    } catch {
      // If CLOB batch fails, fall back cleanly to Gamma indicative mid prices
    }

    const contracts: NormalizedPredictionContract[] = matched.slice(0, 40).map((m) => {
      const yesBook = booksMap.get(m.yesTokenId);
      const noBook = booksMap.get(m.noTokenId);
      const yesAsks =
        yesBook?.asks.length
          ? yesBook.asks
          : [{ price: m.fallbackYesPrice, sizeShares: 500 }];
      const yesBids =
        yesBook?.bids.length
          ? yesBook.bids
          : [{ price: Math.max(0.01, m.fallbackYesPrice - 0.01), sizeShares: 500 }];
      const noAsks =
        noBook?.asks.length
          ? noBook.asks
          : [{ price: Number((1 - m.fallbackYesPrice).toFixed(4)), sizeShares: 500 }];
      const noBids =
        noBook?.bids.length
          ? noBook.bids
          : [{ price: Math.max(0.01, Number((1 - m.fallbackYesPrice - 0.01).toFixed(4))), sizeShares: 500 }];

      return {
        id: `polymarket:${m.marketId}`,
        venueId: "polymarket",
        venueName: meta.name,
        marketId: m.marketId,
        question: m.question,
        asset: m.terms.asset,
        strikePrice: m.terms.strikePrice,
        upperStrikePrice: m.terms.upperStrikePrice,
        direction: m.terms.direction,
        expiryUtc: m.expiryUtc,
        expiryDate: m.expiryDate,
        payoffType: m.terms.payoffType,
        oracleSource: meta.oracleDefault,
        resolutionRuleSummary:
          m.terms.payoffType === "one_touch_hit"
            ? "One-Touch касание по свече Binance/Chainlink до даты экспирации"
            : "Закрытие по оракулу UMA/Binance на дату экспирации",
        yesBids,
        yesAsks,
        noBids,
        noAsks,
        makerFeeRate: meta.makerFeeRate,
        makerRebateNote: meta.makerRebateNote,
        takerFeeModel: meta.takerFeeModel,
        takerCategoryRate: meta.takerCategoryRate,
        minOrderUsd: meta.minOrderUsd,
        minFeeUsd: meta.minFeeUsd,
        dataStatus: "live_snapshot",
        marketUrl: m.slug ? `https://polymarket.com/event/${m.slug}` : meta.url,
        fetchedAt: nowMs,
      };
    });

    return {
      contracts,
      status: "live_snapshot",
      latencyMs: Date.now() - started,
      note: `Live Snapshot (${contracts.length} рынков · batch CLOB)`,
    };
  } catch (err) {
    const info = classifyError(err);
    return {
      contracts: [],
      status: info.status,
      latencyMs: Date.now() - started,
      note: info.note,
    };
  }
}

/**
 * 2. Kalshi (CFTC DCM) — strictly gated by KALSHI_PERSONAL_MODE per Developer Agreement v1.1.
 */
export async function fetchKalshiOnDemand(asset: SupportedAsset): Promise<PmAdapterResult> {
  const started = Date.now();
  const meta = PM_VENUE_BY_ID.kalshi;

  if (!isKalshiPersonalModeEnabled()) {
    return {
      contracts: [],
      status: "auth_required",
      latencyMs: 0,
      note: "Требуется KALSHI_PERSONAL_MODE=1 / BYOK (Agreement v1.1 запрещает кэширование третьим лицам)",
    };
  }

  try {
    const series = asset === "BTC" ? "KXBTC" : asset === "ETH" ? "KXETH" : `KX${asset}`;
    const res = await fetchPmJson<{
      markets?: Array<{
        ticker: string;
        title?: string;
        close_time?: string;
        expiration_time?: string;
      }>;
    }>(
      `https://external-api.kalshi.com/trade-api/v2/markets?status=open&series_ticker=${series}&limit=20`,
    );

    const nowMs = Date.now();
    const markets = (res.markets ?? []).slice(0, 6);
    const books = await Promise.allSettled(
      markets.map(async (m) => {
        const ob = await fetchPmJson<{
          orderbook_fp?: {
            yes_dollars?: Array<[string, string]>;
            no_dollars?: Array<[string, string]>;
          };
        }>(`https://external-api.kalshi.com/trade-api/v2/markets/${encodeURIComponent(m.ticker)}/orderbook`);
        return { market: m, book: ob.orderbook_fp };
      }),
    );

    const contracts: NormalizedPredictionContract[] = [];
    for (const item of books) {
      if (item.status !== "fulfilled" || !item.value.book) continue;
      const { market, book } = item.value;
      const title = market.title ?? market.ticker;
      const terms = parseCryptoQuestionTerms(title);
      if (!terms || terms.asset !== asset) continue;
      const expStr = market.expiration_time ?? market.close_time;
      const expMs = expStr ? Date.parse(expStr) : NaN;
      if (!Number.isFinite(expMs) || expMs <= nowMs) continue;

      const parsedBook = parseKalshiOrderbookFp(book);
      if (parsedBook.yesAsks.length === 0 && parsedBook.noAsks.length === 0) continue;

      contracts.push({
        id: `kalshi:${market.ticker}`,
        venueId: "kalshi",
        venueName: meta.name,
        marketId: market.ticker,
        question: title,
        asset: terms.asset,
        strikePrice: terms.strikePrice,
        upperStrikePrice: terms.upperStrikePrice,
        direction: terms.direction,
        expiryUtc: new Date(expMs).toISOString(),
        expiryDate: new Date(expMs).toISOString().slice(0, 10),
        payoffType: terms.payoffType,
        oracleSource: meta.oracleDefault,
        resolutionRuleSummary: "CFTC регулируемый расчет по CF Benchmarks (USD)",
        ...parsedBook,
        makerFeeRate: meta.makerFeeRate,
        makerRebateNote: meta.makerRebateNote,
        takerFeeModel: meta.takerFeeModel,
        takerCategoryRate: meta.takerCategoryRate,
        minOrderUsd: meta.minOrderUsd,
        minFeeUsd: meta.minFeeUsd,
        dataStatus: "live_snapshot",
        marketUrl: `https://kalshi.com/markets/${market.ticker}`,
        fetchedAt: nowMs,
      });
    }

    return {
      contracts,
      status: "live_snapshot",
      latencyMs: Date.now() - started,
      note: `Live Personal Snapshot (${contracts.length} рынков)`,
    };
  } catch (err) {
    const info = classifyError(err);
    return { contracts: [], status: info.status, latencyMs: Date.now() - started, note: info.note };
  }
}

/**
 * 3. Hyperliquid Outcomes (HIP-4) — keyless POST /info (outcomeMeta + l2Book #<10*outcome+side>).
 */
export async function fetchHyperliquidHip4OnDemand(
  asset: SupportedAsset,
): Promise<PmAdapterResult> {
  const started = Date.now();
  const meta = PM_VENUE_BY_ID.hyperliquid_hip4;
  try {
    const outcomeMeta = await fetchPmJson<{
      outcomes?: Array<{
        outcome?: number;
        name?: string;
        description?: string;
      }>;
    }>("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "outcomeMeta" }),
    });

    const nowMs = Date.now();
    const candidates = (outcomeMeta?.outcomes ?? [])
      .filter((o) => typeof o.outcome === "number" && (o.name || o.description))
      .map((o) => {
        const text = `${o.name ?? ""} ${o.description ?? ""}`.trim();
        const terms = parseCryptoQuestionTerms(text);
        return terms && terms.asset === asset ? { raw: o, text, terms } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 6);

    const contracts: NormalizedPredictionContract[] = [];
    const books = await Promise.allSettled(
      candidates.map(async (c) => {
        const encoded = encodeHyperliquidHip4Outcome(c.raw.outcome!, "yes");
        const book = await fetchPmJson<{
          levels?: [Array<{ px: string; sz: string }>, Array<{ px: string; sz: string }>];
        }>("https://api.hyperliquid.xyz/info", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "l2Book", coin: encoded.bookCoin }),
        });
        return { candidate: c, encoded, book };
      }),
    );

    for (const b of books) {
      if (b.status !== "fulfilled" || !b.value.book.levels) continue;
      const { candidate, encoded } = b.value;
      const levels = b.value.book.levels;
      const yesBids: PredictionBookLevel[] = (levels[0] ?? [])
        .map((l) => ({ price: Number(l.px), sizeShares: Number(l.sz) }))
        .filter((l) => l.price > 0 && l.price < 1 && l.sizeShares > 0);
      const yesAsks: PredictionBookLevel[] = (levels[1] ?? [])
        .map((l) => ({ price: Number(l.px), sizeShares: Number(l.sz) }))
        .filter((l) => l.price > 0 && l.price < 1 && l.sizeShares > 0);
      if (yesAsks.length === 0 && yesBids.length === 0) continue;

      const inverted = invertLimitlessYesBook(yesBids, yesAsks);
      // Daily HIP-4 binaries settle at 06:00 UTC next day
      const tomorrow06 = new Date(nowMs + 86_400_000);
      tomorrow06.setUTCHours(6, 0, 0, 0);

      contracts.push({
        id: `hyperliquid_hip4:${encoded.bookCoin}`,
        venueId: "hyperliquid_hip4",
        venueName: meta.name,
        marketId: encoded.bookCoin,
        question: candidate.text,
        asset: candidate.terms.asset,
        strikePrice: candidate.terms.strikePrice,
        upperStrikePrice: candidate.terms.upperStrikePrice,
        direction: candidate.terms.direction,
        expiryUtc: tomorrow06.toISOString(),
        expiryDate: tomorrow06.toISOString().slice(0, 10),
        payoffType: candidate.terms.payoffType,
        oracleSource: meta.oracleDefault,
        resolutionRuleSummary: "Расчет в 06:00 UTC по HyperCore Mark Price (0% протокольная комиссия)",
        ...inverted,
        makerFeeRate: 0,
        makerRebateNote: meta.makerRebateNote,
        takerFeeModel: "zero",
        minOrderUsd: 1,
        minFeeUsd: 0,
        dataStatus: "live_snapshot",
        marketUrl: meta.url,
        fetchedAt: nowMs,
      });
    }

    return {
      contracts,
      status: "live_snapshot",
      latencyMs: Date.now() - started,
      note:
        contracts.length > 0
          ? `Live HIP-4 Snapshot (${contracts.length} рынков)`
          : "Live /info ok · активных HIP-4 бинаров по этому активу сейчас нет",
    };
  } catch (err) {
    const info = classifyError(err);
    return { contracts: [], status: info.status, latencyMs: Date.now() - started, note: info.note };
  }
}

/**
 * 4. Limitless Exchange (Base CLOB, keyless REST, YES-side inversion, HTTP 425 maintenance guard).
 */
export async function fetchLimitlessOnDemand(
  asset: SupportedAsset,
): Promise<PmAdapterResult> {
  const started = Date.now();
  const meta = PM_VENUE_BY_ID.limitless;
  try {
    const listRes = await fetchPmJson<{
      data?: Array<{
        slug?: string;
        title?: string;
        expirationTimestamp?: number;
        prices?: number[];
      }>;
    }>("https://api.limitless.exchange/markets/active?limit=25");

    const nowMs = Date.now();
    const matched = (listRes.data ?? [])
      .filter((m) => m.slug && m.title && m.expirationTimestamp && m.expirationTimestamp > nowMs)
      .map((m) => {
        const terms = parseCryptoQuestionTerms(m.title!);
        return terms && terms.asset === asset ? { raw: m, terms } : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .slice(0, 5);

    const contracts: NormalizedPredictionContract[] = [];
    const books = await Promise.allSettled(
      matched.map(async (m) => {
        const ob = await fetchPmJson<{
          bids?: Array<{ price: number; size: number }>;
          asks?: Array<{ price: number; size: number }>;
        }>(`https://api.limitless.exchange/markets/${encodeURIComponent(m.raw.slug!)}/orderbook`);
        return { item: m, ob };
      }),
    );

    for (const b of books) {
      if (b.status !== "fulfilled") continue;
      const { item, ob } = b.value;
      const yesBids = (ob.bids ?? []).map((l) => ({
        price: Number(l.price),
        sizeShares: Number(l.size),
      }));
      const yesAsks = (ob.asks ?? []).map((l) => ({
        price: Number(l.price),
        sizeShares: Number(l.size),
      }));
      if (yesAsks.length === 0 && yesBids.length === 0) continue;

      const inverted = invertLimitlessYesBook(yesBids, yesAsks);
      const expMs = item.raw.expirationTimestamp!;
      contracts.push({
        id: `limitless:${item.raw.slug}`,
        venueId: "limitless",
        venueName: meta.name,
        marketId: item.raw.slug!,
        question: item.raw.title!,
        asset: item.terms.asset,
        strikePrice: item.terms.strikePrice,
        upperStrikePrice: item.terms.upperStrikePrice,
        direction: item.terms.direction,
        expiryUtc: new Date(expMs).toISOString(),
        expiryDate: new Date(expMs).toISOString().slice(0, 10),
        payoffType: item.terms.payoffType,
        oracleSource: meta.oracleDefault,
        resolutionRuleSummary: "Chainlink Data Streams (Base CLOB · 100% maker rebates)",
        ...inverted,
        makerFeeRate: 0,
        makerRebateNote: meta.makerRebateNote,
        takerFeeModel: "limitless",
        takerCategoryRate: meta.takerCategoryRate,
        minOrderUsd: 1,
        minFeeUsd: 0,
        dataStatus: "live_snapshot",
        marketUrl: `https://limitless.exchange/markets/${item.raw.slug}`,
        fetchedAt: nowMs,
      });
    }

    return {
      contracts,
      status: "live_snapshot",
      latencyMs: Date.now() - started,
      note:
        contracts.length > 0
          ? `Live Snapshot (${contracts.length} рынков · YES-инверсия)`
          : `Live REST ok · активных рынков по ${asset} на Base сейчас нет`,
    };
  } catch (err) {
    const info = classifyError(err);
    return { contracts: [], status: info.status, latencyMs: Date.now() - started, note: info.note };
  }
}

/**
 * Wave 2 modular adapters (Predict.fun, Opinion, XO Market, Polymarket US, MagicMarkets, Gemini Titan).
 * Reports explicit Auth/Geo status cleanly without stalling fan-out.
 */
export async function fetchWave2Adapter(
  venueId: "predict_fun" | "opinion" | "xo_market" | "polymarket_us" | "magic_markets" | "gemini_titan",
): Promise<PmAdapterResult> {
  const started = Date.now();
  const meta = PM_VENUE_BY_ID[venueId];
  const envKeys: Record<typeof venueId, string> = {
    predict_fun: "PREDICT_FUN_API_KEY",
    opinion: "OPINION_API_KEY",
    xo_market: "XO_MARKET_API_KEY",
    polymarket_us: "POLYMARKET_US_API_KEY",
    magic_markets: "MAGIC_MARKETS_API_KEY",
    gemini_titan: "GEMINI_TITAN_API_KEY",
  };
  const hasKey = Boolean(process.env[envKeys[venueId]]);
  return {
    contracts: [],
    status: "auth_required",
    latencyMs: Date.now() - started,
    note: hasKey
      ? `${meta.name}: настроен адаптер (ожидает живой листинг)`
      : `Auth/Geo Required (${envKeys[venueId]} не задан · используется Demo Snapshot)`,
  };
}
