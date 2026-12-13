# coin.im (OptiFlow) — Institutional Quant & Execution Rules

Crypto options (Top-10) × prediction markets (Top-10 On-Demand) quant engine, post-trade lifecycle manager, double-entry ledger, and closed AI-agent/MCP contour (`ops`, `193.181.215.57`, `coin-im-planner`, `:3216`).

## Core Financial, Determinism & Safety Invariants

- **Decimal/BigInt for money:** Never use IEEE-754 `number`/`float` for order prices, quantities, tick sizes, fees, balances, IDs `> 2^53`, or double-entry ledger legs — use `decimal.js` / integer minor units / `BigInt` and string-preserving JSON parsing. `float64` is allowed ONLY inside isolated numeric solvers (`Black-76`, `SSVI`, `MJD`, `GEX`, `CVaR`) with `Number.isFinite()` guards.
- **Zero-LLM in Risk/Ledger/Execution:** Never trust an LLM prompt for risk limits, prices, Greeks, margin buffers, or payouts. ReadAgent is strictly read-only & quarantined; deterministic `RiskEngine`, `OracleBasisGate`, `MarginAdlEngine`, `DoubleEntryLedger`, and on-chain ERC-7715 enforcers validate 100% of intents.
- **6 Rules of DST Determinism:** Inside core execution, orderbook, and ledger modules: (1) injected `Clock` only (no `Date.now()`); (2) seeded RNG only (no `Math.random()`); (3) no raw ambient async/threads in pure state transitions; (4) abstract I/O; (5) deterministic key iteration; (6) explicit completion queues.
- **DRY_RUN = true by default:** No real order placement without explicit env opt-in, Pre-Trade Gate, armed Dead Man's Switch, Post-Outage Refill Guard (`>=85%`), Oracle/Basis Gate, Margin/ADL Buffer (`MM <= 70%`), and Shadow-to-Live Gate.
- **Zero-Trust MCP & Account Abstraction:** Pin SHA-256 hashes of all MCP tool schemas (`additionalProperties: false`, fail-closed on 1-byte drift), strip Unicode TAG `U+E0000–U+E007F`, forbid secrets in Form Mode, forbid `chainId == 0` / `createOpenDelegation` / perpetual EIP-7702. Protect `/api/agent/*` and `/api/mcp` with `OPTIFLOW_OPERATOR_KEY`.
- **UI Discipline:** No Liquid Glass behind price tables, orderbooks, or numbers. Strict `tabular-nums`, dual APCA (`|Lc| >= 75` text/numbers) + WCAG 2.2 AA (`>= 4.5:1`), `CLS == 0.00` during tick stream, stale WS banner (`>2s`) disabling order CTA, explicit Inverse vs Linear separation.

## Routing & Legacy Preservation

- `/` is OptiFlow; `/old` is legacy homepage. Preserve `/cases/[slug]`, `/cases.json`, `/feed.xml`, `/blog`, `/blog/binance-hot-wallet-incident`, `/crypto-forecasts`, `/insights/[key]`, `/api/status`, `/robots.txt`, `/sitemap.xml`, `/llms.txt`.
- Private Agent/MCP APIs: `POST /api/agent/advise`, `POST /api/agent/intent-check`, `POST /api/mcp` (`2026-07-28`), `GET/POST /api/lifecycle/positions`, `POST /api/scan/cross-market`, `GET /api/ledger/reconcile`.

## Modular Agent Skills (Load on Demand — No `trigger: glob`)

- `.agents/skills/optiflow-risk-math/SKILL.md` — Margin asymmetry, ADL shield, yield-collateral stress, Event Variance/Mixture, Multi-Asset Kelly, Rockafellar–Uryasev CVaR, double-entry ledger & auto-reconciliation.
- `.agents/skills/optiflow-venue-traps-2026/SKILL.md` — Dec 2026 API traps across 7 venues (Polymarket V2 14.12, Kalshi V2, Hyperliquid HIP-4, Deribit, OKX SBE v3.0 16.12, Bybit EU 14.12, Derive V3), MMP units, SBE decoding.
- `.agents/skills/optiflow-security-audit/SKILL.md` — Zero-Trust MCP SHA-256 pinning, Unicode TAG sanitizer, IPI read/execute isolation, ERC-7715/EIP-7702 caveats, CEX API hygiene.
- Domain skills: `options-quant-engine`, `cross-market-arbitrage-math`, `prediction-markets-ondemand`, `venue-connectors-protocol`, `quant-surface-gex-mjd`, `position-lifecycle-hedging`, `production-execution-survival`, `award-ux-clarity-2026`.

## Verification & Release

```sh
npm run typecheck && npm run lint && npm test && npm run test:pbt && npm run test:dst && npm run test:contracts && npm run test:security && npm run build
```

Deploy ONLY on explicit owner command (`git push origin main && scripts/deploy/deploy.sh`). Never touch `/etc/coin-im-planner`, `/var/lib/coin-im-*`, other sites' Nginx, DNS, certs, or mail.
