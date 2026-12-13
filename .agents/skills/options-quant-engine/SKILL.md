---
name: options-quant-engine
description: Deterministic crypto options math rules for packages/quant-engine: Black-Scholes pricing and early exit, L2 orderbook VWAP sweep, venue fee caps, Strike=Target trap prevention, and Inverse vs Linear settlement normalization. Load whenever implementing, editing, or testing pricing, optimizer, fee, or payoff calculations.
---

# Options Quant Engine Skill

All financial math MUST live in pure, deterministic TypeScript under `packages/quant-engine` (using `decimal.js` where precision matters for currency/fees/VWAP). Never delegate arithmetic, ROI, breakeven, or Greeks to an LLM.

## 1. All-In Order Execution Price (L2 VWAP + Fees + Caps)

Never rank venues by raw top-of-book `Best Ask`. For a user budget `$B` (in USD):

1. **Sweep L2 asks** (`[[priceUsd, sizeContracts], ...]`, sorted ascending by `priceUsd`) until accumulated spend (including taker fee) fills budget `$B` or book depth is exhausted.
2. Compute exact filled contract count `Q`, fill-weighted average option price `VWAP`, and slippage vs best ask:
   `slippagePct = ((vwap - bestAsk) / bestAsk) * 100`.
3. **Per-contract taker fee with cap:**
   ```ts
   // fee = min(takerRate * spotIndexUsd, feeCapPct * fillPriceUsd)
   // plus optional flat per-trade fee (e.g. Derive V3 retail $0.50 / trade)
   ```
   Verify every venue against its December 2026 fee schedule:
   - **Paradex (retail):** `0%` maker / `0%` taker, cap `0%`. (Pro/API: `0.003%` / `0.035–0.045%`.)
   - **Delta Exchange India:** `0.01%` notional, cap `3.5%` of premium. (Load active Global vs India tier from venue config.)
   - **OKX / Bybit:** `0.02%` maker / `0.03%` taker, cap `7.0%` of premium; delivery/expiry `0.015–0.02%` (OKX dailies `0%`).
   - **Binance European Options:** `0.024%` promo / `0.03%` base, cap `10.0%` of premium; expiry `0.015%`.
   - **Deribit:** `0.03%` notional, cap `12.5%` of premium; expiry `0.015%` (cap `12.5%`); `0 bps` maker promo on daily non-Friday USDC options through `2027-01-31`.
   - **Derive V3:** retail `0.01–0.03%` maker / `$0.50` flat per trade + `0.03–0.04%` taker, cap `12.5%` of premium.
   - **Aevo:** `0.03%` maker / `0.05%` taker, cap `12.5%` of premium.
   - **Coincall:** `0.03%` maker / `0.08%` taker (BTC/ETH), `0.02% / 0.06%` alts; expiry `0.015%` (cap `12.5%`, dailies `0%`).
   - **Kraken Pro:** RFQ quote spread (mark as `RFQ`, do not synthesize CLOB L2 slippage).
4. Account for estimated **delivery/expiry or early-exit closing fee** in Net Payout and Net ROI.
5. **Low-liquidity flag:** Mark contract with `lowLiquidity: true` (`Низкая ликвидность`) if available L2 depth cannot fill `$B` OR bid-ask spread `> 5%`.

## 2. Black-Scholes Valuation & Early Exit

For European crypto options with risk-free rate `r = 0` (standard crypto forward convention, configurable):

- Given spot `S`, strike `K`, time to expiry `T > 0` (years = `days / 365`), annualized volatility `sigma` (mark IV):
  - `d1 = (ln(S / K) + 0.5 * sigma^2 * T) / (sigma * sqrt(T))`
  - `d2 = d1 - sigma * sqrt(T)`
  - `Call = S * N(d1) - K * N(d2)`
  - `Put  = K * N(-d2) - S * N(-d1)`
  - Compute analytical Greeks (`delta`, `gamma`, `thetaPerDay`, `vegaPer1PctIv`) and risk-neutral probability of expiring ITM (`N(d2)` for Call, `N(-d2)` for Put) plus probability of exceeding breakeven.
- **Valuation on user's `targetDate` at `targetPrice`:**
  - If `expiryDate <= targetDate`: intrinsic value at expiry:
    - Put: `max(K - targetPrice, 0)`
    - Call: `max(targetPrice - K, 0)`
  - If `expiryDate > targetDate`: early-exit fair value via Black-Scholes with remaining time `tau = (expiryDate - targetDate) / 365`, `S = targetPrice`, and `sigma_adj = max(0.10, markIv + ivShift)`. Default `ivShift` applies a realistic vol-expansion bump on sharp downside moves (user-adjustable via IV slider, default e.g. `+10%` relative or configurable `+0.00` to `+0.30` absolute, clearly labeled in UI).
  - Never allow valuation below intrinsic value (`max(bsValue, intrinsic)`).

## 3. Natural-Language Scenario Optimizer & Anti-Trap Guardrail

1. Parse user prompt into `ForecastIntent`:
   ```ts
   export interface ForecastIntent {
     asset: "BTC" | "ETH" | "SOL" | "XRP" | "HYPE" | "BNB" | "DOGE" | "AVAX" | "TRX";
     currentSpot: number;
     targetPrice: number;
     targetDate: string; // YYYY-MM-DD
     horizonDays: number;
     direction: "bearish" | "bullish" | "volatile";
     budgetUsd: number;
     settlementPreference: "any" | "stablecoin" | "coin";
     riskProfile: "max_roi" | "balanced" | "high_prob";
     parseSource: "llm" | "deterministic";
   }
   ```
   Always include a fast deterministic RU/EN parser so inputs like `"Эфириум через 80 дней будет стоить 900 долларов, бюджет 500$"` work locally with zero latency and zero API key.
2. **Expiry corridor:** Scan nearest listed expiry BEFORE `targetDate` (warning about timing risk if move happens late) + nearest 2 listed expiries AFTER `targetDate` (valued via Black-Scholes early exit on `targetDate`).
3. **Strike = Target Price Trap Guard:**
   - Detect when a selected or naive strike equals (or lies beyond) `targetPrice` for an expiry `<= targetDate` (e.g. Put `$900` when target is `$900` -> `max(900 - 900, 0) = $0`, `-100%` ROI!).
   - Emit structured `trapWarning` explaining in plain language why strikes ABOVE `$900` (e.g. `$1,100–$1,300` for ETH spot `$1,465` -> `$900`) are required and comparing the nearest pre-target expiry (higher peak ROI, tight timing) vs post-target expiry (time buffer, early-exit resale).
4. **Top-3 Recommendations:** Always return three distinct, non-duplicate cards when liquid contracts exist:
   - `max_roi` (**«Макс. доходность»**): highest Net USD ROI at `targetPrice`/`targetDate` (excluding illiquid traps with 0 depth).
   - `balanced` (**«Золотая середина»**): best composite score combining positive Net ROI, time buffer (`expiryDate > targetDate`), reasonable breakeven, and healthy orderbook depth.
   - `high_prob` (**«Выше шанс успеха»**): closer-to-ATM strike with higher market-implied probability of profit (`> max_roi` probability) and softer breakeven.

## 4. Inverse (Coin-Margined) vs Linear (USDT/USDC) Normalization

- **Linear (Bybit, Binance, Derive V3, Paradex, Coincall, Aevo, Deribit USDC, OKX USD/USDC):** Premium and payoff are directly in USD stablecoins.
- **Inverse (Deribit BTC/ETH, OKX BTC/ETH):** Premium is quoted in coin (`premiumCoin * spotUsd`), and expiry payoff in coin is `max(K - S_T, 0) / S_T` (Put) or `max(S_T - K, 0) / S_T` (Call).
  - USD payout equals `payoffCoin * S_T = max(K - S_T, 0)` (same USD intrinsic per 1 contract as linear), while **coin ROI** on a bearish Put is amplified (`(payoffCoin - costCoin) / costCoin`).
  - Always normalize comparison metrics to **USD** so tables compare apples to apples, while exposing `coinRoiPct` and mandatory warning badge:
    *«Оплата и выплата в ETH/BTC: при падении цены доходность в монете растет быстрее, но свободный залог в этой монете на счете дешевеет в долларах»*.

## 5. Mandatory Verification Tests

1. Reference case: `ETH Spot = $1,465`, `Target = $900`, `Horizon = 80d`, `Budget = $500` -> Put `$900` at 75d yields `-100%` ROI and triggers `Strike = Target` trap warning; optimizer recommends `$1,100–$1,300` strikes with positive Net ROI and valid BS early-exit for 103d expiry.
2. Fee cap boundary tests for Deribit (12.5%), Derive V3 (12.5% + $0.50), Aevo (12.5%), Binance (10%), OKX/Bybit (7%), Delta India (3.5%), Paradex retail (0%).
3. Thin-vs-deep L2 VWAP test: venue with cheaper Best Ask (`$96.00`, thin book) loses on All-In price (`$100.23`) to deeper venue with higher Best Ask (`$97.50`, deep book -> `$97.94`).
4. Inverse vs Linear normalization test verifying identical USD intrinsic + amplified coin ROI + collateral warning flag.
