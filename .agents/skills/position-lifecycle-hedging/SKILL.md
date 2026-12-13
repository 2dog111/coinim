---
name: position-lifecycle-hedging
description: Post-trade position lifecycle engine in packages/lifecycle-engine: Cash-or-Nothing binary option Greeks, explosive Pin Risk detector (<5% distance & <72h to expiry), Optimal Stopping (Realized vs Marginal Remaining APY), Perp Synthetic Delta-Hedge Lock vs direct option close, and Gamma Scalping RV-vs-IV monitor.
---

# Position Lifecycle & Hedging Skill

All post-trade risk, exit-timing, and delta-hedging calculations live in `packages/lifecycle-engine` (deterministic TypeScript + `decimal.js`).

## 1. Unified Portfolio Greeks & Binary Pin Risk Detector

- Model every prediction market share (`$1` payout at `S_T <= K` or `S_T >= K`) as a Cash-or-Nothing digital option:
  - Digital Put price: `e^(-rT) * N(-d2)` | Digital Call price: `e^(-rT) * N(d2)`
  - Analytical Digital Put Delta: `-e^(-rT) * n(d2) / (S * sigma * sqrt(T))`
  - Analytical Digital Put Gamma: `e^(-rT) * n(d2) * d1 / (S^2 * sigma^2 * T)` (flips sign across `d1 = 0`, exploding near strike at expiry!)
  - Analytical Digital Call Delta: `+e^(-rT) * n(d2) / (S * sigma * sqrt(T))`
  - Analytical Digital Call Gamma: `-e^(-rT) * n(d2) * d1 / (S^2 * sigma^2 * T)`
- Sum option legs + binary PM legs into unified portfolio `deltaNet`, `gammaNet`, `thetaNet`, `vegaNet`.
- **Explosive Pin Risk Alert (`PIN_RISK_ALERT`):**
  Trigger whenever `|spot - strike| / strike < 0.05` AND `hoursToExpiry < 72` (or `|binaryDelta| > 5 * baseNotionalRatio`). Report exact early-exit cost and delta-stabilization perp size.

## 2. Optimal Stopping Engine (Early Take-Profit vs Hold)

For an active arbitrage lock, spread, or directional position:
- `mtmExit`: net liquidation value via current L2 bids minus closing fees.
- `realizedApy = (mtmExit / entryCost)^(365 / daysElapsed) - 1`
- `marginalRemainingApy = (targetBasePayout / mtmExit)^(365 / daysRemaining) - 1`
- `profitCapturedPct = (mtmExit - entryCost) / (targetBasePayout - entryCost) * 100`
- Trigger **`TAKE_PROFIT_EARLY`** (`Зафиксировать прибыль досрочно и переложить капитал`) when:
  `profitCapturedPct >= 70%` AND `marginalRemainingApy < (riskFreeRate + platformPinRiskPremium)` (default `4% + 5% = 9%`).

## 3. Perp Synthetic Delta-Hedge Lock & Gamma Scalping Monitor

- **Perp Synthetic Lock:** When an ITM option has wide orderbook spread (`>= 3%`), compare:
  1. Direct option sale cost = `contracts * (mid - bid) + optionTakerFee` (half-spread slippage + fee).
  2. Synthetic lock via liquid Perp (`-deltaNet` notional on Hyperliquid / Bybit / Deribit / OKX) = `perpNotional * (perpHalfSpread + perpTakerFee) + expectedFundingCost(daysRemaining)`.
  Recommend `SYNTHETIC_PERP_LOCK` whenever perp lock saves `>= 25%` of exit friction (can save up to ~85% on deep ITM options!).
- **Gamma Scalping Monitor:** Track realized volatility (`RV`) vs implied volatility (`IV`), required crypto breakeven spread (`IV + 4..8 pp`), and fee-aware delta rebalance band (`0.05..0.12` delta accounting for perp taker fees + 8h funding).
