# Design System — coin.im / OptiFlow (December 2026)

Synthesizes proven 2026 design standards: **Tide Guide & Moonlitt** (Apple Design Awards 2026 — scrubbing curves over number walls), **Guitar Wiz** (Apple Design Awards 2026 — differentiate without color alone), **Tara** (UX Design Awards 2026 — zero jargon, clear capital isolation), **Rubrik Aura** (iF Design Award 2026 — calm semantic hierarchy + 3 themes), **Google Flights** (All-In total price + expiry corridor strip), **Polymarket/Kalshi & OptionStrat** (dual payout + probability, P&L heatmap), and **Robinhood Cortex** (Generative UI chips & widgets).

---

## 1. Perceptual OKLCH Token System (3 Themes from Day One)

Theme attribute on `<html>`: `data-theme="dark" | "light" | "high-contrast"`, persisted in `localStorage` with instant zero-flash switch in the top header.

> **Owner review note:** Prompt specifies **Dark** as default for traders, while owner's general site preference is **Light**. Both Dark and Light (+ High-Contrast) are first-class tokens below; default initial theme (`dark` vs `light`) is a single constant in `app/layout.tsx` ready to confirm at Stage 1 review.

| Semantic Token | Dark (Slate-Obsidian) | Light (Crisp Paper) | High-Contrast |
|---|---|---|---|
| `--bg-canvas` | `oklch(0.155 0.012 255)` | `oklch(0.985 0.004 250)` | `oklch(0.08 0 0)` |
| `--bg-surface` | `oklch(0.195 0.014 255)` | `oklch(1.000 0 0)` | `oklch(0.12 0 0)` |
| `--bg-surface-elevated` | `oklch(0.235 0.016 255)` | `oklch(0.962 0.006 250)` | `oklch(0.16 0 0)` |
| `--bg-glass` *(restricted)* | `oklch(0.19 0.015 255 / 0.78)` | `oklch(0.99 0.004 250 / 0.80)` | `oklch(0.10 0 0 / 0.96)` |
| `--border-subtle` | `oklch(0.30 0.015 255)` | `oklch(0.89 0.008 250)` | `oklch(0.62 0 0)` |
| `--border-strong` | `oklch(0.42 0.02 255)` | `oklch(0.76 0.012 250)` | `oklch(0.92 0 0)` |
| `--text-primary` | `oklch(0.96 0.006 250)` | `oklch(0.18 0.015 255)` | `oklch(1.00 0 0)` |
| `--text-secondary` | `oklch(0.75 0.012 250)` | `oklch(0.42 0.016 255)` | `oklch(0.90 0 0)` |
| `--text-muted` | `oklch(0.62 0.012 250)` | `oklch(0.52 0.014 255)` | `oklch(0.82 0 0)` |
| `--accent-primary` | `oklch(0.70 0.14 250)` | `oklch(0.49 0.16 255)` | `oklch(0.82 0.18 240)` |
| `--signal-profit` (`↗`) | `oklch(0.74 0.15 155)` | `oklch(0.46 0.14 155)` | `oklch(0.86 0.20 150)` |
| `--signal-loss` (`↘`) | `oklch(0.70 0.16 25)` | `oklch(0.50 0.18 25)` | `oklch(0.80 0.22 25)` |
| `--signal-warn` (`▲`) | `oklch(0.79 0.14 80)` | `oklch(0.54 0.15 70)` | `oklch(0.90 0.19 95)` |
| `--signal-demo` | `oklch(0.76 0.11 295)` | `oklch(0.48 0.13 295)` | `oklch(0.85 0.16 300)` |

**Contrast Standard:** Every text/surface pair MUST meet WCAG AA `>= 4.5:1` and APCA `Lc >= 60` for body copy / `Lc >= 75` for financial figures (`Lc >= 90` in High-Contrast).

---

## 2. Typography & Numeric Precision

- **UI Sans:** `Hanken Grotesk` (already loaded in `app/layout.tsx`, extend weights `400, 500, 600, 700` + Cyrillic subset `latin, cyrillic`).
- **Numeric / Monospace:** `IBM Plex Mono` (`400, 500, 600`, `latin, cyrillic`) for contract tickers, exact prices, Greeks, and L2 orderbook rows.
- **Mandatory Numeric Discipline:**
  ```css
  .num {
    font-variant-numeric: tabular-nums lining-nums;
    font-feature-settings: "tnum" 1, "lnum" 1;
  }
  ```
  Applied to ALL prices, ROI %, fees, spreads, slippage, OI, volumes, and dates.
- **Type Scale:**
  - Hero Intent input: `18–20px` (weight `400/500`, generous padding, `56px` min-height)
  - Card primary numbers (4 key metrics): `22–26px` (`600`, `tabular-nums`, tight tracking `-0.02em`)
  - Body / explanations / tooltips: `16–18px` (`400`, line-height `1.55`, max reading measure `70ch`)
  - Table cells: `14–15px` (`tabular-nums`, row height `>= 52px`)
  - Micro badges / labels: `12px` (`600`, uppercase only for short codes like `CEX`, `DeFi`, `RFQ`, `USDT`, `ETH`)

---

## 3. Restrained Liquid Glass Boundary

| Surface | Allowed Material |
|---|---|
| Floating Top Navigation Bar | Subtle Liquid Glass (`background: var(--bg-glass); backdrop-filter: blur(14px) saturate(140%)`) |
| Hero AI Forecast Intent Bar | Subtle Liquid Glass frame with crisp 1px `--border-subtle` |
| Hover/Tap Term Tooltips & Popovers | Subtle Liquid Glass with strong contrast border |
| **Top-10 Venue Comparison Table** | **STRICTLY SOLID** (`--bg-surface` / `--bg-surface-elevated`), zero `backdrop-filter` |
| **Payoff Curve & P&L Heatmap** | **STRICTLY SOLID** (`--bg-surface`), crisp gridlines, zero blur |
| **Trade Ticket Drawer & Policy Panel** | **SOLID** (`--bg-surface`) so pre-trade review numerals stay razor sharp |

---

## 4. Layout Grid & Responsive Behavior

- **Max container width:** `1280px`, centered, horizontal padding `24px` desktop / `16px` mobile.
- **Single cohesive vertical workspace (3 clear zones with anchor nav):**
  1. **Zone 1 (Hero):** Intent Bar -> Editable Chips -> Anti-Trap Banner (conditional) -> Top-3 Deal Cards (3-col grid `>=1024px`, 1-col `<1024px`) -> Payoff Curve / P&L Matrix Panel.
  2. **Zone 2 (Top-10 Monitor):** Google Flights Filter Bar (Asset, Put/Call, Expiry Corridor Strip, Strike, Budget `$`) -> Top-10 All-In Comparison Matrix -> Read-Only Institutional Benchmarks Strip (`CME Group`, `Nasdaq IBIT`).
  3. **Zone 3 (AI Agent Sandbox):** 2-column Tara-style split (**Основной портфель — Вне доступа** vs **Изолированный сейф агента**) + Policy Guardrails Constructor + Paper Portfolio Log + Kill-Switch.
- **Mobile `<768px` Rules:**
  - All touch targets `>= 44×44px`.
  - Top-10 comparison table transforms via responsive layout into stacked venue cards (no horizontal page scroll; `document.documentElement.scrollWidth <= window.innerWidth`).
  - Trade Ticket Drawer becomes a full-height bottom/side sheet with sticky primary button.

---

## 5. Component States & Micro-Interactions

- **Streaming Quote Updates:** When a live price ticks up or down, animate ONLY the digit text color softly for `300ms` (`transition: color 300ms ease-out`). Never flash entire table rows.
- **Color-Independent Signals (Guitar Wiz):**
  - Profit / Bullish / Call: `↗` arrow + `+` sign + `--signal-profit`
  - Loss / Bearish / Put: `↘` arrow + `−` sign + `--signal-loss`
  - Warning / Low Liquidity / Trap: `▲` triangle + explicit Russian text label + `--signal-warn`
  - Settlement badges: distinct pill style for `Linear · USDT/USDC` vs outlined amber-accent badge `Inverse · ETH/BTC` (with tooltip explaining coin-collateral behavior).
  - Status badges: `● Live`, `◐ Delayed`, `◇ RFQ`, `◩ Маржинальный`, `⊘ Offline / Geo-restricted`, `⚑ DEMO SNAPSHOT — не реальный стакан`.
- **Interactive Payoff Curve (Tide Guide Style):**
  - Single Y-axis (`Чистая прибыль / убыток, $` + ROI% in scrubbing tooltip — strictly NO dual-axis Y charts).
  - Continuous SVG curve with shaded profit area (`> 0`), muted loss floor (`-cost`), vertical dashed marker for `Текущий спот`, highlighted solid marker for `Ваша цель ($900)`, and diamond marker for `Безубыток`.
  - Pointer/touch scrubbing anywhere along the chart updates exact `Price`, `Date`, `Option Value`, `Net P&L ($)`, and `ROI (%)` in `<16ms`.
- **P&L Heatmap Matrix (OptionStrat Style):**
  - Rows = underlying price levels around spot & target; Columns = dates from `Сегодня` to `Экспирация`.
  - Each cell shows compact signed `$` or `%` (`tabular-nums`) with muted OKLCH tint + clear `+`/`−` sign so it remains readable without relying on color alone.
- **Explicit Anti-Patterns (Prohibited):**
  - No dual-axis Y charts.
  - No radar / spider charts.
  - No glowing neon borders, cyber gradients, or animated Matrix backgrounds.
  - No chatbot message bubbles for forecast analysis.
