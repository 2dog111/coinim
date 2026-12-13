# OptiFlow Risk & Quant Reference Formulas (Dec 2026)

1. **Dynamic Rebalance Buffer (`u_max = 0.70`):**
   - `Buffer_USDC = max(0, MM_stress / u_max - (EffectiveCollateral_stress + uPnL_stress))`
   - Benchmark fixture (ETH `$1,465`, `$3,000 USDe` @ `5%` haircut & `-15%` depeg, `$3,000 stETH` @ `7.5%` haircut & `-25%` ETH / `-8%` depeg, Long 6 ETH perp hedge `uPnL = -$2,197.50`, `MM_stress = $2,600`):
     - `USDe_eff = 3000 * 0.85 * 0.95 = $2,422.50`
     - `stETH_eff = 3000 * 0.75 * 0.92 * 0.925 = $1,914.75`
     - `Equity_stress = 2422.50 + 1914.75 - 2197.50 = $2,139.75` (< `$2,600` -> liquidated without buffer!)
     - `Target_Equity = 2600 / 0.70 = $3,714.2857...`
     - `Buffer_USDC = 3714.2857... - 2139.75 = $1,574.54`

2. **Inverse vs Linear Option Delta:**
   - `Delta_coin = Delta_linear - Prem_USD / F`
   - Benchmark (ETH Call `K = $1,400`, `F = $1,465`, `30d`): `Delta_linear ~ 0.6276` vs `Delta_coin ~ 0.5248`.

3. **Event Variance & Martingale Mixture:**
   - `w(T) = T * IV(T)^2`
   - `sigma_event^2 = max(0, (w(T2) - w(T1)) - sigma_diff^2 * (T2 - T1))`
   - `A_e = ln(sum_m p_m * exp(mu_m + 0.5 * sigma_m^2))`
   - `E^Q[exp(J_tilde - A_e)] = 1.000000000000`

4. **Rockafellar–Uryasev Discrete CVaR:**
   - `q_alpha = inf { z : P(L <= z) >= alpha }`
   - `CVaR_alpha(L) = q_alpha + (1 / (1 - alpha)) * mean(max(L_i - q_alpha, 0))`
   - Tied-loss fixture (`96 * $0 + 4 * $1,000`, `alpha = 0.95`): `q_0.95 = 0`, `CVaR_0.95 = 0 + (1/0.05) * (4000/100) = $800.00`.

5. **Multi-Asset Crisis Fractional Kelly:**
   - `Sigma_ij = sigma_i * sigma_j * (i == j ? 1 : rho_stress)`
   - `w* = lambda * Sigma^-1 * mu`
   - Fixture (4 identical assets, `mu = 0.15`, `sigma = 0.45`, `lambda = 0.25`):
     - Naive `rho = 0`: `w_i = 0.25 * 0.15 / 0.45^2 = 18.52%` (`74.07%` total)
     - Stress `rho = 0.85`: `w_i = 0.25 * 0.15 / (0.45^2 * (1 + 3*0.85)) = 5.22%` (`20.87%` total).
