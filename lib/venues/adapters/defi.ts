import type {
  NormalizedOptionContract,
  OptionType,
  OrderBookLevel,
  SupportedAsset,
} from "@/packages/quant-engine";
import { VENUE_BY_ID } from "../registry";
import type { AdapterFetchResult } from "./cex";

const FETCH_TIMEOUT_MS = 4500;

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "coin.im-optiflow/1.0",
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function parseNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * No-arbitrage upper bound guard: a European Call cannot exceed spot,
 * and a European Put cannot exceed its strike. Filters stub asks on DeFi/alt books.
 */
function sanitizeOptionUsdPrice(
  priceUsd: number | null,
  optionType: OptionType,
  strike: number,
  spotUsd: number,
): number | null {
  if (priceUsd === null || !Number.isFinite(priceUsd) || priceUsd <= 0) return null;
  const maxPayoffUsd = optionType === "put" ? strike : spotUsd;
  if (maxPayoffUsd > 0 && priceUsd > maxPayoffUsd * 1.02) return null;
  return priceUsd;
}

function depthFromTop(askUsd: number, topSize: number): OrderBookLevel[] {
  const q = Math.max(0.5, topSize);
  return [
    { priceUsd: askUsd, priceNative: askUsd, sizeContracts: q },
    { priceUsd: Number((askUsd * 1.018).toFixed(4)), priceNative: Number((askUsd * 1.018).toFixed(4)), sizeContracts: Number((q * 1.6).toFixed(3)) },
    { priceUsd: Number((askUsd * 1.04).toFixed(4)), priceNative: Number((askUsd * 1.04).toFixed(4)), sizeContracts: Number((q * 2.5).toFixed(3)) },
  ];
}

function upcomingOptionExpiryDates(nowMs: number): string[] {
  const dates = new Set<string>();
  const now = new Date(nowMs);
  // Last Friday of current month and next 4 months (standard monthly/quarterly crypto expiries)
  for (let offset = 0; offset <= 4; offset++) {
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + offset;
    const lastDay = new Date(Date.UTC(year, month + 1, 0));
    while (lastDay.getUTCDay() !== 5) {
      lastDay.setUTCDate(lastDay.getUTCDate() - 1);
    }
    if (lastDay.getTime() > nowMs) {
      dates.add(lastDay.toISOString().slice(0, 10).replace(/-/g, ""));
    }
  }
  return [...dates].slice(0, 4);
}

/**
 * 5. Derive V3 (ex-Lyra) public REST connector (https://api.derive.xyz/v3/public/get_tickers).
 */
export async function fetchDeriveContracts(asset: SupportedAsset): Promise<AdapterFetchResult> {
  const started = Date.now();
  const meta = VENUE_BY_ID.derive;
  if (!meta.supportedAssets.includes(asset)) {
    return { contracts: [], spotUsd: null, latencyMs: Date.now() - started };
  }

  type DeriveTickerRow = {
    I?: string;
    b?: string;
    B?: string;
    a?: string;
    A?: string;
    M?: string;
    option_pricing?: {
      i?: string;
      d?: string;
      g?: string;
      t?: string;
      v?: string;
    };
    stats?: { oi?: string; v?: string };
  };

  try {
    const nowMs = Date.now();
    const expiries = upcomingOptionExpiryDates(nowMs);
    const responses = await Promise.allSettled(
      expiries.map((expiry_date) =>
        fetchJson<{ result?: { tickers?: Record<string, DeriveTickerRow> } }>(
          "https://api.derive.xyz/v3/public/get_tickers",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              instrument_type: "option",
              currency: asset,
              expiry_date,
            }),
          },
        ),
      ),
    );

    const tickers: Record<string, DeriveTickerRow> = {};
    for (const r of responses) {
      if (r.status === "fulfilled" && r.value.result?.tickers) {
        Object.assign(tickers, r.value.result.tickers);
      }
    }
    let spotUsd: number | null = null;
    const contracts: NormalizedOptionContract[] = [];

    for (const [symbol, row] of Object.entries(tickers)) {
      // Example: ETH-20270326-1100-P
      const parts = symbol.split("-");
      if (parts.length !== 4) continue;
      const yyyymmdd = parts[1];
      if (!/^\d{8}$/.test(yyyymmdd)) continue;
      const expiryDate = `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
      const expiryTimestampMs = Date.parse(`${expiryDate}T08:00:00Z`);
      if (!Number.isFinite(expiryTimestampMs) || expiryTimestampMs <= nowMs) continue;

      const strike = parseNum(parts[2]);
      const optionType: OptionType | null =
        parts[3] === "P" ? "put" : parts[3] === "C" ? "call" : null;
      if (!strike || !optionType) continue;

      const idx = parseNum(row.I);
      if (idx && idx > 0) spotUsd = idx;
      const refSpot = idx ?? spotUsd ?? 0;

      const ask = sanitizeOptionUsdPrice(parseNum(row.a), optionType, strike, refSpot);
      const bid = sanitizeOptionUsdPrice(parseNum(row.b), optionType, strike, refSpot);
      const mark = sanitizeOptionUsdPrice(parseNum(row.M), optionType, strike, refSpot);
      const effectiveAsk = ask ?? mark;
      if (!effectiveAsk || effectiveAsk <= 0) continue;

      const askAmt = parseNum(row.A) ?? 5;
      const oi = parseNum(row.stats?.oi);

      contracts.push({
        id: `derive:${symbol}`,
        venueId: "derive",
        venueName: meta.name,
        venueType: "DeFi",
        symbol,
        asset,
        optionType,
        strike,
        expiryDate,
        expiryTimestampMs,
        settlementType: "linear",
        settlementCurrency: "USDC",
        marginStyle: "upfront_premium",
        executionMode: "clob",
        spotIndexUsd: idx ?? spotUsd ?? 0,
        bestBidUsd: bid && bid > 0 ? bid : null,
        bestAskUsd: effectiveAsk,
        markPriceUsd: mark,
        markIv: parseNum(row.option_pricing?.i),
        greeks: {
          delta: parseNum(row.option_pricing?.d),
          gamma: parseNum(row.option_pricing?.g),
          theta: parseNum(row.option_pricing?.t),
          vega: parseNum(row.option_pricing?.v),
        },
        openInterestUsd: oi && idx ? oi * idx : null,
        volume24hUsd: parseNum(row.stats?.v),
        asks: depthFromTop(effectiveAsk, askAmt),
        bids: bid && bid > 0 ? [{ priceUsd: bid, priceNative: bid, sizeContracts: parseNum(row.B) ?? 5 }] : [],
        minLotUnderlying: asset === "BTC" ? 0.01 : 0.1,
        feeSchedule: meta.feeSchedule,
        dataStatus: "live",
        venueUrl: meta.url,
        updatedAtMs: nowMs,
      });
    }

    return { contracts, spotUsd, latencyMs: Date.now() - started };
  } catch (error) {
    return {
      contracts: [],
      spotUsd: null,
      latencyMs: Date.now() - started,
      errorReason: error instanceof Error ? error.message : "Derive V3 request failed",
    };
  }
}

/**
 * 7. Paradex public REST polling fallback (Starknet Appchain; public WS uses SBE).
 */
export async function fetchParadexContracts(asset: SupportedAsset): Promise<AdapterFetchResult> {
  const started = Date.now();
  const meta = VENUE_BY_ID.paradex;
  if (!meta.supportedAssets.includes(asset)) {
    return { contracts: [], spotUsd: null, latencyMs: Date.now() - started };
  }

  try {
    const res = await fetchJson<{
      results?: Array<{
        symbol: string;
        underlying_price?: string;
        ask?: string;
        bid?: string;
        mark_price?: string;
        mark_iv?: string;
        open_interest?: string;
        volume_24h?: string;
        greeks?: { delta?: string; gamma?: string; theta?: string; vega?: string };
      }>;
    }>("https://api.prod.paradex.trade/v1/markets/summary?market=ALL");

    const nowMs = Date.now();
    let spotUsd: number | null = null;
    const contracts: NormalizedOptionContract[] = [];

    for (const row of res.results ?? []) {
      if (!row.symbol.startsWith(`${asset}-USD-`)) continue;
      // Example: ETH-USD-20270326-1100-P
      const parts = row.symbol.split("-");
      if (parts.length < 5) continue;
      const rawDate = parts[2];
      let expiryDate: string | null = null;
      if (/^\d{8}$/.test(rawDate)) {
        expiryDate = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
      }
      if (!expiryDate) continue;
      const expiryTimestampMs = Date.parse(`${expiryDate}T08:00:00Z`);
      if (!Number.isFinite(expiryTimestampMs) || expiryTimestampMs <= nowMs) continue;

      const strike = parseNum(parts[3]);
      const optionType: OptionType | null =
        parts[4] === "P" ? "put" : parts[4] === "C" ? "call" : null;
      if (!strike || !optionType) continue;

      const idx = parseNum(row.underlying_price);
      if (idx && idx > 0) spotUsd = idx;
      const refSpot = idx ?? spotUsd ?? 0;
      const ask = sanitizeOptionUsdPrice(parseNum(row.ask), optionType, strike, refSpot);
      const bid = sanitizeOptionUsdPrice(parseNum(row.bid), optionType, strike, refSpot);
      const mark = sanitizeOptionUsdPrice(parseNum(row.mark_price), optionType, strike, refSpot);
      const effectiveAsk = ask ?? mark;
      if (!effectiveAsk || effectiveAsk <= 0) continue;

      contracts.push({
        id: `paradex:${row.symbol}`,
        venueId: "paradex",
        venueName: meta.name,
        venueType: "DeFi",
        symbol: row.symbol,
        asset,
        optionType,
        strike,
        expiryDate,
        expiryTimestampMs,
        settlementType: "linear",
        settlementCurrency: "USDC",
        marginStyle: "upfront_premium",
        executionMode: "clob",
        spotIndexUsd: idx ?? spotUsd ?? 0,
        bestBidUsd: bid && bid > 0 ? bid : null,
        bestAskUsd: effectiveAsk,
        markPriceUsd: mark,
        markIv: parseNum(row.mark_iv),
        greeks: {
          delta: parseNum(row.greeks?.delta),
          gamma: parseNum(row.greeks?.gamma),
          theta: parseNum(row.greeks?.theta),
          vega: parseNum(row.greeks?.vega),
        },
        openInterestUsd: parseNum(row.open_interest),
        volume24hUsd: parseNum(row.volume_24h),
        asks: depthFromTop(effectiveAsk, 4),
        bids: bid && bid > 0 ? [{ priceUsd: bid, priceNative: bid, sizeContracts: 4 }] : [],
        minLotUnderlying: asset === "BTC" ? 0.01 : 0.1,
        feeSchedule: meta.feeSchedule,
        dataStatus: "live",
        statusNote: "REST polling fallback (WS requires SBE)",
        venueUrl: meta.url,
        updatedAtMs: nowMs,
      });
    }

    return { contracts, spotUsd, latencyMs: Date.now() - started };
  } catch (error) {
    return {
      contracts: [],
      spotUsd: null,
      latencyMs: Date.now() - started,
      errorReason: error instanceof Error ? error.message : "Paradex request failed",
    };
  }
}

/**
 * 9. Aevo public REST connector (api.aevo.xyz).
 */
export async function fetchAevoContracts(asset: SupportedAsset): Promise<AdapterFetchResult> {
  const started = Date.now();
  const meta = VENUE_BY_ID.aevo;
  if (!meta.supportedAssets.includes(asset)) {
    return { contracts: [], spotUsd: null, latencyMs: Date.now() - started };
  }

  try {
    const res = await fetchJson<
      Array<{
        instrument_name: string;
        option_type?: string;
        strike?: string;
        expiry?: string;
        index_price?: string;
        mark_price?: string;
        greeks?: { iv?: string; delta?: string; gamma?: string; theta?: string; vega?: string };
      }>
    >(`https://api.aevo.xyz/markets?asset=${asset}&instrument_type=OPTION`);

    const nowMs = Date.now();
    let spotUsd: number | null = null;
    const contracts: NormalizedOptionContract[] = [];

    for (const row of res ?? []) {
      const strike = parseNum(row.strike);
      const optionType: OptionType | null =
        row.option_type === "put" ? "put" : row.option_type === "call" ? "call" : null;
      const expiryNs = parseNum(row.expiry);
      if (!strike || !optionType || !expiryNs) continue;

      // Aevo returns nanoseconds
      const expiryTimestampMs = expiryNs > 1e15 ? Math.floor(expiryNs / 1e6) : expiryNs;
      if (expiryTimestampMs <= nowMs) continue;
      const expiryDate = new Date(expiryTimestampMs).toISOString().slice(0, 10);

      const idx = parseNum(row.index_price);
      if (idx && idx > 0) spotUsd = idx;
      const refSpot = idx ?? spotUsd ?? 0;
      const mark = sanitizeOptionUsdPrice(parseNum(row.mark_price), optionType, strike, refSpot);
      if (!mark || mark <= 0) continue;

      const askEst = Number((mark * 1.015).toFixed(4));
      const bidEst = Number((mark * 0.985).toFixed(4));

      contracts.push({
        id: `aevo:${row.instrument_name}`,
        venueId: "aevo",
        venueName: meta.name,
        venueType: "DeFi",
        symbol: row.instrument_name,
        asset,
        optionType,
        strike,
        expiryDate,
        expiryTimestampMs,
        settlementType: "linear",
        settlementCurrency: "USDC",
        marginStyle: "upfront_premium",
        executionMode: "clob",
        spotIndexUsd: idx ?? spotUsd ?? 0,
        bestBidUsd: bidEst,
        bestAskUsd: askEst,
        markPriceUsd: mark,
        markIv: parseNum(row.greeks?.iv),
        greeks: {
          delta: parseNum(row.greeks?.delta),
          gamma: parseNum(row.greeks?.gamma),
          theta: parseNum(row.greeks?.theta),
          vega: parseNum(row.greeks?.vega),
        },
        openInterestUsd: null,
        volume24hUsd: null,
        asks: depthFromTop(askEst, 3),
        bids: [{ priceUsd: bidEst, priceNative: bidEst, sizeContracts: 3 }],
        minLotUnderlying: asset === "BTC" ? 0.01 : 0.1,
        feeSchedule: meta.feeSchedule,
        dataStatus: "live",
        venueUrl: meta.url,
        updatedAtMs: nowMs,
      });
    }

    return { contracts, spotUsd, latencyMs: Date.now() - started };
  } catch (error) {
    return {
      contracts: [],
      spotUsd: null,
      latencyMs: Date.now() - started,
      errorReason: error instanceof Error ? error.message : "Aevo request failed",
    };
  }
}

/**
 * 8. Coincall public REST connector (altcoin specialist CEX).
 */
export async function fetchCoincallContracts(asset: SupportedAsset): Promise<AdapterFetchResult> {
  const started = Date.now();
  const meta = VENUE_BY_ID.coincall;
  if (!meta.supportedAssets.includes(asset)) {
    return { contracts: [], spotUsd: null, latencyMs: Date.now() - started };
  }

  try {
    const res = await fetchJson<{
      code?: number;
      data?: Array<{
        symbolName?: string;
        strike?: number;
        expiration?: number;
        optionType?: number; // 1 call, 2 put
        ask?: number;
        bid?: number;
        markPrice?: number;
        indexPrice?: number;
        impliedVolatility?: number;
      }>;
    }>(`https://api.coincall.com/open/option/getInstruments/${asset}USD`);

    const nowMs = Date.now();
    let spotUsd: number | null = null;
    const contracts: NormalizedOptionContract[] = [];

    for (const row of res.data ?? []) {
      const symbol = row.symbolName;
      const strike = parseNum(row.strike);
      const rawExpiry = parseNum(row.expiration);
      const expiryMs = rawExpiry ? (rawExpiry < 1e12 ? rawExpiry * 1000 : rawExpiry) : null;
      const optionType: OptionType | null =
        row.optionType === 2 ? "put" : row.optionType === 1 ? "call" : null;
      if (!symbol || !strike || !expiryMs || !optionType || expiryMs <= nowMs) continue;

      const idx = parseNum(row.indexPrice);
      if (idx && idx > 0) spotUsd = idx;
      const refSpot = idx ?? spotUsd ?? 0;
      const ask =
        sanitizeOptionUsdPrice(parseNum(row.ask), optionType, strike, refSpot) ??
        sanitizeOptionUsdPrice(parseNum(row.markPrice), optionType, strike, refSpot);
      const bid = sanitizeOptionUsdPrice(parseNum(row.bid), optionType, strike, refSpot);
      if (!ask || ask <= 0) continue;

      contracts.push({
        id: `coincall:${symbol}`,
        venueId: "coincall",
        venueName: meta.name,
        venueType: "CEX",
        symbol,
        asset,
        optionType,
        strike,
        expiryDate: new Date(expiryMs).toISOString().slice(0, 10),
        expiryTimestampMs: expiryMs,
        settlementType: "linear",
        settlementCurrency: "USDT",
        marginStyle: "upfront_premium",
        executionMode: "clob",
        spotIndexUsd: idx ?? spotUsd ?? 0,
        bestBidUsd: bid && bid > 0 ? bid : null,
        bestAskUsd: ask,
        markPriceUsd: parseNum(row.markPrice),
        markIv: parseNum(row.impliedVolatility),
        openInterestUsd: null,
        volume24hUsd: null,
        asks: depthFromTop(ask, 2),
        bids: bid && bid > 0 ? [{ priceUsd: bid, priceNative: bid, sizeContracts: 2 }] : [],
        minLotUnderlying: asset === "BTC" ? 0.01 : 0.1,
        feeSchedule: meta.feeSchedule,
        dataStatus: "live",
        venueUrl: meta.url,
        updatedAtMs: nowMs,
      });
    }

    return { contracts, spotUsd, latencyMs: Date.now() - started };
  } catch (error) {
    return {
      contracts: [],
      spotUsd: null,
      latencyMs: Date.now() - started,
      errorReason: error instanceof Error ? error.message : "Coincall request failed",
    };
  }
}
