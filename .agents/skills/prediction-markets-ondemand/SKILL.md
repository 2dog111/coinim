---
name: prediction-markets-ondemand
description: On-Demand Top-10 prediction markets aggregation protocol (Dec 2026) for lib/prediction-markets: strict no-24/7-WS rule, 4000ms fan-out timeout, 25s TTL cache, Polymarket batch /books + v1/v2 tokens, Kalshi bid-only orderbook_fp (1 - bestNoBid) + KALSHI_PERSONAL_MODE legal gate, Hyperliquid HIP-4 encoding (10*outcome+side), Limitless YES-inversion + HTTP 425, Opinion $0.25 fee floor, and honest degradation.
---

# Prediction Markets On-Demand Protocol Skill

Prediction market scanning runs **STRICTLY On-Demand** (`POST /api/scan/cross-market`) when the user submits a forecast or clicks **«Сканировать 20 площадок сейчас»**. Do NOT run persistent 24/7 WebSocket connections for prediction markets.

## 1. Execution & Cache Discipline

- Server-side parallel fan-out via `Promise.allSettled`.
- Hard per-venue timeout: **`4000ms`**.
- Short in-memory TTL cache: **`25 seconds`** (prevents rate-limit bursts on repeat clicks while keeping snapshots fresh for the 30-minute tail-reversion window).
- Return exact snapshot timestamp (`fetchedAt` -> displayed as `Snapshot HH:MM:SS`) and explicit per-venue status: `live_snapshot`, `rate_limited`, `auth_required`, `geo_restricted`, `demo_snapshot`, or `offline`.
- **Never present synthetic/demo orderbooks as live.**

## 2. Canonical Schema (`NormalizedPredictionContract`)

```ts
export type PredictionVenueId =
  | "polymarket" | "kalshi" | "hyperliquid_hip4" | "limitless"
  | "predict_fun" | "opinion" | "xo_market" | "polymarket_us"
  | "magic_markets" | "gemini_titan";

export type PayoffType = "european_close" | "one_touch_hit" | "range_bucket";

export interface PredictionBookLevel {
  price: number;     // Probability / USD per $1 payout (0.001..0.999)
  sizeShares: number; // Number of $1 payout shares
}

export interface NormalizedPredictionContract {
  id: string;
  venueId: PredictionVenueId;
  venueName: string;
  marketId: string;
  question: string;
  asset: SupportedAsset;
  strikePrice: number;
  upperStrikePrice?: number; // For range_bucket
  direction: "below" | "above" | "range";
  expiryUtc: string; // ISO-8601 UTC
  expiryDate: string; // YYYY-MM-DD
  payoffType: PayoffType;
  oracleSource: string;
  resolutionRuleSummary: string;
  yesBids: PredictionBookLevel[];
  yesAsks: PredictionBookLevel[];
  noBids: PredictionBookLevel[];
  noAsks: PredictionBookLevel[];
  makerFeeRate: number;
  takerFeeModel: "polymarket" | "kalshi" | "predict_fun" | "opinion" | "zero" | "limitless" | "polymarket_us";
  takerCategoryRate?: number;
  minOrderUsd: number;
  minFeeUsd: number;
  dataStatus: "live_snapshot" | "demo_snapshot" | "rate_limited" | "auth_required" | "offline";
  statusNote?: string;
  marketUrl?: string;
  fetchedAt: number;
}
```

## 3. Top-10 Prediction Markets (Dec 2026) — Mandatory API Quirks

### Wave 1 — Keyless Public REST Connectors
1. **Polymarket International (`polymarket`)**:
   - Events/markets discovery: `https://gamma-api.polymarket.com/events?active=true&closed=false&limit=100` (support BOTH v1 `clobTokenIds` AND v2 `positionIds`; NEVER call deprecated Data API v1, use `/v2` if needed).
   - Batch L2 orderbooks in ONE request: `POST https://clob.polymarket.com/books` with `[{ token_id }, ...]` (up to 500 tokens).
   - Fee: Maker `0%`, Taker `categoryRate * shares * P * (1 - P)` (`0.05` finance/short BTC, `0.01` standard crypto, `0` geopolitics).
2. **Kalshi (`kalshi`)**:
   - Host: `https://external-api.kalshi.com/trade-api/v2` (`GET /markets?status=open` and `GET /markets/{ticker}/orderbook`).
   - **CRITICAL PARSER RULE:** Parse `orderbook_fp.yes_dollars` and `orderbook_fp.no_dollars` as decimal strings (legacy integer-cent fields removed!). Kalshi returns **BIDS ONLY**:
     - `yesAsks` are derived from `noBids`: `yesAskPrice = 1 - noBidPrice` (sorted ascending).
     - `noAsks` are derived from `yesBids`: `noAskPrice = 1 - yesBidPrice` (sorted ascending).
   - **LEGAL GATE (Developer Agreement v1.1):** Gate public server caching/redistribution behind `KALSHI_PERSONAL_MODE=1`. When `KALSHI_PERSONAL_MODE` is not enabled on a multi-user public server, mark Kalshi as `auth_required` (`Требуется KALSHI_PERSONAL_MODE / BYOK`) instead of caching/redistributing Kalshi quotes to third parties!
3. **Hyperliquid Outcomes HIP-4 (`hyperliquid_hip4`)**:
   - `POST https://api.hyperliquid.xyz/info` with `{ type: "outcomeMeta" }` and `{ type: "l2Book", coin: "#<encoding>" }`.
   - **CRITICAL ENCODING RULE:** `encoding = 10 * outcome + side` (`side = 0` for YES, `side = 1` for NO). Unified YES/NO book (buying NO at `q` = selling YES at `1 - q`). Daily binaries settle at **06:00 UTC** via HyperCore mark price. Protocol fee `0%` (+ optional `deployerFeeScale`).
4. **Limitless Exchange (`limitless`)**:
   - `GET https://api.limitless.exchange/markets/active?limit=25` and `GET https://api.limitless.exchange/markets/{slug}/orderbook`.
   - **CRITICAL INVERSION RULE:** Book returns **YES side only** -> derive NO side by inverting prices and flipping bid/ask (`noAsk = 1 - yesBid`, `noBid = 1 - yesAsk`). Handle HTTP `425` cleanly as maintenance (`offline` / fallback).

### Wave 2 — Modular Adapters (Keyed / Fallback)
5. **Predict.fun (`predict_fun`)** — `https://api.predict.fun`, Maker `0%`, Taker `0.02 * min(P, 1 - P) * shares`, UMA + Chainlink.
6. **Opinion (`opinion`)** — BNB Chain CLOB OpenAPI, Maker `0%` (+50% rebate), Taker `max($0.25, amount * baseRate * P * (1 - P))`, min order `$5`.
7. **XO Market (`xo_market`)** — Celestia EVM rollup, Chainlink oracle.
8. **Polymarket US (`polymarket_us`)** — `api.polymarket.us`, CFTC DCM, Maker `0%`, Taker `0.0695–0.11 * P * (1 - P)`.
9. **MagicMarkets / TurboFlow (`magic_markets`)** — requires auth header -> mark `auth_required` when unconfigured (or anchored demo snapshot when enabled).
10. **Gemini Titan / OmenX (`gemini_titan`)** — CFTC DCM / Base modular adapter with explicit geo/access status.
