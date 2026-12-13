---
name: cross-market-arbitrage-math
description: Deterministic cross-market options x prediction markets math rules for packages/quant-engine/cross-market: Breeden-Litzenberger digital probability, One-Touch Reflection Principle, Super-Replication Put/Call Spread + PM NO (Golden Middle Jackpot), 3-Leg Volatility Shield, Cross-Venue Dutch Book & Monotonicity, PM fee formulas (Kalshi, Polymarket, Predict.fun, Opinion $0.25 floor), Resolution Compatibility Guard, Excess APY, and Quarter-Kelly sizing.
---

# Cross-Market Arbitrage Math Skill

All cross-market probability, fee, arbitrage, and sizing calculations MUST run deterministically in TypeScript under `packages/quant-engine/cross-market` using `decimal.js` for currency/fee boundaries. Never allow an LLM to compute probabilities, payouts, or arbitrage margins.

## 1. Fair Probability Extraction from Options

1. **Breeden-Litzenberger (European Close Probability):**
   - Given live option curve with skew, approximate the digital put at strike `K` using a centered tight vertical spread `[K - dK, K + dK]` (where `dK` is 1%–2% of `K` or nearest listed adjacent strikes):
     `fairDigitalPut(K) = (Put(K + dK) - Put(K - dK)) / (2 * dK)`
     `Q(S_T <= K) = exp(r * T) * fairDigitalPut(K)` (clamped `[0.001, 0.999]`).
   - Mirror for calls: `Q(S_T >= K) = exp(r * T) * (Call(K - dK) - Call(K + dK)) / (2 * dK)`.
2. **One-Touch Barrier Probability (Reflection Principle):**
   - For lower barrier `H < S0` with drift `mu = r - 0.5 * sigma^2`:
     `P(min_{t<=T} S_t <= H) = N((ln(H/S0) - mu*T) / (sigma*sqrt(T))) + (H/S0)^(2*mu/sigma^2) * N((ln(H/S0) + mu*T) / (sigma*sqrt(T)))`
   - For upper barrier `H > S0` (`mu = r - 0.5 * sigma^2`):
     `P(max_{t<=T} S_t >= H) = N((ln(S0/H) + mu*T) / (sigma*sqrt(T))) + (H/S0)^(2*mu/sigma^2) * N((ln(S0/H) - mu*T) / (sigma*sqrt(T)))`
   - Always compute and expose `oneTouchToEuropeanRatio = P_oneTouch / Q_european` (typically `2.0x–2.5x` for OTM crypto barriers).

## 2. Exact Prediction Market Fee Formulas (Dec 2026)

Compute BOTH **Taker** (crossing L2 asks) and **Maker** (resting limit bid/ask, typically `0%` or rebate):
- **Kalshi:** Taker `ceil_cent(0.07 * contracts * P * (1 - P))` (peak `$0.0175/share` at `P = 0.50`). Maker `0%` (or `0.0175` on special series).
- **Polymarket International:** Maker `0%` (+ rebates). Taker `categoryRate * shares * P * (1 - P)`: `0.05` for short 5–15m BTC/finance, `0.01` for standard crypto/macro, `0` for geopolitics.
- **Polymarket US:** Maker `0%`. Taker `0.0695..0.11 * shares * P * (1 - P)`.
- **Predict.fun:** Maker `0%`. Taker `0.02 * min(P, 1 - P) * shares`.
- **Opinion (Opinion.trade):** Maker `0%` (+50% taker fee rebate). Taker `max(0.25, notionalUsd * baseRate * P * (1 - P))` — **MANDATORY `$0.25` minimum fee floor** and `$5` min order!
- **Hyperliquid Outcomes (HIP-4):** `0%` protocol fee (+ optional `deployerFeeScale` builder fee).
- **Limitless Exchange:** Maker `0%` (100% maker rebates), Taker `0.01 * shares * P * (1 - P)`.

## 3. Super-Replication Arbitrage («Golden Middle Jackpot»)

- **Bearish Lock (overpriced PM YES for `S_T <= K_lo`):**
  - Leg 1: Buy `Put(K_hi)` + Sell `Put(K_lo)`, scaled to `1 / (K_hi - K_lo)` underlying units per `$1` max payout.
  - Leg 2: Buy PM `NO` (`1 - YES`) on `S_T <= K_lo`.
  - `lockCost = spreadAllInPerDollar + pmNoAllInPerDollar`.
  - Profitable lock when `lockCost < 1.00`:
    - `guaranteedMinProfitPct = ((1 - lockCost) / lockCost) * 100`
    - `excessApyPct = (Math.pow(1 / lockCost, 365 / days) - 1) * 100 - riskFreeRatePct` (default `riskFreeRatePct = 4%`)
    - `goldenMiddleJackpotRoiPct`: at `S_T ∈ (K_lo, K_hi)` (e.g. `K_lo + 0.01`), BOTH legs pay (`NO = $1.00` + `Spread ≈ $0.9999`), yielding up to `((2 - lockCost) / lockCost) * 100` (~`+111.4%` for `lockCost = 0.9462`)!
- **Bullish Mirror Lock (overpriced PM YES for `S_T >= K_hi`):**
  - Leg 1: Buy `Call(K_lo)` + Sell `Call(K_hi)`, scaled to `1 / (K_hi - K_lo)`.
  - Leg 2: Buy PM `NO` on `S_T >= K_hi`.

## 4. Three-Leg Volatility Shield (`Call + Put + PM Range`)

- Leg 1: Long OTM Call `K_up` + Leg 2: Long OTM Put `K_down` (total strangle cost `C_strangle`).
- Leg 3: Buy `N = C_strangle / (1 - P_range)` shares of PM Range `[K_down, K_up]` (cost `N * P_range`).
- In sideways flat (`K_down <= S_T <= K_up`): PM pays `N`, offsetting `C_strangle + N * P_range` to **$0 net loss**!
- Compute new breakout breakevens (`K_down - totalCombinedCost`, `K_up + totalCombinedCost`) and compare `P_range` vs options-implied `Q(K_down <= S_T <= K_up)` to report whether the 3-leg shield has true `+EV` or is purely a payoff-profile transformation.

## 5. Five Mandatory Risk & Honesty Guards

1. **Resolution Compatibility Score (0–100%):**
   - `european_close` vs `one_touch_hit` -> **HARD BLOCKER** `status: "INCOMPATIBLE_PAYOFF"` (score `0`, strictly banned from risk-free arbitrage list!).
   - Expiry timestamp gap `|t_opt - t_pm| > 1h` -> downgrade score and tag `QUASI_ARBITRAGE` (`разрыв экспирации X ч · Pin Risk`).
   - Oracle mismatch (Deribit 08:00 UTC 30m TWAP vs HyperCore 06:00 UTC vs Chainlink vs UMA) -> deduct score and display explicit oracle note.
2. **Taker vs Maker Dual Computation:** Every arbitrage opportunity MUST report both `taker` and `maker` net profit/APY.
3. **Excess APY & Capital Lockup:** Rank opportunities by `excessApyPct` accounting for 100% upfront cash lockup on PM legs + spread/option cost.
4. **Quarter-Kelly + Legging Guide:** For non-arbitrage `+EV` bets with fair probability `p` and cost `c` (`0 < c < 1`, payout `1`):
   - `fullKelly = max(0, (p - c) / (1 - c))`
   - `halfKelly = fullKelly * 0.5`
   - `quarterKelly = fullKelly * 0.25` (recommended!)
   - Always output leg execution order: execute thinner PM leg FIRST, hedge immediately on deeper options CLOB SECOND, plus `bufferToBreakevenCents`.
5. **30-Minute Tail Reversion Signal:** Flag extreme tail divergences (`fairProb < 0.20` AND `pmYesPrice - fairProb > 0.04`) with tag *«Окно перекоса хвоста (исторически схлопывается за ~30 мин)»*.
