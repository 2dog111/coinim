---
name: award-ux-clarity-2026
description: Strict December 2026 UX/UI clarity checklist modeled on Apple Design Awards 2026 (Tide Guide, Moonlitt, Guitar Wiz), UX Design Awards 2026 (Tara), iF Design Award 2026 (Rubrik Aura), Webby 2026, Google Flights, Polymarket/Kalshi, OptionStrat, and Robinhood Cortex. Load before designing or editing UI components, CSS tokens, charts, tables, or drawers.
---

# Award UX Clarity 2026 Skill

Turn crypto options from a market-maker wall of numbers into a calm, 10-second decision tool.

## 1. Progressive Disclosure (Plain Mode vs Pro Mode)

- Header includes a persistent mode switch: **Понятный режим (default)** ↔ **Pro-режим**.
- **Plain Mode** uses human language with 1–2 sentence hover/tap micro-tooltips on every financial term:
  - Put -> «Ставка на падение (Put)»
  - Call -> «Ставка на рост (Call)»
  - Expiry -> «Дата закрытия (Экспирация)»
  - Breakeven -> «Цена старта прибыли (Безубыток)»
  - Max Loss -> «Макс. риск = стоимость покупки»
- **Pro Mode** smoothly reveals technical columns without changing page architecture: `Best Bid / Ask`, `Spread %`, `Mark IV %`, `Delta`, `Gamma`, `Theta/day`, `Vega`, `25Δ Skew`, `Open Interest`, `24h Volume`, and expandable L2 orderbook ladder.

## 2. Generative UI (Prompt-to-Component, Zero Chatbot Walls)

- Free-text forecast entry in the Hero Intent Bar NEVER opens a chat thread or paragraph essay.
- It immediately materializes:
  1. **Editable Interactive Chips** (`[Актив] [Цель] [Горизонт] [Бюджет] [Расчет]`).
  2. **Anti-Trap Guardrail Banner** (when Strike = Target or pre-target expiry timing risk applies).
  3. **Top-3 Deal Cards** (`Макс. доходность`, `Золотая середина`, `Выше шанс успеха`) — each showing **exactly 4 large numbers**: **Потрачу всего** | **Получу при цели** | **Чистая прибыль (+ROI%)** | **Безубыток**, plus venue badge, settlement badge (`USDT/USDC` vs `ETH/BTC`), market-implied probability bar, and liquidity depth bar.
  4. **Interactive Payoff Curve + P&L Heatmap (`Цена × Дата`)** with date slider and target-price marker.
- Manual edits to chips, sliders, budget, or IV shift MUST recalculate locally in `<16ms` with zero extra LLM calls.

## 3. Visual Craft & Data Typography

- **Tabular figures everywhere:** Apply `font-variant-numeric: tabular-nums` (`tabular-nums`) to ALL prices, ROI %, spreads, Greeks, volumes, and countdowns so live updates never jitter column widths.
- **Restrained Liquid Glass:** Subtle `backdrop-filter: blur(...)` translucency is permitted ONLY on:
  - Floating top navigation header
  - AI Forecast Intent Bar
  - Floating tooltips / popovers
  - **STRICTLY FORBIDDEN** behind dense quote tables, Top-10 comparison rows, payoff charts, or P&L heatmaps (use solid, high-contrast OKLCH surfaces there).
- **Anxiety-free streaming updates:** On quote change, apply a soft `300ms` digit text-color fade — NEVER flash entire table rows in neon red/green traffic lights.
- **Differentiate without color alone (Guitar Wiz principle):** Pair every positive/negative P&L and Call/Put direction with explicit glyphs (`↗` / `↘`), distinct badge shapes, and text labels.
- **Banned patterns:** No dual-axis Y charts, no radar/spider charts, no glowing neon borders/cyberpunk gradients, no unrequested boilerplate disclaimers.

## 4. Color Space, Themes & Accessibility

- Define all colors as semantic CSS custom properties in perceptual **OKLCH**.
- Support **3 themes from day one** with instant switcher and persisted preference:
  - **Dark** (calm slate-obsidian trading surface)
  - **Light** (clean crisp paper surface, dark ink)
  - **High-Contrast** (maximum legibility, strong borders, APCA Lc >= 90 / WCAG AAA-grade text)
- Minimum contrast: WCAG AA `>= 4.5:1` (APCA `>= 60` body, `>= 75` financial numerals).
- Touch targets: minimum `44×44px` on all buttons, chips, mode switches, and sliders; visible `:focus-visible` rings; full keyboard navigation (`Tab`, `Enter`, `Escape` for drawers/popovers).
- **Responsive `<768px`:** Top-10 comparison table automatically transforms into stacked venue cards with zero horizontal overflow (`scrollWidth <= innerWidth`).

## 5. Trust & Honest Status Signals

- Separate **Main Portfolio (Out of Reach)** vs **Agent Isolated Vault (Sub-Account / Smart Session)** visually in Zone 3 (Tara + Robinhood Agents pattern).
- Always show explicit provenance badges on venue rows: `Live`, `Delayed`, `RFQ`, `Margin (no upfront premium)`, `Offline / Geo-restricted`, or `[DEMO SNAPSHOT — не реальный стакан]`.
- Keep the **Kill-Switch (Экстренная остановка)** and **Manual Approval ON by default** unmistakably clear in the Agent Sandbox and Trade Ticket Drawer.
