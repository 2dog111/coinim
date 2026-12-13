---
name: quant-surface-gex-mjd
description: Arbitrage-free SSVI volatility surface calibration (Gatheral-Jacquier), Durrleman butterfly validator g(k)>=0, Raw SVI projection, Merton Jump-Diffusion fat-tail probabilities with Jump-Tail Sanity Filter, and Dealer GEX / Call-Put Walls / Gamma Flip / VRP regime engine in packages/quant-engine/advanced.
---

# Quant Surface, Jump-Diffusion & Dealer GEX Skill

All volatility surface calibration, jump-tail valuation, and dealer gamma regime calculations live strictly in `packages/quant-engine/advanced`.

## 1. Arbitrage-Free SSVI Volatility Surface (Gatheral-Jacquier)

- Coordinates: log-moneyness `k = ln(K / F(t))`, ATM total variance `theta(t) = sigma_ATM(t)^2 * t`.
- Total implied variance surface:
  `w(k, t) = (theta / 2) * (1 + rho * phi(theta) * k + sqrt((phi(theta) * k + rho)^2 + 1 - rho^2))`
- **Two valid curvature parametrizations with hard static-arbitrage construction guards:**
  1. Power-law: `phi(theta) = eta * theta^(-gamma) * (1 + theta)^(gamma - 1)` — REJECT unless `eta * (1 + |rho|) <= 2` AND `0 < gamma <= 0.5`.
  2. Heston-like: `phi(theta) = (1 / (lambda * theta)) * (1 - (1 - exp(-lambda * theta)) / (lambda * theta))` — REJECT unless `lambda >= (1 + |rho|) / 4`.
- **Calendar arbitrage guard:** enforce `theta(t2) >= theta(t1)` for all `t2 > t1` and interpolate linearly in total variance `w` between expiries.
- **Mandatory Durrleman butterfly validator (`g(k) >= 0`)** across a grid extended 50% beyond listed strike wings:
  `g(k) = (1 - (k * w'(k)) / (2 * w(k)))^2 - (w'(k)^2 / 4) * (1 / w(k) + 0.25) + w''(k) / 2 >= 0`
  Reject any Raw SVI or SSVI slice with `min g(k) < 0` (e.g., Gatheral-Jacquier classic counterexample `a=-0.0410, b=0.1331, m=0.3586, rho=0.3060, sigma=0.4153` yields `min g(k) ≈ -0.0329 < 0`).
- **Exact SSVI -> Raw SVI projection:**
  `(a, b, rho, m, sigma) = (theta*(1 - rho^2)/2, theta*phi/2, rho, -rho/phi, sqrt(1 - rho^2)/phi)`.
- **Breeden-Litzenberger integration:** read smooth option prices from calibrated SSVI slices rather than noisy raw orderbooks.

## 2. Merton Jump-Diffusion (MJD) Fat-Tail Engine

- Dynamics: `dS/S = (r - lambda * kappa)dt + sigma dW + (e^J - 1)dN`, `kappa = exp(mu_J + 0.5 * sigma_J^2) - 1`.
- Poisson-weighted mixture of Black-Scholes (`n = 0..20`) with:
  - `lambdaPrime = lambda * (1 + kappa)`
  - `sigma_n = sqrt(sigma^2 + n * sigma_J^2 / T)`
  - `r_n = r - lambda * kappa + n * ln(1 + kappa) / T`
  - Match total variance when comparing to BS: `sigma_total^2 = sigma^2 + lambda * (mu_J^2 + sigma_J^2)`.
- **Jump-Tail Sanity Filter:** if a prediction market tail looks overpriced vs Gaussian BS (`pmYes > q_BS + 4pp`), compare against `q_MJD`: if `pmYes <= q_MJD * 1.25`, flag **`Ложный перекос: рынок закладывает риск скачка`** so the user never sells underpriced crash insurance.

## 3. Dealer GEX, Call/Put Walls, Gamma Flip & VRP

- Per-strike Net Dealer GEX ($M per 1% spot move; Call positive, Put negative):
  `NetGEX_K = OI_contracts_K * Gamma_K * S^2 * 0.01`
- Identify **Total Net GEX**, **Call Wall** (max positive GEX strike), **Put Wall** (most negative GEX strike), **Gamma Flip** (spot level where cumulative GEX crosses 0), **25Δ Risk Reversal**, and **VRP = IV_30 - RV_30**.
- **Regime modifier for OptiFlow:**
  - `Positive GEX` -> volatility dampening: boost Volatility Shield (Range), vertical spreads, and selling overpriced PM tails.
  - `Negative GEX` -> breakout/trend amplification: boost long Put/Call and One-Touch barriers; warn against short wings.
