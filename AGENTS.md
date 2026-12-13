# coin.im (OptiFlow) — Institutional Quant, Clever Arb & Execution Rules

Crypto options (Top-10) × prediction markets (Top-10 On-Demand + MILP Clever Arb) quant engine, post-trade lifecycle manager, double-entry ledger, closed AI-agent/MCP contour (`ops`, `193.181.215.57`, `coin-im-planner`, `:3216`), and Telegram radar (`@dronbanbot`).

## Core Financial, Determinism & Safety Invariants

- **Decimal/BigInt for money:** Never use IEEE-754 `number`/`float` for order prices, quantities, tick sizes, fees, balances, IDs `> 2^53`, `NegRisk` conversions, `lockCost < 1.00`, or ledger legs — use `decimal.js` / `BigInt` minor units and string-preserving JSON parsing. `float64` is allowed ONLY inside isolated numeric solvers (`Black-76`, `SSVI`, `MJD`, `GEX`, `CVaR`, MILP LP-relaxation) with `Number.isFinite()` guards and exact `Decimal` post-verification.
- **Zero-LLM in Risk/Ledger/Execution:** ReadAgent is strictly read-only & quarantined; deterministic `RiskEngine`, `OracleBasisGate`, `MarginAdlEngine`, `DoubleEntryLedger`, `CleverArbMilp`, and on-chain ERC-7715 enforcers validate 100% of intents.
- **6 Rules of DST Determinism:** Inside core execution, orderbook, and ledger modules: (1) injected `Clock` only (no `Date.now()`); (2) seeded RNG only; (3) no raw ambient async/threads in pure state transitions; (4) abstract I/O; (5) deterministic key iteration; (6) explicit completion queues.
- **DRY_RUN = true by default:** No real order placement without explicit env opt-in, Pre-Trade Gate, armed Dead Man's Switch, Post-Outage Refill Guard (`>=85%`), Oracle/Basis Gate, Margin/ADL Buffer (`MM <= 70%`), and Shadow-to-Live Gate.
- **No Fake Zero-Loss Arb:** Never badge a trade `Zero-Loss (Tier-A)` if any point on `[0 .. 3*S0]` has negative net payout after fees, if payoff types (`One-Touch` vs `European`) or expiry (`>15m`) mismatch, if `OracleRiskTier == 3`, or if `NegRisk` buckets fail Partition Completeness.
- **Polymarket V2 vs V3 Split:** Always detect per-market `CTFExchangeV2` (EIP-712 `version: "2"`, `clobTokenIds`) vs `Protocol V2 / ExchangeV3` (EIP-712 `version: "3"`, `positionIds`, `pUSD`) before pricing/signing.
- **Zero-Trust MCP & Telegram Bot Safety:** Pin SHA-256 hashes of MCP schemas (`additionalProperties: false`), strip Unicode TAG `U+E0000–U+E007F`, forbid secrets in Form Mode / Git / logs, forbid `chainId == 0` / `createOpenDelegation`. Protect `/api/agent/*`, `/api/mcp`, `/api/ledger/*` with `OPTIFLOW_OPERATOR_KEY` (fail-closed). Accept Telegram commands/callbacks strictly from `TELEGRAM_ALLOWED_USER_IDS`; NEVER call `getUpdates` on shared `@dronbanbot` while `dronban` polls it (use `sendMessage`-only on `@dronbanbot` or a dedicated bot token for polling).
- **UI Discipline:** No Liquid Glass behind price tables/numbers. Strict `tabular-nums`, dual APCA (`|Lc| >= 75` primary, `>= 60` muted) + WCAG 2.2 AA (`>= 4.5:1`), `CLS == 0.00` during ticks, stale WS banner (`>2s`) disabling order CTA.

## Routing & Legacy Preservation

- `/` is OptiFlow; `/old` is legacy homepage. Preserve `/cases/[slug]`, `/cases.json`, `/feed.xml`, `/blog`, `/blog/binance-hot-wallet-incident`, `/crypto-forecasts`, `/insights/[key]`, `/api/status`, `/robots.txt`, `/sitemap.xml`, `/llms.txt`.
- Private APIs: `POST /api/agent/advise`, `POST /api/agent/intent-check`, `POST /api/mcp`, `GET /api/lifecycle/positions`, `POST /api/scan/cross-market`, `POST /api/scan/clever-arb`, `GET /api/ledger/reconcile`, `GET/POST /api/daemon/status`.

## Modular Agent Skills (Load on Demand — No `trigger: glob`)

- `.agents/skills/optiflow-milp-clever-arb/SKILL.md` — MILP static super-replication, Tier-A/Tier-B $\varepsilon$-locks, 5 clever pre-screeners (Butterfly×Bucket, NegRisk Convert + Partition Guard, Double Jackpot, Box vs Dutch-Book, Calendar Barrier Dominance), 4 anti-paper-arb filters.
- `.agents/skills/optiflow-telegram-daemon/SKILL.md` — 2-stage low-burn radar daemon, Telegram Bot API 10.5 (`@dronbanbot` shared `sendMessage`-only guard, topics, expandable blockquotes, `copy_text`), `launchd` + NTP Clock-Drift Watchdog.
- Core skills: `optiflow-risk-math`, `optiflow-venue-traps-2026`, `optiflow-security-audit`, `options-quant-engine`, `cross-market-arbitrage-math`, `prediction-markets-ondemand`, `venue-connectors-protocol`, `quant-surface-gex-mjd`, `position-lifecycle-hedging`, `production-execution-survival`, `award-ux-clarity-2026`.

## Verification & Release

```sh
npm run typecheck && npm run lint && npm test && npm run test:pbt && npm run test:dst && npm run test:contracts && npm run test:security && npm run build
```

Deploy ONLY on explicit owner command (`git push origin main && scripts/deploy/deploy.sh`). Never touch `/etc/coin-im-planner`, `/var/lib/coin-im-*`, `/etc/eth-liq-watch.env`, or other sites' Nginx/Caddy/DNS/certs/mail.
