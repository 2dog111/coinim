---
name: production-execution-survival
description: Production execution & survival protocols in packages/execution-engine and packages/mcp-server: DRY_RUN=true default, Atomic RFQ/Combo (Deribit, Derive V3 20-RFQ quota, OKX), Polymarket CLOB V2 (Auth v1 vs Exchange v2, POLY_1271, s vs ms), Kalshi V2 (Ed25519/RSA-PSS, no query in sig, IOC), Hyperliquid HIP-4 (100000000+10*outcome+side, trim zeros, scheduleCancel 10/day), Two-Phase Anti-Legging Saga, Dead Man's Switch, Post-Outage Refill Guard, ERC-7715 POLA, MCP 2026-07-28 Elicitation, and Shadow-to-Live Graduation Gate.
---

# Production Execution & Survival Skill

## 1. Non-Negotiable Safety Defaults

- `DRY_RUN = true` by default across all execution clients. Never transmit live exchange orders without explicit env opt-in (`OPTIFLOW_LIVE_EXECUTION=1`), passing `PreTradeRiskGate`, active **Dead Man's Switch**, healthy **Post-Outage Guard**, and satisfied **Shadow-to-Live Gate**.
- **Zero third-party execution middleware** (post-SignalPlus Feb 2026 API revocation). Direct self-hosted user credentials only.

## 2. Atomic Option Execution & V2 Prediction Market Connectors

- **Deribit:** Native combo books (`BTC-CS-...`, `BTC-STRG-...`, `BTC-STRD-...`) & Block RFQ (AON, combo fee discount).
- **Derive V3:** Atomic on-chain RFQ (`private/send_rfq` -> `private/poll_quotes` -> EIP-712 `private/execute_quote` + `private/simulate_block_trade`). Enforce **20 RFQ / wallet / UTC day** quota (introduced Nov 10, 2026) and session scopes `block_trade` + `trade:rfq:*`.
- **OKX:** `create-rfq` (with `lmtPx`) + `execute-quote` (50% combo fee discount on smaller notional leg).
- **Polymarket CLOB V2:**
  - L1 Auth EIP-712 `ClobAuthDomain` strictly **`version: "1"`**, `chainId: 137`; L2 HMAC-SHA256 headers.
  - Order signing Exchange domain strictly **`version: "2"`** (April 28, 2026 upgrade).
  - Support `signatureType`: `0` (EOA), `1` (Proxy), `2` (Safe), `3` (`POLY_1271` Deposit Wallet — default since May 4, 2026).
  - Timestamp trap: `POLY_TIMESTAMP` header in **Unix seconds**, `Order.timestamp` in **milliseconds**!
- **Kalshi Trade API V2:**
  - Ed25519 (default Oct 2026) or RSA-PSS SHA256; sign `timestamp_ms + METHOD + /trade-api/v2/path` **WITHOUT query string**!
  - Use `POST /portfolio/events/orders` & `/batched` (legacy `/portfolio/orders` retired June 2026); NO market orders -> use marketable limit with `immediate_or_cancel`; pass `market_ticker` on cancel; parse `orderbook_fp` via `Decimal`; exponential backoff with jitter on 429 (no `Retry-After`).
- **Hyperliquid (Perps + HIP-4):**
  - Dedicated `approveAgent` wallet (trade-only, zero withdrawal rights); send `/info` queries with **main account address**, NOT agent address!
  - Asset indices: Perp `meta`, Spot `10000+idx`, HIP-3 `100000+10000*dex+idx`, **HIP-4 Outcomes `100000000 + 10 * outcome + side`**.
  - No market orders -> marketable limit `Ioc` (`Gtc`/`Alo` maker), `$10` min notional; strip trailing zeros (`"1100"` not `"1100.0"`), lowercase addresses, canonical msgpack order, 100-nonce window & `expiresAfter`.

## 3. Two-Phase Anti-Legging Saga & Survival Shields

- Persistent state machine with idempotent `clientOrderId`:
  `IDLE -> PRE_TRADE_GATE -> HITL_PENDING -> LEG1_SUBMITTED -> LEG1_FILLED -> LEG2_SUBMITTED -> HEDGED | RECOVERY_UNWIND | RECOVERY_PERP_HEDGE | ABORTED`.
- Always execute thinner/slower leg FIRST (usually PM `FOK`/`IOC`); only after confirmed fill submit deep option leg. If Leg 2 fails/slips beyond `Buffer to Breakeven`, automatically transition to `RECOVERY_UNWIND` (if unwind loss <= cap) or `RECOVERY_PERP_HEDGE` + operator alert.
- **Dead Man's Switch (mandatory before any Maker order):** Deribit `enable_cancel_on_disconnect` + `set_heartbeat` (handle error `14021`), OKX `cancel-all-after` (<=1 req/s, `"0"` on clean exit), Binance `countdownCancelAll` + `mmpSet`, Derive `set_cancel_on_disconnect(true)`, Hyperliquid `scheduleCancel` (>=5s ahead, **10/UTC-day limit**, warn that it cancels stop orders too!).
- **Post-Outage Liquidity Refill Guard:** Block execution after any venue outage/book wipe until L2 depth recovers to `>= 85%` of pre-outage median (`tau_90` metric).
- **ERC-7715 POLA:** Require `allowedTargets`, `allowedSelectors`, `dailyCap`, `validUntil` (hard ban on perpetual EIP-7702 delegations).

## 4. MCP Server (`2026-07-28`) & Shadow-to-Live Graduation Gate

- Implement Streamable HTTP + stdio (no deprecated HTTP+SSE or `sampling`).
- Tools: `scan_cross_market_edges`, `get_gex_and_surface_regime`, `simulate_position_lifecycle`, `propose_execution_saga`, `trigger_kill_switch` (+ `advise_investment_idea` for owner's AI agents).
- **MCP Elicitation (`elicitation/create` / `InputRequiredResult`):**
  - Form Mode: structured trade confirmation (`action: "accept" | "decline" | "cancel"`). **HARD BAN on requesting secrets, API keys, private keys, or passwords via Form Mode!**
  - URL Mode: strictly for OAuth / local ERC-7715 wallet signing UI (never auto-opened).
- **4-Level Shadow-to-Live Gate:** Level 0 `Paper` -> Level 1 `Shadow Mode` (live L2 + latency + Brier Score) -> Level 2 `Micro-Live HITL` ($100–$500 cap + mandatory Elicitation) -> Level 3 `Policy-Capped Auto` (unlocked programmatically ONLY after `>=20` shadow trades, Brier < benchmark, `0` orphan legs/reconciliation errors, and passed Kill-Switch + DMS drills).
