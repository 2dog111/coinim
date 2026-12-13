---
name: optiflow-risk-math
description: Institutional risk, margin asymmetry, ADL immunity, yield-collateral depeg stress, Event Variance decomposition, Multi-Asset Fractional Kelly, Rockafellar-Uryasev discrete CVaR, and double-entry ledger invariants for OptiFlow (Dec 2026).
---

# OptiFlow Institutional Risk & Ledger Math (Dec 2026)

Load this skill before implementing or modifying risk engines, margin buffers, event volatility models, portfolio sizing, or double-entry accounting.

## 1. Cross-Venue Margin Asymmetry, ADL Shield & Yield-Collateral Stress

- Prediction market legs (Polymarket, Kalshi, Hyperliquid HIP-4) lock 100% cash upfront and freeze MTM profit until settlement (+48–96h on UMA dispute).
- CEX/DEX option/perp hedge legs face instant margin calls and wrong-way collateral risk when backed by yield tokens (`USDe`, `stETH`, `wstETH`, `BUIDL`, `USYC`).
- Official Dec 2026 collateral haircuts:
  - **Deribit (since Jan 13, 2026):** `BTC/ETH/USDC 0%`, `BUIDL/USYC 2%`, `USDT 2% (X:SM)`, `PAXG 2.5% (X:PM) / 5% (X:SM)`, `USDe 5%`, `stETH 7.5%`, `BNB` excluded. Strict wallet split: `Deribit Native` (`stETH/USDe/USYC/BUIDL`) vs `CBBM` (`HYPE/LINK/AAVE/EURC`).
  - **OKX:** `BTC/ETH 2%`, `SOL 3%`, `USDT 0%`, `USDC 0.5%`, `USDe` rejected; Futures spot-margin disabled Nov 24, 2026.
  - **Bybit:** `BTC/ETH 2%`, `SOL 5%`, `USDT/USDC/USDe 0%` (capped); MM and Risk Limit Tier from **Mark Price** (not Entry Price).
- **Dynamic Rebalance Buffer (target `u_max = 0.70`):**
  `Buffer_USDC = max(0, MM_stress / 0.70 - (sum(Q_i * P_{i,stress} * (1 - h_i)) + uPnL_stress))`
  under simultaneous stress (`ETH -25%`, `USDe -15%`, `stETH/ETH -8%`).
- **ADL-Aware Routing:** Prefer Deribit option-listed perps (`BTC, ETH, SOL, XRP, HYPE, AVAX, TRX` — ADL exempt) and OKX hedged priority over naked leveraged Bybit perps (bankruptcy-price close + all active orders cancelled).
- **Reward-Snapshot Awareness:** Deribit `BUIDL` (24h to `20:00 UTC`, 5% fee) and `USDe` (5-min snapshots) accrue on minimum daily equity — block churn transfers.

## 2. Microstructure Defense & Event Variance Decomposition

- **Markouts & VPIN/OBI:** Measure `750ms / 5s / 30s` markouts vs leader venue (`Binance` crypto, `CME ZQ` Fed). Widen/halt Maker quoting when `VPIN > 0.80`, rolling `5s` markout `< 0`, or before scheduled macro releases.
- **Event Variance (additive total variance, NEVER interpolate annual IV linearly across events):**
  `w_total(T2) - w_total(T1) = sigma_diff^2 * (T2 - T1) + sigma_event^2`, where `w(T) = T * IV^2(T)`.
- **Martingale Event Mixture from PM probabilities `p_m`:**
  `A_e = ln(sum(p_m * exp(mu_m + 0.5 * sigma_m^2)))`, `J_e = J_tilde - A_e`, ensuring `|E^Q[exp(J_e)] - 1| < 1e-12`. Compare `sigma_event` vs `sigma_PM` for Variance Wedge.

## 3. Oracle/Basis Audit, Multi-Asset Kelly & Rockafellar–Uryasev CVaR

- **Oracle Risk Tiers:** `Tier 1` deterministic (`Chainlink 60s TWAP`, `CF Benchmarks BRTI`, exchange TWAP); `Tier 2` objective CFTC/official sources; `Tier 3` subjective UMA prose (HARD BLOCK autonomous arbitrage; block active disputes).
- **Basis Mismatch Penalty:** If `|T_opt - T_pm| > 15 min`, mark `BASIS_EXPOSED` and shrink hedge size proportional to `sigma * sqrt(DeltaT)`. Never merge `One-Touch` with `European` or `Inverse Coin` with `Linear Stable`.
- **Crisis Multi-Asset Fractional Kelly:** `w* = lambda * Sigma_stress^-1 * mu` (`lambda = 0.25`, `rho_stress = 0.85`).
- **Exact Discrete Rockafellar–Uryasev CVaR (handles tied losses):**
  `CVaR_alpha(L) = q_alpha + (1 / (1 - alpha)) * E[max(L - q_alpha, 0)]`.
  Mandatory regression check: 96 outcomes of `$0` + 4 outcomes of `$1,000` at `alpha = 0.95` => `VaR = $0`, exact `CVaR = $800.00` (NOT `$40`, NOT `$1,000`).

## 4. Double-Entry Ledger & Auto-Reconciliation

- Immutable bitemporal (`effective_at`, `recorded_at`) double-entry ledger using `Decimal`/minor units.
- Unbreakable invariant per tx and currency: `SUM(debits) == SUM(credits)` (signed `SUM(amount_minor) == 0`), `amount_minor != 0`, composite `(account_id, currency_code)` safety, 3-state idempotency (`absent | in_flight -> 409 | complete`) atomic with balance mutation.
- Model **Deribit 2-step ITM settlement** (Aug 1, 2026): Option -> Strike-Price Future (0 cash flow) -> 30-min TWAP Cash Settlement, and dual-unit coin/USD accounting for Inverse options.
- **Reconciliation identity:** `ReconciliationFailure = [Balance(T1) - Balance(T0) - NetTransfers] - TradingPnL`. Deviation `> 1` minor unit triggers `HALT / REDUCE_ONLY`.

See `references/formulas.md` for canonical equations and benchmark fixtures.
