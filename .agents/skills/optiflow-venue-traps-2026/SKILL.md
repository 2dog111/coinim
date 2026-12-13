---
name: optiflow-venue-traps-2026
description: Exhaustive December 2026 API traps, breaking changes (Dec 14 Polymarket/Bybit EU, Dec 16 OKX SBE v3.0), MMP unit conversions, SBE fail-closed decoding, and contract test gates across 7 key venues.
---

# OptiFlow Venue API Traps & Contract Gates (Dec 13, 2026)

Load this skill whenever modifying exchange adapters, SBE decoders, MMP controllers, or orderbook sync logic.

## 1. Seven-Venue Critical Breaking Changes (Dec 2026)

1. **Polymarket V2 (CLOB V2 + Protocol V2 + Data API V2):**
   - `pUSD` collateral (1:1 USDC), EIP-712 `version: "2"`, distinct `verifyingContract` for `standard` vs `neg_risk`.
   - **Dec 14, 2026 breaking change:** `GET /data/orders?asset_id=...` WITHOUT `market` returns HTTP `400`; `associate_trades` field removed.
   - Protocol V2 uses `positionIds` (`exchange_version: "v3"`); Data API v1 retired -> `/v2/*` only; `POST /order` returns `tradeIDs` (not `transactionHashes`).
   - Dynamic `tick_size_change` (`0.01 -> 0.001` at `>0.96` or `<0.04`); conservative `POST /books` chunk size = **50** tokens; Phantom/Ghost Fill protection requires waiting for on-chain `TransferSingle` after `status=matched`; check `ERC-1155` allowance on sells (not `pUSD`).
2. **Kalshi V2:**
   - Legacy `/portfolio/orders` returns `410 Gone` -> use `POST /portfolio/events/orders` & `/batched`, hosts `external-api.kalshi.com` & `external-api-ws.kalshi.com`.
   - Bid-only book: `Best YES Ask = 1 - Best NO Bid` via `Decimal`. Use `*_dollars` (4dp), `*_fp` (2dp), `price_ranges` (no `tick_size`), `latest_expiration_time` (no `expiration_time`).
   - **PEM Trap:** Both PKCS#8 RSA and Ed25519 share `-----BEGIN PRIVATE KEY-----` header — inspect parsed key ASN.1/type, never header string. Sign `timestamp_ms + METHOD + path_without_query`.
   - Handle `X-RateLimit-Reset` (no `Retry-After`), empty `orderbook_snapshot` (`clock: 0`), protocol Ping `0x9` every 10s, and NEVER retry `open_rfq_limit_exceeded` as 429.
3. **Hyperliquid HIP-4:**
   - Bijection `encoding = 10 * outcome + side` (`0=YES, 1=NO`): `#<encoding>` for `l2Book`/`Exchange.order()`, `+<encoding>` for `spotClearinghouseState`.
   - Prices in `(0, 1)` up to 5 decimals; **strictly integer shares**; 100% USDC spot collateral; mark-price settlement samples (not OHLCV/TWAP); auto-settled (no `redeemPositions`); check `deployerFeeScale` (can reach `20x` base fee).
4. **Deribit (Coinbase):**
   - 2-step ITM settlement (Option -> Strike Future -> Cash at `08:00 UTC`).
   - `estimated_liquidation_ratio` removed (Aug 18, 2026) — never read it.
   - Coinbase-routed spot: `reject_post_only: true`, handle `11060`, async trades.
   - Reserve `500` credits (`50ms`) for emergency mass-cancel on `10028`; discount applied AFTER fee cap; enforce Native vs CBBM wallet boundary.
5. **OKX V5:**
   - WS port `8443` retired — forbidden in configs.
   - **Dec 16, 2026 SBE v3.0 prod:** `schemaId = 3`, `tag` is `char16` NUL-padded (`0x00`), root `inTime/outTime`, read `blockLength` from header (never hardcode offsets), fail-closed on `(schemaId, version, templateId)` mismatch, no initial snapshot, `CASH`/`CROSS` only.
   - Multiply contract sizes by `ctVal` (`0.01 BTC`, `0.1 ETH`), handle `54051` (RPI/ELP min notional), WS text `'ping'` `< 20s`.
6. **Bybit V5:**
   - **Dec 14, 2026:** Bybit EU winds down `USDT` services under MiCA -> hard geo-block USDT for `EU` accounts.
   - Block closing option orders inside `08:00 UTC` settlement window; build option chains from per-contract WS `wss://stream.bybit.com/v5/public/option`; MM/Risk Limit Tier from Mark Price.
7. **Derive V3:**
   - Mainnet `api.derive.xyz/v3`; flush cached `QuoteTick` immediately on zero bid/ask side (stale quote trap); handle `11012` (maker min amount), `11015` (MMP frozen), `12001` (empty product type = empty list); **full MMP upsert** (omitted fields reset to `0` = disabled!); include `$0.50` retail base fee and 4 Risk Universe caps.

## 2. Native MMP Unit Table

- **Seconds:** `Deribit` (`interval`, `frozen_time`, omit empty `mmp_group`, Net Transaction Delta = `Delta - MarkPrice`), `Delta Exchange` (`window_interval`, `freeze_interval`, options only).
- **Milliseconds:** `OKX` (`timeInterval`, `frozenInterval`, cancel code `39`), `Bybit V5` (`window`, `frozenPeriod`, 2dp strings, uppercase `baseCoin`), `Derive V3` (`mmp_interval`, `mmp_frozen_time`, full upsert!).

See `references/api-matrix-dec2026.json` for machine-readable contract parameters.
