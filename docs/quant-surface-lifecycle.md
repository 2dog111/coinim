# Quant Volatility Surface, Jump-Diffusion, Dealer GEX & Position Lifecycle Spec

Deterministic TypeScript modules: `packages/quant-engine/advanced/` and `packages/lifecycle-engine/`.

---

## 1. Arbitrage-Free SSVI Volatility Surface (`packages/quant-engine/advanced/ssvi.ts`)

### 1.1 Coordinates & Formula
Given forward $F(t)$, strike $K$, log-moneyness $k = \ln(K / F(t))$, and ATM total variance $\theta(t) = \sigma_{\text{ATM}}^2(t) \cdot t$:

$$w(k, t) = \frac{\theta(t)}{2}\left(1 + \rho\varphi(\theta)k + \sqrt{(\varphi(\theta)k + \rho)^2 + 1 - \rho^2}\right)$$

- **Power-law curvature:** $\varphi(\theta) = \eta \theta^{-\gamma} (1 + \theta)^{\gamma - 1}$ subject to hard construction guard $\eta(1 + |\rho|) \le 2$ and $0 < \gamma \le 0.5$.
- **Heston-like curvature:** $\varphi(\theta) = \frac{1}{\lambda\theta}\left(1 - \frac{1 - e^{-\lambda\theta}}{\lambda\theta}\right)$ subject to $\lambda \ge \frac{1 + |\rho|}{4}$.
- **Calendar arbitrage guard:** $\theta(t_2) \ge \theta(t_1)$ for all $t_2 > t_1$; linear interpolation in total variance $w$ across maturities.
- **Exact SSVI → Raw SVI projection:**
  $$a = \frac{\theta(1-\rho^2)}{2},\quad b = \frac{\theta\varphi}{2},\quad \rho = \rho,\quad m = -\frac{\rho}{\varphi},\quad \sigma = \frac{\sqrt{1-\rho^2}}{\varphi}$$

### 1.2 Durrleman Butterfly Validator
For every slice across a strike grid extended 50% beyond listed wings:

$$g(k) = \left(1 - \frac{kw'(k)}{2w(k)}\right)^2 - \frac{w'(k)^2}{4}\left(\frac{1}{w(k)} + \frac{1}{4}\right) + \frac{w''(k)}{2} \ge 0$$

Any slice with $\min g(k) < 0$ is rejected. Smooth SSVI prices replace noisy raw books inside Breeden-Litzenberger digital probability extraction.

---

## 2. Merton Jump-Diffusion (`packages/quant-engine/advanced/mjd.ts`)

Risk-neutral jump-diffusion with Poisson intensity $\lambda$, log-jump $J \sim \mathcal{N}(\mu_J, \sigma_J^2)$, and compensator $\kappa = e^{\mu_J + \sigma_J^2/2} - 1$:

- Series truncation at $n_{\max} = 20$ gives double-precision convergence.
- Adjusted parameters per jump count $n$: $\lambda' = \lambda(1+\kappa)$, $\sigma_n = \sqrt{\sigma^2 + n\sigma_J^2/T}$, $r_n = r - \lambda\kappa + n\ln(1+\kappa)/T$.
- **Jump-Tail Sanity Filter:** compares PM tail prices against both $Q_{\text{BS}}$ and $Q_{\text{MJD}}$ so legitimate crash pricing is tagged `Ложный перекос: рынок закладывает риск скачка`.

---

## 3. Dealer GEX Radar & Regime Compass (`packages/quant-engine/advanced/gex.ts`)

$$\text{Net GEX}_K = \text{OI}_K \cdot \Gamma_K \cdot S^2 \cdot 0.01 \quad (\text{Call } +, \text{ Put } -)$$

Outputs: `totalNetGexUsdM`, `regime` (`positive_dampening` | `negative_breakout` | `neutral`), `callWall`, `putWall`, `gammaFlip`, `riskReversal25d`, `vrp30d = iv30 - rv30`, and strategy weighting hints for OptiFlow & AI Agent Advisor.

---

## 4. Position Lifecycle Engine (`packages/lifecycle-engine/`)

1. **Unified Portfolio Greeks & Pin Risk (`binary-greeks.ts`):**
   - Cash-or-Nothing analytical $\Delta_{\text{dig}}$ and $\Gamma_{\text{dig}}$ verified against finite differences to $10^{-6}$.
   - `PIN_RISK_ALERT` triggers when $|S - K|/K < 5\%$ and time to expiry $< 72\text{h}$.
2. **Optimal Stopping (`optimal-stopping.ts`):**
   - Computes `realizedApy` vs `marginalRemainingApy` from L2 liquidation value `mtmExit`.
   - Signals `TAKE_PROFIT_EARLY` when profit captured $\ge 70\%$ and `marginalRemainingApy < riskFree + pinRiskPremium`.
3. **Perp Synthetic Delta-Hedge Lock & Gamma Scalping (`perp-hedge.ts`):**
   - Compares direct option exit friction (half-spread + taker fee) vs liquid Perp delta-lock cost (perp fee + spread + expected funding), recommending synthetic lock when cost savings $\ge 25\%$.
   - Computes Gamma Scalping RV-vs-IV breakeven (+4..+8 pp) and optimal rebalance delta bands (`0.05..0.12`).
