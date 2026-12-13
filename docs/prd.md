# Product Requirements Document (PRD) — coin.im / OptiFlow

**Date:** 2026-12-13  
**Domain:** `https://coin.im` (working product codename: **OptiFlow**)  
**Target Stack:** Next.js 16 App Router + TypeScript + Tailwind CSS + Server-side REST/WS Aggregator (`coin-im-planner`, port `3216` on `aiagentiva` / `ops`).

---

## 1. Mission & Core Value Proposition

Turn crypto options from a market-maker wall of numbers into a 10-second decision workspace where a user without deep quant training immediately understands:

1. **Where to buy right now** — the true **All-In** cost of a Put or Call across the **Top-10 crypto options liquidity venues (December 2026)**, accounting for L2 orderbook depth (VWAP + slippage), exact venue fee caps, and Inverse vs Linear settlement.
2. **Which exact contract fits their personal forecast** — enter a plain-language view (e.g., *«Эфириум через 80 дней будет стоить 900 долларов, бюджет $500»*) and immediately receive three ranked, trap-free contract recommendations with interactive payoff curves and `Price × Date` matrices.
3. **How to safely automate execution later (Phase 2)** — an interactive paper-trading sandbox with strict least-privilege policy guardrails (`POLA`), manual approval ON by default, and an instant kill-switch.

---

## 2. Site Transition & Legacy Preservation on `coin.im`

To replace the previous `coin.im` site cleanly without breaking existing inbound links or search/agent endpoints:

- **`/` (New Primary Product):** OptiFlow crypto options aggregator & AI forecast matcher. None of the previous corporate-fraud cases feed, crypto-forecasts summary, or legacy homepage UI appears on `/`.
- **`/old` (Archived Legacy Homepage):** Moves the previous homepage content (corporate fraud cases feed, crypto forecasts summary block, domain-sale notice, and links to legacy research sections) cleanly under `https://coin.im/old`.
- **Preserved Article & Data URLs (100% unchanged):**
  - `/cases/[slug]` (all 380 published corporate fraud case pages — slugs never change)
  - `/cases.json` and `/feed.xml`
  - `/blog` and `/blog/binance-hot-wallet-incident`
  - `/crypto-forecasts` (all 147 people / 427 dated statements)
  - `/insights/[key]` (private operator traffic insights dashboard)
  - `/api/status`, `/robots.txt`, `/sitemap.xml`, `/llms.txt` (updated to describe the new primary site while keeping article URLs discoverable)
- Secondary navigation links on legacy pages (`/cases/[slug]`, `/blog`, `/crypto-forecasts`) point back to `/old` for the archive list so the new main `/` experience stays uncluttered.

---

## 3. Target Users & Core Jobs-to-Be-Done

- **Directional Crypto Investor (Plain Mode — Default):** Has a concrete price + horizon view (e.g., «ETH -> $900 in 80 days» or «protect 1 ETH against a drop»), wants capped downside (`max loss = option cost`), wants to avoid rookie traps (`Strike = Target`), and needs plain numbers: *Spend / Receive at Target / Net Profit (+ROI%) / Breakeven*.
- **Active Options Trader (Pro Mode):** Compares All-In execution across CEX and DeFi CLOBs for real order sizes, checks `Best Bid/Ask`, `Spread %`, `Mark IV`, Greeks (`Delta/Gamma/Theta/Vega`), `25Δ Skew`, `OI`, `24h Volume`, and L2 depth without opening 10 exchange tabs.
- **Future Agentic Trader (Phase 2 Contour):** Wants an isolated execution rail (CEX trade-only sub-account or DeFi EIP-7702 + ERC-7715 session keys) governed by hard deterministic guardrails outside any LLM prompt.

---

## 4. Phase 1 (MVP) Scope — Three Unified Zones

### Zone 1 (Hero, Above the Fold): AI Forecast Matcher
- **AI Intent Bar:** Large, clean single input with placeholder:  
  *«Опишите ваш прогноз, например: Эфириум через 80 дней будет стоить 900 долларов, бюджет 500$»*
- **Quick Clickable Presets:**
  1. `ETH → $900 за 80 дней ($500)` (canonical reference scenario)
  2. `BTC рост +25% за 30 дней ($1,000)`
  3. `Защитить 1 ETH от падения (-25% за 60 дней)`
- **Editable Interactive Chips** (appear immediately on parse, <16ms local recalculation on edit):
  `[Актив: ETH ($spot)]` `[Цель: $900 (-38.6%)]` `[Горизонт: 80 дн. · ~3 мар 2027]` `[Бюджет: $500]` `[Расчет: Все / USDT·USDC / Монета]`
- **Anti-Trap Guardrail Banner:** Automatically detects the **Strike = Target trap** (e.g. Put `$900` expiring on day 75 pays `$0` = `-100%` if ETH hits `$900`) and clearly explains why strikes above `$900` (`$1,100–$1,300`) work and the trade-off between pre-target expiry (peak ROI, timing risk) vs post-target expiry (time buffer, early Black-Scholes resale on day 80).
- **Top-3 Recommended Contracts Grid:**
  1. **«Макс. доходность»** (peak Net ROI at target)
  2. **«Золотая середина»** (balanced ROI + post-target time buffer + comfortable breakeven)
  3. **«Выше шанс успеха»** (closer-to-spot strike, higher implied probability of profit)
  - Each card shows: Venue logo/name + `Лучшая цена All-In` badge + settlement badge (`USDT`/`USDC` vs `ETH`/`BTC`), human title (*«Put $1,100 · до 26 мар 2027 (продажа на 80-й день)»*), **4 large tabular metrics** (`Потрачу всего`, `Получу при цели`, `Чистая прибыль (+ROI%)`, `Безубыток`), market-implied probability bar, liquidity depth indicator, and two actions: **Сравнить 10 бирж** and **Подготовить сделку (Агент / Демо)**.
- **Interactive Payoff Curve + P&L Matrix:**
  - Tabs: `График прибыли` (Tide Guide smooth interactive scrubbing curve) and `Таблица Цена × Дата` (OptionStrat color+text heatmap).
  - Interactive Date slider (`Сегодня` -> `Экспирация`), IV shift slider (for post-target early-exit sensitivity), and fixed target-price marker (`$900`).

### Zone 2: Top-10 Venues All-In Monitor
- **Google Flights–style Filter Bar:** Asset selector (`BTC`, `ETH`, `SOL`, `XRP`, `HYPE`, etc.), direction (`Put — на падение` / `Call — на рост`), **expiry date corridor strip** with mini price & liquidity indicators, strike picker, and **Purchase Budget ($)** input that dynamically recalculates L2 VWAP slippage across every venue.
- **Top-10 Venue Comparison Matrix** (default sort: lowest **All-In Price** first):
  - **Plain Mode columns:** Venue (`CEX`/`DeFi` + `Live`/`Delayed`/`RFQ`/`Demo`/`Offline` status), Settlement currency (`Linear USDT/USDC` vs `Inverse BTC/ETH` with dual-accounting warning), All-In price per 1 option (plus savings in `$` / `%` vs market average), Venue fee (with exact cap applied), L2 Slippage for user's budget, Available book depth (`$`), Action button (`Подготовить ордер` / `Открыть площадку`).
  - **Pro Mode adds:** `Best Bid / Best Ask`, `Spread %`, `Mark IV %`, `Delta`, `Theta/day`, `Gamma`, `Vega`, `Open Interest`, `24h Volume`, and expandable L2 orderbook ladder.
  - **Mobile `<768px`:** Automatically transforms rows into clean stacked venue cards with zero horizontal overflow.
- **Institutional Benchmarks Strip (Read-Only «Рыночный ориентир»):** Separate non-executable reference strip for **CME Group** and **Nasdaq IBIT Options** (institutional OI & Put-Call skew context; no direct buy button).

### Zone 3: AI Auto-Buy Agent (Phase 2 Contour — Paper Trading Sandbox)
- **Visual Capital Isolation (Tara + Robinhood Agents pattern):** Explicit split between **Основной портфель (Вне доступа)** and **Изолированный сейф агента (Sub-Account / Smart Session)**.
- **Policy Guardrails Builder (POLA):**
  - Max amount per single trade (`$`)
  - Daily spend cap (`$`)
  - Venue whitelist (checkboxes from Top-10)
  - Allowed strategies: **Long Put / Long Call ONLY** (hard-locked ban on uncovered/naked short options with unlimited loss)
  - Max allowed L2 slippage (`%`)
  - Session expiration (`validUntil`, no perpetual delegations)
  - Toggle: **Подтверждать каждую сделку вручную (ВКЛ по умолчанию)**
  - Prominent **Экстренная остановка (Kill-Switch)** button that freezes all sandbox agent execution immediately.
- **Trade Ticket Drawer (Slide-over):** Opens from any Top-3 card or Top-10 row; displays plain checklist (venue, native contract symbol, settlement mode, max possible loss = total cost, exact fee + cap, L2 fill simulation, policy check pass/fail) and button **Выполнить в песочнице** (records simulated fill in Paper Portfolio without touching real money or keys).

---

## 5. Phase 2 Compatibility Contracts (Built into Phase 1 Architecture)

Phase 1 ships zero live trade execution and requests zero real keys, while defining strict backend interfaces (`ExecutionAdapter`, `RiskEngineGate`, `AgentSessionPolicy`) ready for Phase 2:

| Security Layer | CEX Rail (Deribit, OKX, Bybit, Binance, Delta, Coincall) | DeFi Rail (Derive V3, Paradex, Aevo) |
|---|---|---|
| Capital isolation | Dedicated trade-only sub-account with pre-funded allowance | Cold root wallet untouched by agent |
| Permission scope | Trade-only API key (`Withdrawals: OFF`), server IP allowlist, Ed25519 preferred | EIP-7702 + ERC-7715 Session Keys (`allowedTargets`, `allowedSelectors`, `dailyCap`, `validUntil`) |
| Pre-trade control | Deterministic server `RiskEngineGate` (blocks short/uncovered legs, checks slippage & daily cap) | Mandatory transaction pre-simulation + no perpetual delegations + instant kill-switch revocation |
| Human-in-the-loop | Manual approval ON by default (1-click Web/Telegram confirm) | Manual approval ON by default + supervisor freeze button |

---

## 6. Non-Functional Requirements & Acceptance Criteria

- **Math correctness:** 100% deterministic TypeScript in `packages/quant-engine`; unit tests pass for:
  1. `ETH $1,465 -> $900 / 80d / $500`: Put `$900` (75d) = `-100%` ROI & triggers trap warning; optimizer returns `$1,100–$1,300` positive-ROI strikes and Black-Scholes early-exit valuation for 103d expiry.
  2. Exact fee cap behavior across all configured venues (`0%`, `3.5%`, `7%`, `10%`, `12.5%` + `$0.50` Derive retail).
  3. Thin-vs-deep L2 VWAP proof (`$96.00` thin book loses All-In to `$97.50` deep book).
  4. Inverse vs Linear USD parity + coin ROI amplification + collateral warning.
- **Data honesty:** Real live public feeds connected server-side for Deribit, Bybit, OKX, Binance, Derive V3, Delta Exchange (plus Paradex/Aevo/Coincall where reachable). Geo-blocked or timed-out venues show explicit `Offline / Geo-restricted` or `[DEMO SNAPSHOT — не реальный стакан]` badges.
- **Latency:** Interactive chip/slider/budget recalculation `<16ms` client-side; server-side quote cache TTL `8–15s` with `Promise.allSettled` timeouts (`4–6s` per venue).
- **Quality gates:** `npm run typecheck && npm run lint && npm test && npm run build` exit `0`; browser QA passes in Dark, Light, High-Contrast, and `390px` mobile with zero console errors and zero horizontal scroll.
