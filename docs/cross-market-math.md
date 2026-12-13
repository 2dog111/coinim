# Cross-Market Quant Math Specification (Options × Prediction Markets)

Deterministic TypeScript implementation: `packages/quant-engine/cross-market/`.  
Zero LLM arithmetic: every probability, spread cost, fee, arbitrage lock, APY, compatibility score, and Kelly fraction is computed in pure TypeScript + `decimal.js`.

---

## 1. Probability Extraction Engines (Engine A)

### 1.1 Breeden–Litzenberger European Close Probability
An event contract paying `$1` if `S_T <= K` at expiry `T` equals a European digital put. Using the option curve with skew (`sigma(K)`):

$$P_{\text{digital}}(K) \approx \frac{P(K + \Delta K) - P(K - \Delta K)}{2\Delta K}, \qquad Q(S_T \le K) = e^{rT} P_{\text{digital}}(K)$$

Symmetrically for `S_T >= K`:

$$Q(S_T \ge K) = e^{rT} \frac{C(K - \Delta K) - C(K + \Delta K)}{2\Delta K}$$

For range buckets `Q(K_down <= S_T <= K_up) = max(0, Q(S_T <= K_up) - Q(S_T <= K_down))`.

### 1.2 Reflection Principle (One-Touch Barrier Probability)
When a prediction market asks *"Will ETH touch $H$ before date $T$?"*, the probability is strictly higher than European close (typically `2.0x–2.5x` for OTM crypto barriers). With drift $\mu = r - \frac{1}{2}\sigma^2$:

- Lower barrier ($H < S_0$):
$$P\left(\min_{t \le T} S_t \le H\right) = \Phi\left(\frac{\ln(H/S_0) - \mu T}{\sigma\sqrt{T}}\right) + \left(\frac{H}{S_0}\right)^{\frac{2\mu}{\sigma^2}}\Phi\left(\frac{\ln(H/S_0) + \mu T}{\sigma\sqrt{T}}\right)$$
- Upper barrier ($H > S_0$):
$$P\left(\max_{t \le T} S_t \ge H\right) = \Phi\left(\frac{\ln(S_0/H) + \mu T}{\sigma\sqrt{T}}\right) + \left(\frac{H}{S_0}\right)^{\frac{2\mu}{\sigma^2}}\Phi\left(\frac{\ln(S_0/H) - \mu T}{\sigma\sqrt{T}}\right)$$

Reference validation (`ETH = $1,465`, `H = $900`, `ATM IV = 70.5%` with skew):
- `75d` (26 Feb 2027): European close `~9.9%` vs One-Touch `~22.8%` (ratio `~2.31x`).
- `103d` (26 Mar 2027): European close `~13.8%` vs One-Touch `~31.7%` (ratio `~2.29x`).

---

## 2. Prediction Market Fee Engine

Every quote evaluates **both** execution modes (`taker` vs `maker`):

| Venue | Maker Fee | Taker Fee Formula | Special Rules |
|---|---|---|---|
| **Kalshi** | `0%` | `ceil_cent(0.07 * C * P * (1 - P))` | Peak `$0.0175` at `50c`; bid-only book (`yesAsk = 1 - bestNoBid`) |
| **Polymarket Int** | `0%` (+ rebates) | `rate * C * P * (1 - P)` | `rate = 0.05` (finance/short BTC), `0.01` (crypto), `0` (geopolitics) |
| **Polymarket US** | `0%` | `0.0695 * C * P * (1 - P)` | CFTC DCM |
| **Predict.fun** | `0%` | `0.02 * min(P, 1 - P) * C` | UMA + Chainlink |
| **Opinion** | `0%` (+50% rebate) | `max($0.25, notional * baseRate * P * (1 - P))` | Mandatory `$0.25` min fee floor & `$5` min order |
| **Hyperliquid HIP-4** | `0%` | `0%` (+ optional builder fee) | `encoding = 10 * outcome + side`, 06:00 UTC settlement |
| **Limitless** | `0%` (100% rebate) | `0.01 * C * P * (1 - P)` | YES-only book (`noAsk = 1 - yesBid`), HTTP 425 maintenance |

---

## 3. Unified 4-Instrument Forecast Optimizer (Engine B)

Given user forecast (`ETH $1,465 -> $900`, `80d`, `$500`), compares on a single payout scale across scenarios (`Недолет +5%`, `Точно в цель`, `Перелет -20%`, `Экстрим -33%`):
1. **Pure Long Option** (`Put $1,100` / `Call`)
2. **Vertical Spread** (`Bear Put Spread $1,000/$900` or `Bull Call Spread`)
3. **Prediction Market YES/NO** (best of Top-10 PM venues)
4. **Combined Cross-Market Lock / Combo** (when positive edge exists)

---

## 4. Super-Replication Arbitrage «Golden Middle Jackpot» (Engine C)

Trigger (bearish):
$$\text{PM}_{\text{YES}} > \frac{\text{AllInCost}(\text{PutSpread}(K_{\text{hi}}, K_{\text{lo}}))}{K_{\text{hi}} - K_{\text{lo}}} + \text{Fee}_{\text{PM}}$$

With `lockCost = spreadAllInPerDollar + pmNoAllInPerDollar < 1.00`:
- `guaranteedMinProfitPct = ((1 - lockCost) / lockCost) * 100`
- `excessApyPct = ((1 / lockCost)^(365 / days) - 1) * 100 - riskFreeRatePct` (`riskFreeRatePct = 4%`)
- `goldenMiddleJackpotRoiPct`: for `S_T ∈ (K_lo, K_hi)` (e.g. `$900.01`), BOTH legs pay (`NO = $1.00` + `Spread ≈ $0.9999`) -> `((1.9999 - lockCost) / lockCost) * 100` (`+111.4%` at `lockCost = 0.9462`).

Bullish mirror uses `Bull Call Spread (K_lo / K_hi)` + `PM NO (S_T >= K_hi)`.

---

## 5. Three-Leg Volatility Shield (Engine D)

- Leg 1: Long Call `K_up` + Leg 2: Long Put `K_down` -> total cost `C_strangle`.
- Leg 3: Buy `N = C_strangle / (1 - P_range)` shares of Range `[K_down, K_up]` costing `C_range = N * P_range`.
- Inside `[K_down, K_up]`: net payout `N - (C_strangle + C_range) = $0` (zero flat-market decay!).
- Breakout breakevens: `K_down - (C_strangle + C_range)` and `K_up + (C_strangle + C_range)`.
- True `+EV` exists iff `P_range < Q_options(K_down <= S_T <= K_up)` after fees; otherwise explicitly labeled as payoff-profile transformation.

---

## 6. Combinatorial PM Arbitrage & Five Safety Guards (Engines E & F)

- **Cross-Venue Dutch Book:** `BestYesAsk(A) + BestNoAsk(B) + Fees < 1.00` (computed separately for Taker and Maker).
- **Monotonicity Scanner:** flags `Price(S <= K_low) > Price(S <= K_high)` on same expiry, or `Price(OneTouch T_early) > Price(OneTouch T_late)` on same strike.
- **Resolution Compatibility Score (0–100%):**
  - `european_close` vs `one_touch_hit` -> `INCOMPATIBLE_PAYOFF` (score `0`, blocked from risk-free arbitrage).
  - Expiry diff `> 1h` -> `QUASI_ARBITRAGE` with explicit `Pin Risk` hour delta.
- **Quarter-Kelly Sizer:** `fullKelly = max(0, (p - c) / (1 - c))`, `halfKelly = 0.5 * fullKelly`, `quarterKelly = 0.25 * fullKelly`.
- **Legging Order Guide:** thin PM leg FIRST -> deep options spread SECOND + `bufferToBreakevenCents`.
- **30-Min Tail Reversion Signal:** `fairProb < 0.20` and `pmYesPrice - fairProb > 0.04`.

---

## 7. New API Route Specification

### `POST /api/scan/cross-market`
- **Request:** `{ asset: SupportedAsset, budgetUsd: number, targetPrice?: number, horizonDays?: number, executionMode?: "taker" | "maker", minCompatibilityScore?: number, includeDemoFallback?: boolean, forceRefresh?: boolean }`
- **Behavior:** Server-side parallel fan-out across Top-10 Options + Top-10 Prediction Markets (`Promise.allSettled`, `4000ms` timeout per PM venue, `25s` TTL cache), then runs all 6 deterministic cross-market engines.
- **Response:** `{ snapshotAtMs, asset, spotUsd, spotSource, pmVenues, pmContracts, optionsLiveCount, pmLiveCount, unifiedComparison, superReplicationLocks, volatilityShields, dutchBooks, monotonicityViolations, tailSignals }`.
