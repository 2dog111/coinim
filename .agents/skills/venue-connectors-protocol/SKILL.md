---
name: venue-connectors-protocol
description: Canonical NormalizedOptionContract schema, Top-10 crypto options venue connectors (Dec 2026) + 2 institutional benchmarks, server-side REST/WS aggregation, rate-limit protection, and honest fail-safe degradation. Load whenever creating or editing exchange adapters, WebSocket feeds, or market-data APIs.
---

# Venue Connectors Protocol Skill

All venue network calls execute **server-side** (Next.js API / backend aggregator) to avoid browser CORS, protect rate limits, and normalize payloads before sending to clients.

## 1. Canonical Contract Schema (`NormalizedOptionContract`)

Every connector maps raw venue responses into one strict TypeScript contract:

```ts
export type VenueId =
  | "deribit" | "okx" | "bybit" | "binance"
  | "derive" | "delta" | "paradex" | "coincall" | "aevo" | "kraken";

export type BenchmarkId = "cme" | "nasdaq_ibit";

export type DataStatus = "live" | "delayed" | "rfq_only" | "demo_snapshot" | "offline";

export interface OrderBookLevel {
  priceUsd: number;        // Normalized to USD per 1 underlying unit
  priceNative: number;     // Raw venue quote (coin or stablecoin)
  sizeContracts: number;   // Normalized to underlying units (e.g. 1 ETH = 1.0)
}

export interface NormalizedOptionContract {
  id: string;                     // `${venueId}:${symbol}`
  venueId: VenueId;
  venueName: string;
  venueType: "CEX" | "DeFi";
  symbol: string;                 // Native venue instrument name
  asset: string;                  // BTC, ETH, SOL, XRP, HYPE, ...
  optionType: "put" | "call";
  strike: number;                 // USD
  expiryDate: string;             // YYYY-MM-DD (UTC 08:00 standard)
  expiryTimestampMs: number;
  settlementType: "linear" | "inverse";
  settlementCurrency: "USDT" | "USDC" | "USD" | "BTC" | "ETH" | "INR";
  marginStyle: "upfront_premium" | "futures_margin";
  executionMode: "clob" | "rfq";
  spotIndexUsd: number;
  bestBidUsd: number | null;
  bestAskUsd: number | null;
  markPriceUsd: number | null;
  markIv: number | null;          // Decimal (e.g. 0.705 = 70.5%)
  greeks?: {
    delta: number | null;
    gamma: number | null;
    theta: number | null;
    vega: number | null;
  };
  openInterestUsd: number | null;
  volume24hUsd: number | null;
  asks: OrderBookLevel[];         // L2 depth ascending by priceUsd
  bids: OrderBookLevel[];         // L2 depth descending by priceUsd
  minLotUnderlying: number;
  feeSchedule: {
    makerRate: number;
    takerRate: number;
    feeCapPct: number;
    expiryRate: number;
    flatTakerUsd?: number;
    promoNote?: string;
  };
  dataStatus: DataStatus;
  statusNote?: string;
  updatedAtMs: number;
}
```

## 2. Top-10 Venues (December 2026) & Mandatory API Quirks

| # | Venue | Type | Public Endpoints & Protocol | Critical Dec 2026 Quirks |
|---|---|---|---|---|
| 1 | **Deribit** (Coinbase) | CEX | `https://www.deribit.com/api/v2` + WS JSON-RPC | Inverse (BTC/ETH) + Linear USDC (`BTC_USDC`, `ETH_USDC`, SOL, XRP, HYPE, AVAX, TRX). Credit pool 50k (~20 req/s). 0 bps maker promo on non-Friday daily USDC options until `2027-01-31`. |
| 2 | **OKX** | CEX | `https://www.okx.com/api/v5` + WS (`wss://ws.okx.com:8443` **DEPRECATED — DO NOT USE PORT 8443**, use standard 443 endpoints) | Coin-margined (BTC/ETH) + USD/USDC. Use consolidated `books-elp-all` when subscribed via WS. Min lot 0.01 BTC / 0.1 ETH. |
| 3 | **Bybit** | CEX | `https://api.bybit.com/v5/market` + `wss://stream.bybit.com/v5/public/option` | Linear USDT/USDC. Tickers include Greeks + `markIv`. Note Bybit EU USDT wind-down starting `2026-12-14` (MiCA). Quota 600 req/5s. |
| 4 | **Binance** | CEX | `https://eapi.binance.com/eapi/v1` + WS (`optionMarkPrice`, `bookTicker`, `optionTicker`, `optionOpenInterest`) | European USDT options (BTC/ETH/BNB/XRP/DOGE/SOL). Geo-restricted in EU (exited July 2026) & US — expect 451/403 from blocked IPs. |
| 5 | **Derive V3** (ex-Lyra) | DeFi L2 | `https://api.derive.xyz/v3` + `wss://api.derive.xyz/v3/ws` (JSON-RPC) | ~80% DeFi volume, USDC/multi-collateral. Retail taker includes `$0.50` flat + `0.03–0.04%` (cap `12.5%`). ~10 req/s. |
| 6 | **Delta Exchange** | CEX | `https://api.delta.exchange/v2` (Global) & `https://api.india.delta.exchange/v2` (India) + WS | Large numeric fields arrive as strings — parse strictly. Delta India fee `0.01%` notional, cap `3.5%`. Load active region tariff from venue config. |
| 7 | **Paradex** | DeFi Starknet | `https://api.prod.paradex.trade/v1` + WS | Linear USDC, `0%` retail fee. Public WS requires **SBE (Simple Binary Encoding)** since Sept 2026 + 55s ping / 5s pong -> implement REST polling fallback when SBE decoder is inactive. |
| 8 | **Coincall** | CEX | `https://api.coincall.com` (docs.coincall.com) + WS | 17+ altcoin USDT options; thin far-alt books; rate limit 30 req/2s for books. |
| 9 | **Aevo** | DeFi L2 | `https://api.aevo.xyz` + WS | Off-chain CLOB + L2 settlement, USDC, ~100 req/min; open-source MCP server exists for Phase 2 agent. |
| 10 | **Kraken Pro** (+ Pacifica/Rysk optional feed) | CEX EEA | Public RFQ/reference adapter | Launched Oct 2026 (CySEC), USD cash-settled, **RFQ-only** in Phase 1 and **futures-style margin** (no upfront premium). Always display `RFQ` and `Маржинальный (без предоплаты премии)` badges; never mix into CLOB depth ranking. |

**Read-Only Institutional Benchmarks** (separate panel «Рыночный ориентир», no buy button):
- **CME Group** (24/7 regulated crypto options OI / Put-Call skew reference)
- **Nasdaq IBIT Options** (BlackRock BTC ETF options OI / skew reference)

## 3. Caching, Rate Limits & Reconnection

- Server-side in-memory TTL cache (Stage 2 MVP): spot index `10s`, option chain & tickers `15s`, L2 orderbook `8s`, stale-while-revalidate up to `60s` with `updatedAtMs` exposed to UI.
- WebSocket connectors use exponential backoff with jitter (`1s -> 2s -> 4s -> max 30s`), heartbeat/pong watchdogs, and bounded subscriptions (active asset + visible expiry corridor only).
- Enforce per-venue request timeout (`4–6s`) and concurrency caps so one slow exchange never stalls the aggregator response (`Promise.allSettled`).

## 4. Honest Fail-Safe Degradation

- Connect real public REST/WS feeds on Stage 2 for at least **Deribit, Bybit, OKX, Binance, Derive V3, and Delta Exchange** (plus Paradex/Aevo/Coincall REST where reachable).
- If a venue returns HTTP 403/451 (geo-block), 429 (rate limit), timeout, or network error:
  1. Never crash the page or block healthy venues.
  2. Set `dataStatus: "offline"` (`Offline / Geo-restricted`) OR, if demo fallback mode is active for that venue, set `dataStatus: "demo_snapshot"` anchored to the live spot index and render the explicit badge **`[DEMO SNAPSHOT — не реальный стакан]`**.
  3. Never label synthetic or fallback orderbooks as `Live`.
