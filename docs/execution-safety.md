# Production Execution Safety, Two-Phase Saga & MCP Protocol Spec

Modules: `packages/execution-engine/` and `packages/mcp-server/` + Next.js private operator routes (`POST /api/agent/advise`, `POST /api/mcp`, `GET/POST /api/lifecycle/positions`).

---

## 1. Two-Phase Anti-Legging Execution Saga State Machine

```mermaid
stateDiagram-v2
  [*] --> IDLE
  IDLE --> PRE_TRADE_GATE : submit_proposal
  PRE_TRADE_GATE --> ABORTED : Risk / DMS / Outage / Shadow Gate fail
  PRE_TRADE_GATE --> HITL_PENDING : Gate pass (manual approval ON)
  HITL_PENDING --> ABORTED : User declines / timeout
  HITL_PENDING --> LEG1_SUBMITTED : MCP Elicitation accept
  LEG1_SUBMITTED --> ABORTED : Leg 1 FOK/IOC rejected (0 fill)
  LEG1_SUBMITTED --> LEG1_FILLED : Leg 1 filled (thin PM leg)
  LEG1_FILLED --> LEG2_SUBMITTED : Dispatch Leg 2 (deep option RFQ/Combo)
  LEG2_SUBMITTED --> HEDGED : Leg 2 filled within buffer
  LEG2_SUBMITTED --> RECOVERY_UNWIND : Leg 2 failed & unwind loss <= cap
  LEG2_SUBMITTED --> RECOVERY_PERP_HEDGE : Leg 2 failed & unwind illiquid
  RECOVERY_UNWIND --> [*]
  RECOVERY_PERP_HEDGE --> [*]
  HEDGED --> [*]
  ABORTED --> [*]
```

- Every saga step persists an idempotent `clientOrderId` and audit log entry.
- Leg 1 is ALWAYS the thinner/slower leg (Prediction Market `FOK`/`IOC`); Leg 2 is the deep option RFQ/Combo leg.

---

## 2. Risk & Survival Controls Matrix

| Control | Mechanism | Failure Behavior |
|---|---|---|
| **Global Dry-Run Lock** | `DRY_RUN = true` by default unless `OPTIFLOW_LIVE_EXECUTION=1` | Returns signed dry-run payload & audit receipt; zero live order transmission |
| **No Third-Party Middleware** | Self-hosted direct exchange keys only (no SignalPlus-style brokers) | Rejects non-direct broker routes |
| **Dead Man's Switch (DMS)** | Deribit `enable_cancel_on_disconnect` + `set_heartbeat` (handles `14021`), OKX `cancel-all-after`, Binance `countdownCancelAll` + `mmpSet`, Derive `set_cancel_on_disconnect(true)`, Hyperliquid `scheduleCancel` (10/UTC-day quota + stop-order warning) | Pre-Trade Gate blocks Maker orders if DMS is not armed |
| **Post-Outage Refill Guard** | Tracks L2 book depth vs pre-outage median (`tau_90`) | Blocks venue execution until depth recovers `>= 85%` |
| **V2 Protocol Hygiene** | Polymarket Auth v1 vs Exchange v2 + `POLY_1271` + `s`/`ms` timestamps; Kalshi Ed25519/RSA-PSS without query + `IOC` + `/portfolio/events/orders`; Hyperliquid `100000000+10*outcome+side` + zero-trim + lowercase | Hard validation errors on malformed payloads before signing |
| **On-Chain POLA (ERC-7715)** | MetaMask Smart Accounts Kit session key (`allowedTargets`, `allowedSelectors`, `dailyCap`, `validUntil`) | Rejects perpetual EIP-7702 delegations or empty target/selector lists |
| **MCP `2026-07-28` Elicitation** | Streamable HTTP + stdio; `elicitation/create` Form Mode (JSON Schema) & URL Mode | Hard blocks any Form Mode schema asking for `apiKey`/`secret`/`password`/`privateKey`/`seed` |
| **Shadow-to-Live Gate** | 4 levels: `0: Paper` -> `1: Shadow` -> `2: Micro-Live HITL` -> `3: Policy-Capped Auto` | Programmatically locks Level 3 until `>=20` shadow trades, Brier < benchmark, `0` orphan legs, and DMS/Kill-Switch drills passed |

---

## 3. Closed Operator API & AI-Agent Interaction Contour

While the platform runs in closed/private operator mode:
- Set `OPTIFLOW_OPERATOR_KEY` in `/etc/coin-im-planner/planner.env` (never in Git or browser).
- Owner's AI agents (Claude Code, Antigravity, Cursor, Telegram/Python scripts) connect via:
  1. **`POST /api/agent/advise`** (`Authorization: Bearer <OPTIFLOW_OPERATOR_KEY>`): send a natural-language investment question/thesis -> returns deterministic JSON playbook (market GEX/SSVI/MJD regime, ranked entry options across Put/Spread/PM/Lock/Shield, staged position-building plan, Quarter-Kelly sizing, post-trade exit thresholds, and a `DRY_RUN` saga proposal).
  2. **`POST /api/mcp`** (MCP `2026-07-28` Streamable HTTP) or local `npx tsx packages/mcp-server/stdio.ts` (stdio): exposes `advise_investment_idea`, `scan_cross_market_edges`, `get_gex_and_surface_regime`, `simulate_position_lifecycle`, `propose_execution_saga`, `trigger_kill_switch` with Elicitation HITL.
