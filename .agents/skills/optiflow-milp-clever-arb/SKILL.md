---
name: optiflow-milp-clever-arb
description: Deterministic MILP Static Super-Replication & bounded micro-risk epsilon-arbitrage solver across Top-10 crypto options x Top-10 prediction markets, including Butterfly/Condor x PM Bucket, NegRiskAdapter.convertPositions with Partition Completeness Guard, Calendar Barrier Dominance, Polymarket V2/V3 routing, and 4 Anti-Paper-Arb filters.
---

# OptiFlow MILP Clever & Low-Risk Arbitrage (Dec 2026)

Load this skill before building or modifying `packages/quant-engine/clever-arbitrage/*` or cross-market multi-leg arbitrage scanners.

## 1. Price Grid & Exact MILP Formulation

- Build a terminal spot grid `S_T in {s_0, ..., s_M}` containing **every kink and discontinuity**:
  - `0`, every option strike `K_j`, every prediction-market bucket boundary `B_k - 0.01`, `B_k`, `B_k + 0.01`, midpoints, and upper tail `3 * S_0`.
- Enforce real venue discrete lot steps and nonlinear fee rules in `Decimal` / `BigInt` verification:
  - Hyperliquid HIP-4: strictly **integer shares** (`1, 2, ...`).
  - OKX: contract multiplier `ctVal` (`0.01 BTC`, `0.1 ETH`).
  - Derive V3: `minimum_amount` + `$0.50` retail base fee + `12.5%` cap.
  - Opinion: `$0.25` taker fee floor (`$5` min order).
  - CEX option fee caps (`3.5%–12.5%`) and PM taker `rate * P * (1 - P)` vs `0%` Maker.
- **Two strict tiers:**
  1. **Tier-A (`Zero-Loss Arbitrage`):** `min_m Pi_net(s_m) >= Delta_min > 0` across ALL grid points `[0 .. 3*S_0]` after ALL entry/settlement fees, `compatibility >= 95%`, `expiryDelta <= 15m`, `OracleRiskTier in {1, 2}`, and complete bucket partition.
  2. **Tier-B (`Bounded Micro-Risk Convex Lock` / $\varepsilon$-Arb):**
     - Worst-case net loss `min_m Pi_net(s_m) >= -epsilon * Capital` (default `epsilon <= 0.8%`, configurable `0%..2%`);
     - Loss probability under calibrated `SSVI + MJD` `< 10%` (`>= 90%` mass non-negative);
     - `EV_net >= +3.5%` and `Excess APY >= +25%`;
     - Asymmetry `Max Jackpot Profit / Max Scratch Loss >= 12 : 1`;
     - `compatibility >= 85%` with explicit basis penalty `sigma * sqrt(DeltaT)`.

## 2. Five Analytical Pre-Screeners -> MILP

1. **Butterfly/Condor × PM Bucket ("Triangle in Rectangle"):**
   - Overpriced PM range `[K1, K3]` -> Buy PM `NO` + Buy Option Butterfly `+1 Call(K1) - 2 Call(K2) + 1 Call(K3)` (or Put Butterfly) centered at `K2 = (K1 + K3)/2`. Outside `[K1, K3]`, `NO` pays `$1`; at center `K2`, Butterfly peak covers `NO=0`; shoulders capped to `<= epsilon` (or `>= 0`).
   - Cheap PM `YES` on `[K1, K3]` -> Buy PM `YES` + capped option spread/condor.
2. **NegRisk Cash-Recycling + Option Tail (`NegRiskAdapter.convertPositions`):**
   - Buying `NO` on `m` overpriced buckets and converting immediately returns `(m - 1)` `pUSD` cash today (`0%` conversion fee) + `1 YES` share on each remaining outcome. Close the remaining distribution gap with a cheap CEX vertical spread.
   - **MANDATORY `Partition Completeness Guard`:** Allow `NegRisk Convert` ONLY if buckets form a 100% gap-free partition of `[0, +inf)` (`< K_min`, contiguous intervals, AND `>= K_max` / `Other`). Missing any tail bucket -> HARD BLOCK!
3. **Optimal Double Jackpot Spread:** Select optimal `(K_1, K_2)` across all 10 option venues maximizing `P_SSVI(K_1 < S_T < K_2) * JackpotPayout` subject to `Guaranteed Min ROI >= 0%`.
4. **Synthetic Box Spread vs Dutch-Book Carry:** Compare implied risk-free rate of European Box (`+C(K1) - P(K1) - C(K2) + P(K2)`) on one clearinghouse against PM full-set Dutch Book / Collateral Return net of lockup cost.
5. **Calendar Barrier Dominance:** Enforce `P(tau_H <= T_1) <= P(tau_H <= T_2)` for `T_1 < T_2`. If `Cost(NO_T1) + Cost(YES_T2) < 1.00`, buying `NO(T_1) + YES(T_2)` guarantees non-negative payoff at `T_1` plus a free live barrier ticket over `[T_1, T_2]`.

## 3. Polymarket V2 vs V3 Router & 4 Anti-Paper-Arb Filters

- **Polymarket Router:** Detect `exchange_version: "v3"` / `positionIds` -> `Protocol V2 / ExchangeV3` (EIP-712 `version: "3"`, `pUSD`, `PositionManager`) vs legacy `clobTokenIds` -> `CTFExchangeV2` (EIP-712 `version: "2"`).
- **4 Mandatory Anti-Paper-Arb Filters:**
  1. `Two-Tick Persistence` (survives 2 consecutive L2 polls separated by `1.8s` with `>= min_executable_usd`, default `$100`).
  2. `Inventory-Ready vs Bridge-Adjusted Profit` (`Ready Now ($)` from current balances vs `After Friction ($)` net of gas/bridge/fees/caps/slippage).
  3. `Strict Compatibility & Oracle Gate` (blocks `One-Touch vs European`, `>15m` gap in Tier-A, `OracleRiskTier == 3`).
  4. `Taker-Now` vs `Smart-Maker` (`Maker 0%` on thin leg + immediate `Taker/RFQ` hedge on deep option venue).
