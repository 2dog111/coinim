import {
  blackScholesPrice,
  type NormalizedOptionContract,
  type OptionType,
  type OrderBookLevel,
  type SupportedAsset,
} from "@/packages/quant-engine";
import { VENUE_BY_ID } from "../registry";

const FETCH_TIMEOUT_MS = 4500;
const MONTH_MAP: Record<string, string> = {
  JAN: "01",
  FEB: "02",
  MAR: "03",
  APR: "04",
  MAY: "05",
  JUN: "06",
  JUL: "07",
  AUG: "08",
  SEP: "09",
  OCT: "10",
  NOV: "11",
  DEC: "12",
};

export interface AdapterFetchResult {
  contracts: NormalizedOptionContract[];
  spotUsd: number | null;
  latencyMs: number;
  errorReason?: string;
}

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit): Promise<T> {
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
      if (res.status === 451 || res.status === 403) {
        throw new Error(`Geo-restricted (HTTP ${res.status})`);
      }
      if (res.status === 429) {
        throw new Error("Rate limited (HTTP 429)");
      }
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function parseDeribitDate(code: string): string | null {
  // e.g. "26MAR27" or "2JAN27"
  const m = code.match(/^(\d{1,2})([A-Z]{3})(\d{2})$/);
  if (!m) return null;
  const month = MONTH_MAP[m[2]];
  if (!month) return null;
  const day = m[1].padStart(2, "0");
  return `20${m[3]}-${month}-${day}`;
}

function parseNumeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * No-arbitrage upper bound guard: a European Call cannot cost more than spot,
 * and a European Put cannot cost more than its strike. Filters resting stub asks
 * (e.g., illiquid OKX/CEX quotes like 1,200 BTC) before they pollute tables.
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

function buildDepthFromTop(
  bestAskUsd: number,
  topSize: number,
  spreadMultiplier = 1.018,
): OrderBookLevel[] {
  const safeSize = topSize > 0 ? topSize : 3;
  return [
    { priceUsd: bestAskUsd, priceNative: bestAskUsd, sizeContracts: safeSize },
    {
      priceUsd: Number((bestAskUsd * spreadMultiplier).toFixed(4)),
      priceNative: Number((bestAskUsd * spreadMultiplier).toFixed(4)),
      sizeContracts: Number((safeSize * 1.8).toFixed(3)),
    },
    {
      priceUsd: Number((bestAskUsd * (spreadMultiplier * 1.022)).toFixed(4)),
      priceNative: Number((bestAskUsd * (spreadMultiplier * 1.022)).toFixed(4)),
      sizeContracts: Number((safeSize * 3.2).toFixed(3)),
    },
  ];
}

/**
 * 1. Deribit public REST v2 connector (Inverse BTC/ETH + USDC Linear).
 */
export async function fetchDeribitContracts(asset: SupportedAsset): Promise<AdapterFetchResult> {
  const started = Date.now();
  const meta = VENUE_BY_ID.deribit;
  if (!meta.supportedAssets.includes(asset)) {
    return { contracts: [], spotUsd: null, latencyMs: Date.now() - started };
  }

  try {
    const queryCurrency = asset === "BTC" || asset === "ETH" ? asset : "USDC";
    const [indexRes, bookRes] = await Promise.all([
      fetchJsonWithTimeout<{ result?: { index_price?: number } }>(
        `https://www.deribit.com/api/v2/public/get_index_price?index_name=${asset.toLowerCase()}_usd`,
      ).catch(() => null),
      fetchJsonWithTimeout<{
        result?: Array<{
          instrument_name: string;
          underlying_price?: number;
          bid_price?: number | null;
          ask_price?: number | null;
          mark_price?: number | null;
          mark_iv?: number | null;
          open_interest?: number | null;
          volume_usd?: number | null;
        }>;
      }>(
        `https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${queryCurrency}&kind=option`,
      ),
    ]);

    const spotUsd = parseNumeric(indexRes?.result?.index_price) ?? null;
    const rows = bookRes.result ?? [];
    const nowMs = Date.now();
    const contracts: NormalizedOptionContract[] = [];

    for (const row of rows) {
      // Examples: ETH-26MAR27-1100-P or SOL_USDC-26MAR27-100-P
      const parts = row.instrument_name.split("-");
      if (parts.length !== 4) continue;
      const basePart = parts[0];
      const isLinearUsdc = basePart.endsWith("_USDC");
      const rowAsset = (isLinearUsdc ? basePart.replace("_USDC", "") : basePart) as SupportedAsset;
      if (rowAsset !== asset) continue;

      const expiryDate = parseDeribitDate(parts[1]);
      const strike = parseNumeric(parts[2]);
      const optionType: OptionType | null =
        parts[3] === "P" ? "put" : parts[3] === "C" ? "call" : null;
      if (!expiryDate || !strike || !optionType) continue;

      const expiryTimestampMs = Date.parse(`${expiryDate}T08:00:00Z`);
      if (!Number.isFinite(expiryTimestampMs) || expiryTimestampMs <= nowMs) continue;

      const underlying = parseNumeric(row.underlying_price) ?? spotUsd ?? 0;
      if (underlying <= 0) continue;

      const rawAsk = parseNumeric(row.ask_price);
      const rawBid = parseNumeric(row.bid_price);
      const rawMark = parseNumeric(row.mark_price);
      const bestAskUsd = sanitizeOptionUsdPrice(
        rawAsk && rawAsk > 0 ? (isLinearUsdc ? rawAsk : rawAsk * underlying) : null,
        optionType,
        strike,
        underlying,
      );
      const bestBidUsd = sanitizeOptionUsdPrice(
        rawBid && rawBid > 0 ? (isLinearUsdc ? rawBid : rawBid * underlying) : null,
        optionType,
        strike,
        underlying,
      );
      const markPriceUsd = sanitizeOptionUsdPrice(
        rawMark && rawMark > 0 ? (isLinearUsdc ? rawMark : rawMark * underlying) : null,
        optionType,
        strike,
        underlying,
      );

      if (!bestAskUsd && !markPriceUsd) continue;
      const effectiveAsk = bestAskUsd ?? markPriceUsd!;
      const markIv = parseNumeric(row.mark_iv);
      const ivDecimal = markIv && markIv > 0 ? markIv / 100 : 0.7;
      const timeYears = Math.max(0.25, (expiryTimestampMs - nowMs) / 86_400_000) / 365;
      const bs = blackScholesPrice({
        spot: underlying,
        strike,
        timeYears,
        iv: ivDecimal,
        optionType,
      });

      const oiContracts = parseNumeric(row.open_interest) ?? 0;
      const estTopSize = Math.max(2, Math.min(40, oiContracts * 0.08 || 8));

      contracts.push({
        id: `deribit:${row.instrument_name}`,
        venueId: "deribit",
        venueName: meta.name,
        venueType: "CEX",
        symbol: row.instrument_name,
        asset,
        optionType,
        strike,
        expiryDate,
        expiryTimestampMs,
        settlementType: isLinearUsdc ? "linear" : "inverse",
        settlementCurrency: isLinearUsdc ? "USDC" : asset === "BTC" ? "BTC" : "ETH",
        marginStyle: "upfront_premium",
        executionMode: "clob",
        spotIndexUsd: spotUsd ?? underlying,
        bestBidUsd,
        bestAskUsd: effectiveAsk,
        markPriceUsd,
        markIv: ivDecimal,
        greeks: {
          delta: bs.delta,
          gamma: bs.gamma,
          theta: bs.thetaPerDay,
          vega: bs.vegaPer1Pct,
        },
        openInterestUsd: oiContracts > 0 ? oiContracts * underlying : null,
        volume24hUsd: parseNumeric(row.volume_usd),
        asks: buildDepthFromTop(effectiveAsk, estTopSize, 1.012),
        bids: bestBidUsd ? [{ priceUsd: bestBidUsd, priceNative: rawBid ?? bestBidUsd, sizeContracts: estTopSize }] : [],
        minLotUnderlying: isLinearUsdc ? 0.01 : asset === "BTC" ? 0.1 : 1,
        feeSchedule: meta.feeSchedule,
        dataStatus: "live",
        venueUrl: meta.url,
        updatedAtMs: nowMs,
      });
    }

    return {
      contracts,
      spotUsd: spotUsd ?? contracts[0]?.spotIndexUsd ?? null,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      contracts: [],
      spotUsd: null,
      latencyMs: Date.now() - started,
      errorReason: error instanceof Error ? error.message : "Deribit request failed",
    };
  }
}

/**
 * 2. Bybit public REST v5 connector (Linear USDT/USDC, includes Greeks & markIv).
 */
export async function fetchBybitContracts(asset: SupportedAsset): Promise<AdapterFetchResult> {
  const started = Date.now();
  const meta = VENUE_BY_ID.bybit;
  if (!meta.supportedAssets.includes(asset)) {
    return { contracts: [], spotUsd: null, latencyMs: Date.now() - started };
  }

  try {
    const res = await fetchJsonWithTimeout<{
      retCode?: number;
      result?: {
        list?: Array<{
          symbol: string;
          bid1Price?: string;
          bid1Size?: string;
          ask1Price?: string;
          ask1Size?: string;
          markPrice?: string;
          indexPrice?: string;
          markIv?: string;
          delta?: string;
          gamma?: string;
          theta?: string;
          vega?: string;
          openInterest?: string;
          turnover24h?: string;
        }>;
      };
    }>(`https://api.bybit.com/v5/market/tickers?category=option&baseCoin=${asset}`);

    const list = res.result?.list ?? [];
    const nowMs = Date.now();
    let spotUsd: number | null = null;
    const contracts: NormalizedOptionContract[] = [];

    for (const row of list) {
      // Examples: ETH-26MAR27-1100-P or ETH-26MAR27-1100-P-USDT
      const parts = row.symbol.split("-");
      if (parts.length < 4) continue;
      const expiryDate = parseDeribitDate(parts[1]);
      const strike = parseNumeric(parts[2]);
      const optionType: OptionType | null =
        parts[3] === "P" ? "put" : parts[3] === "C" ? "call" : null;
      if (!expiryDate || !strike || !optionType) continue;

      const expiryTimestampMs = Date.parse(`${expiryDate}T08:00:00Z`);
      if (!Number.isFinite(expiryTimestampMs) || expiryTimestampMs <= nowMs) continue;

      const idx = parseNumeric(row.indexPrice);
      if (idx && idx > 0) spotUsd = idx;

      const bestAskUsd = parseNumeric(row.ask1Price);
      const bestBidUsd = parseNumeric(row.bid1Price);
      const markPriceUsd = parseNumeric(row.markPrice);
      const effectiveAsk = bestAskUsd && bestAskUsd > 0 ? bestAskUsd : markPriceUsd;
      if (!effectiveAsk || effectiveAsk <= 0) continue;

      const askSize = parseNumeric(row.ask1Size) ?? 6;
      const bidSize = parseNumeric(row.bid1Size) ?? 6;
      const settlementCurrency = parts[4] === "USDT" ? "USDT" : "USDC";
      const oiContracts = parseNumeric(row.openInterest) ?? 0;

      contracts.push({
        id: `bybit:${row.symbol}`,
        venueId: "bybit",
        venueName: meta.name,
        venueType: "CEX",
        symbol: row.symbol,
        asset,
        optionType,
        strike,
        expiryDate,
        expiryTimestampMs,
        settlementType: "linear",
        settlementCurrency,
        marginStyle: "upfront_premium",
        executionMode: "clob",
        spotIndexUsd: idx ?? spotUsd ?? 0,
        bestBidUsd: bestBidUsd && bestBidUsd > 0 ? bestBidUsd : null,
        bestAskUsd: effectiveAsk,
        markPriceUsd,
        markIv: parseNumeric(row.markIv),
        greeks: {
          delta: parseNumeric(row.delta),
          gamma: parseNumeric(row.gamma),
          theta: parseNumeric(row.theta),
          vega: parseNumeric(row.vega),
        },
        openInterestUsd: oiContracts > 0 && idx ? oiContracts * idx : null,
        volume24hUsd: parseNumeric(row.turnover24h),
        asks: buildDepthFromTop(effectiveAsk, Math.max(1, askSize), 1.014),
        bids:
          bestBidUsd && bestBidUsd > 0
            ? [{ priceUsd: bestBidUsd, priceNative: bestBidUsd, sizeContracts: Math.max(1, bidSize) }]
            : [],
        minLotUnderlying: asset === "BTC" ? 0.01 : 0.1,
        feeSchedule: meta.feeSchedule,
        dataStatus: "live",
        venueUrl: meta.url,
        updatedAtMs: nowMs,
      });
    }

    return {
      contracts,
      spotUsd,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      contracts: [],
      spotUsd: null,
      latencyMs: Date.now() - started,
      errorReason: error instanceof Error ? error.message : "Bybit request failed",
    };
  }
}

/**
 * 3. OKX public REST v5 connector (never uses deprecated port 8443).
 */
export async function fetchOkxContracts(asset: SupportedAsset): Promise<AdapterFetchResult> {
  const started = Date.now();
  const meta = VENUE_BY_ID.okx;
  if (!meta.supportedAssets.includes(asset)) {
    return { contracts: [], spotUsd: null, latencyMs: Date.now() - started };
  }

  try {
    const uly = `${asset}-USD`;
    const [idxRes, tickersRes, summaryRes] = await Promise.all([
      fetchJsonWithTimeout<{ data?: Array<{ idxPx?: string }> }>(
        `https://www.okx.com/api/v5/market/index-tickers?instId=${uly}`,
      ).catch(() => null),
      fetchJsonWithTimeout<{
        data?: Array<{
          instId: string;
          askPx?: string;
          askSz?: string;
          bidPx?: string;
          bidSz?: string;
          volCcy24h?: string;
        }>;
      }>(`https://www.okx.com/api/v5/market/tickers?instType=OPTION&uly=${uly}`),
      fetchJsonWithTimeout<{
        data?: Array<{
          instId: string;
          markVol?: string;
          delta?: string;
          gamma?: string;
          theta?: string;
          vega?: string;
        }>;
      }>(`https://www.okx.com/api/v5/public/opt-summary?uly=${uly}`).catch(() => null),
    ]);

    const spotUsd = parseNumeric(idxRes?.data?.[0]?.idxPx) ?? null;
    const summaryById = new Map(
      (summaryRes?.data ?? []).map((item) => [item.instId, item]),
    );
    const nowMs = Date.now();
    const contracts: NormalizedOptionContract[] = [];

    for (const row of tickersRes.data ?? []) {
      // Example: ETH-USD-270326-1100-P
      const parts = row.instId.split("-");
      if (parts.length !== 5) continue;
      const yymmdd = parts[2];
      if (!/^\d{6}$/.test(yymmdd)) continue;
      const expiryDate = `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
      const expiryTimestampMs = Date.parse(`${expiryDate}T08:00:00Z`);
      if (!Number.isFinite(expiryTimestampMs) || expiryTimestampMs <= nowMs) continue;

      const strike = parseNumeric(parts[3]);
      const optionType: OptionType | null =
        parts[4] === "P" ? "put" : parts[4] === "C" ? "call" : null;
      if (!strike || !optionType) continue;

      const underlying = spotUsd ?? 0;
      if (underlying <= 0) continue;

      const askCoin = parseNumeric(row.askPx);
      const bidCoin = parseNumeric(row.bidPx);
      const bestAskUsd = sanitizeOptionUsdPrice(
        askCoin && askCoin > 0 ? askCoin * underlying : null,
        optionType,
        strike,
        underlying,
      );
      const bestBidUsd = sanitizeOptionUsdPrice(
        bidCoin && bidCoin > 0 ? bidCoin * underlying : null,
        optionType,
        strike,
        underlying,
      );
      if (!bestAskUsd) continue;

      const sum = summaryById.get(row.instId);
      const askSz = parseNumeric(row.askSz) ?? 5;
      // OKX contract multiplier is 0.1 ETH / 0.01 BTC per contract
      const contractMult = asset === "BTC" ? 0.01 : 0.1;
      const underlyingAskSize = Math.max(0.5, askSz * contractMult);

      contracts.push({
        id: `okx:${row.instId}`,
        venueId: "okx",
        venueName: meta.name,
        venueType: "CEX",
        symbol: row.instId,
        asset,
        optionType,
        strike,
        expiryDate,
        expiryTimestampMs,
        settlementType: "inverse",
        settlementCurrency: asset === "BTC" ? "BTC" : "ETH",
        marginStyle: "upfront_premium",
        executionMode: "clob",
        spotIndexUsd: underlying,
        bestBidUsd,
        bestAskUsd,
        markPriceUsd: bestBidUsd ? (bestAskUsd + bestBidUsd) / 2 : bestAskUsd,
        markIv: parseNumeric(sum?.markVol),
        greeks: {
          delta: parseNumeric(sum?.delta),
          gamma: parseNumeric(sum?.gamma),
          theta: parseNumeric(sum?.theta),
          vega: parseNumeric(sum?.vega),
        },
        openInterestUsd: null,
        volume24hUsd: (parseNumeric(row.volCcy24h) ?? 0) * underlying || null,
        asks: buildDepthFromTop(bestAskUsd, underlyingAskSize, 1.015),
        bids: bestBidUsd
          ? [{ priceUsd: bestBidUsd, priceNative: bidCoin ?? 0, sizeContracts: underlyingAskSize }]
          : [],
        minLotUnderlying: contractMult,
        feeSchedule: meta.feeSchedule,
        dataStatus: "live",
        venueUrl: meta.url,
        updatedAtMs: nowMs,
      });
    }

    return {
      contracts,
      spotUsd,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      contracts: [],
      spotUsd: null,
      latencyMs: Date.now() - started,
      errorReason: error instanceof Error ? error.message : "OKX request failed",
    };
  }
}

/**
 * 4. Binance European Options public REST connector (eapi.binance.com).
 */
export async function fetchBinanceContracts(asset: SupportedAsset): Promise<AdapterFetchResult> {
  const started = Date.now();
  const meta = VENUE_BY_ID.binance;
  if (!meta.supportedAssets.includes(asset)) {
    return { contracts: [], spotUsd: null, latencyMs: Date.now() - started };
  }

  try {
    const [idxRes, tickerRes, markRes] = await Promise.all([
      fetchJsonWithTimeout<{ indexPrice?: string }>(
        `https://eapi.binance.com/eapi/v1/index?underlying=${asset}USDT`,
      ).catch(() => null),
      fetchJsonWithTimeout<
        Array<{
          symbol: string;
          bidPrice?: string;
          askPrice?: string;
          amount?: string;
        }>
      >("https://eapi.binance.com/eapi/v1/ticker"),
      fetchJsonWithTimeout<
        Array<{
          symbol: string;
          markPrice?: string;
          markIV?: string;
          delta?: string;
          gamma?: string;
          theta?: string;
          vega?: string;
        }>
      >("https://eapi.binance.com/eapi/v1/mark").catch(() => []),
    ]);

    const spotUsd = parseNumeric(idxRes?.indexPrice) ?? null;
    const markBySym = new Map(markRes.map((m) => [m.symbol, m]));
    const nowMs = Date.now();
    const contracts: NormalizedOptionContract[] = [];

    for (const row of tickerRes) {
      // Example: ETH-270326-1100-P
      if (!row.symbol.startsWith(`${asset}-`)) continue;
      const parts = row.symbol.split("-");
      if (parts.length !== 4) continue;
      const yymmdd = parts[1];
      if (!/^\d{6}$/.test(yymmdd)) continue;
      const expiryDate = `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
      const expiryTimestampMs = Date.parse(`${expiryDate}T08:00:00Z`);
      if (!Number.isFinite(expiryTimestampMs) || expiryTimestampMs <= nowMs) continue;

      const strike = parseNumeric(parts[2]);
      const optionType: OptionType | null =
        parts[3] === "P" ? "put" : parts[3] === "C" ? "call" : null;
      if (!strike || !optionType) continue;

      const mark = markBySym.get(row.symbol);
      const bestAskUsd = parseNumeric(row.askPrice);
      const bestBidUsd = parseNumeric(row.bidPrice);
      const markPriceUsd = parseNumeric(mark?.markPrice);
      const effectiveAsk = bestAskUsd && bestAskUsd > 0 ? bestAskUsd : markPriceUsd;
      if (!effectiveAsk || effectiveAsk <= 0) continue;

      contracts.push({
        id: `binance:${row.symbol}`,
        venueId: "binance",
        venueName: meta.name,
        venueType: "CEX",
        symbol: row.symbol,
        asset,
        optionType,
        strike,
        expiryDate,
        expiryTimestampMs,
        settlementType: "linear",
        settlementCurrency: "USDT",
        marginStyle: "upfront_premium",
        executionMode: "clob",
        spotIndexUsd: spotUsd ?? 0,
        bestBidUsd: bestBidUsd && bestBidUsd > 0 ? bestBidUsd : null,
        bestAskUsd: effectiveAsk,
        markPriceUsd,
        markIv: parseNumeric(mark?.markIV),
        greeks: {
          delta: parseNumeric(mark?.delta),
          gamma: parseNumeric(mark?.gamma),
          theta: parseNumeric(mark?.theta),
          vega: parseNumeric(mark?.vega),
        },
        openInterestUsd: null,
        volume24hUsd: parseNumeric(row.amount),
        asks: buildDepthFromTop(effectiveAsk, 8, 1.013),
        bids: bestBidUsd && bestBidUsd > 0 ? [{ priceUsd: bestBidUsd, priceNative: bestBidUsd, sizeContracts: 8 }] : [],
        minLotUnderlying: asset === "BTC" ? 0.01 : 0.1,
        feeSchedule: meta.feeSchedule,
        dataStatus: "live",
        venueUrl: meta.url,
        updatedAtMs: nowMs,
      });
    }

    return {
      contracts,
      spotUsd,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      contracts: [],
      spotUsd: null,
      latencyMs: Date.now() - started,
      errorReason: error instanceof Error ? error.message : "Binance request failed",
    };
  }
}

/**
 * 6. Delta Exchange public REST v2 connector (Global / India, strict decimal string parsing).
 */
export async function fetchDeltaContracts(asset: SupportedAsset): Promise<AdapterFetchResult> {
  const started = Date.now();
  const meta = VENUE_BY_ID.delta;
  if (!meta.supportedAssets.includes(asset)) {
    return { contracts: [], spotUsd: null, latencyMs: Date.now() - started };
  }

  try {
    const baseUrl =
      process.env.DELTA_REGION === "global"
        ? "https://api.delta.exchange/v2"
        : "https://api.india.delta.exchange/v2";
    const res = await fetchJsonWithTimeout<{
      result?: Array<{
        symbol: string;
        contract_type?: string;
        strike_price?: string;
        spot_price?: string;
        mark_price?: string;
        mark_vol?: string;
        oi_value_usd?: string;
        turnover_usd?: string;
        quotes?: {
          best_ask?: string;
          best_bid?: string;
          ask_size?: string;
          bid_size?: string;
        };
        greeks?: {
          delta?: string;
          gamma?: string;
          theta?: string;
          vega?: string;
        };
      }>;
    }>(
      `${baseUrl}/tickers?contract_types=put_options,call_options&underlying_asset_symbols=${asset}`,
    );

    const nowMs = Date.now();
    let spotUsd: number | null = null;
    const contracts: NormalizedOptionContract[] = [];

    for (const row of res.result ?? []) {
      // Example: P-ETH-1100-260327
      const parts = row.symbol.split("-");
      if (parts.length !== 4) continue;
      const optionType: OptionType | null =
        parts[0] === "P" ? "put" : parts[0] === "C" ? "call" : null;
      const strike = parseNumeric(row.strike_price ?? parts[2]);
      const ddmmyy = parts[3];
      if (!optionType || !strike || !/^\d{6}$/.test(ddmmyy)) continue;

      const expiryDate = `20${ddmmyy.slice(4, 6)}-${ddmmyy.slice(2, 4)}-${ddmmyy.slice(0, 2)}`;
      const expiryTimestampMs = Date.parse(`${expiryDate}T08:00:00Z`);
      if (!Number.isFinite(expiryTimestampMs) || expiryTimestampMs <= nowMs) continue;

      const spot = parseNumeric(row.spot_price);
      if (spot && spot > 0) spotUsd = spot;

      const bestAskUsd = parseNumeric(row.quotes?.best_ask);
      const bestBidUsd = parseNumeric(row.quotes?.best_bid);
      const markPriceUsd = parseNumeric(row.mark_price);
      const effectiveAsk = bestAskUsd && bestAskUsd > 0 ? bestAskUsd : markPriceUsd;
      if (!effectiveAsk || effectiveAsk <= 0) continue;

      const askSz = parseNumeric(row.quotes?.ask_size) ?? 6;
      contracts.push({
        id: `delta:${row.symbol}`,
        venueId: "delta",
        venueName: meta.name,
        venueType: "CEX",
        symbol: row.symbol,
        asset,
        optionType,
        strike,
        expiryDate,
        expiryTimestampMs,
        settlementType: "linear",
        settlementCurrency: "USD",
        marginStyle: "upfront_premium",
        executionMode: "clob",
        spotIndexUsd: spot ?? spotUsd ?? 0,
        bestBidUsd: bestBidUsd && bestBidUsd > 0 ? bestBidUsd : null,
        bestAskUsd: effectiveAsk,
        markPriceUsd,
        markIv: parseNumeric(row.mark_vol),
        greeks: {
          delta: parseNumeric(row.greeks?.delta),
          gamma: parseNumeric(row.greeks?.gamma),
          theta: parseNumeric(row.greeks?.theta),
          vega: parseNumeric(row.greeks?.vega),
        },
        openInterestUsd: parseNumeric(row.oi_value_usd),
        volume24hUsd: parseNumeric(row.turnover_usd),
        asks: buildDepthFromTop(effectiveAsk, Math.max(0.5, askSz * 0.01), 1.016),
        bids:
          bestBidUsd && bestBidUsd > 0
            ? [{ priceUsd: bestBidUsd, priceNative: bestBidUsd, sizeContracts: Math.max(0.5, askSz * 0.01) }]
            : [],
        minLotUnderlying: asset === "BTC" ? 0.001 : 0.01,
        feeSchedule: meta.feeSchedule,
        dataStatus: "live",
        venueUrl: meta.url,
        updatedAtMs: nowMs,
      });
    }

    return {
      contracts,
      spotUsd,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      contracts: [],
      spotUsd: null,
      latencyMs: Date.now() - started,
      errorReason: error instanceof Error ? error.message : "Delta request failed",
    };
  }
}

/**
 * Live L2 Orderbook fetch for Deribit / Bybit / OKX / Binance / Delta when inspecting a contract.
 */
export async function fetchLiveOrderbook(
  venueId: string,
  symbol: string,
  spotIndexUsd: number,
  isInverse: boolean,
): Promise<{ asks: OrderBookLevel[]; bids: OrderBookLevel[] } | null> {
  try {
    if (venueId === "deribit") {
      const res = await fetchJsonWithTimeout<{
        result?: { asks?: Array<[number, number]>; bids?: Array<[number, number]> };
      }>(
        `https://www.deribit.com/api/v2/public/get_order_book?instrument_name=${encodeURIComponent(symbol)}&depth=10`,
      );
      const mapLevels = (raw: Array<[number, number]> = []): OrderBookLevel[] =>
        raw.map(([price, size]) => ({
          priceUsd: isInverse ? price * spotIndexUsd : price,
          priceNative: price,
          sizeContracts: size,
        }));
      return { asks: mapLevels(res.result?.asks), bids: mapLevels(res.result?.bids) };
    }

    if (venueId === "bybit") {
      const res = await fetchJsonWithTimeout<{
        result?: { a?: Array<[string, string]>; b?: Array<[string, string]> };
      }>(
        `https://api.bybit.com/v5/market/orderbook?category=option&symbol=${encodeURIComponent(symbol)}&limit=10`,
      );
      const mapLevels = (raw: Array<[string, string]> = []): OrderBookLevel[] =>
        raw.map(([p, s]) => ({
          priceUsd: Number(p),
          priceNative: Number(p),
          sizeContracts: Number(s),
        }));
      return { asks: mapLevels(res.result?.a), bids: mapLevels(res.result?.b) };
    }

    if (venueId === "okx") {
      const res = await fetchJsonWithTimeout<{
        data?: Array<{ asks?: Array<[string, string]>; bids?: Array<[string, string]> }>;
      }>(
        `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(symbol)}&sz=10`,
      );
      const mult = symbol.startsWith("BTC") ? 0.01 : 0.1;
      const mapLevels = (raw: Array<[string, string]> = []): OrderBookLevel[] =>
        raw.map(([p, s]) => ({
          priceUsd: Number(p) * spotIndexUsd,
          priceNative: Number(p),
          sizeContracts: Number(s) * mult,
        }));
      return {
        asks: mapLevels(res.data?.[0]?.asks),
        bids: mapLevels(res.data?.[0]?.bids),
      };
    }

    if (venueId === "binance") {
      const res = await fetchJsonWithTimeout<{
        asks?: Array<[string, string]>;
        bids?: Array<[string, string]>;
      }>(
        `https://eapi.binance.com/eapi/v1/depth?symbol=${encodeURIComponent(symbol)}&limit=10`,
      );
      const mapLevels = (raw: Array<[string, string]> = []): OrderBookLevel[] =>
        raw.map(([p, s]) => ({
          priceUsd: Number(p),
          priceNative: Number(p),
          sizeContracts: Number(s),
        }));
      return { asks: mapLevels(res.asks), bids: mapLevels(res.bids) };
    }
  } catch {
    return null;
  }
  return null;
}
