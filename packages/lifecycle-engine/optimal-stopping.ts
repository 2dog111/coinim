export interface OptimalStoppingInput {
  entryCost: number; // e.g. 0.9462 per $1 lock (or $473.10 total)
  mtmExitValue: number; // Current L2 liquidation value net of exit fees, e.g. 0.9880
  targetBasePayout: number; // Guaranteed base payout at expiry, e.g. 1.00
  daysElapsed: number; // e.g. 40
  daysRemaining: number; // e.g. 63
  riskFreeApyPct?: number; // default 4%
  platformPinRiskPremiumPct?: number; // default 5% -> threshold 9%
  minProfitCapturedPct?: number; // default 70%
}

export interface OptimalStoppingDecision {
  action: "TAKE_PROFIT_EARLY" | "HOLD_TO_EXPIRY" | "REVIEW_DRAWDOWN";
  profitCapturedPct: number;
  realizedRoiPct: number;
  realizedApyPct: number;
  marginalRemainingApyPct: number;
  hurdleApyPct: number;
  headlineRu: string;
  explanationRu: string;
}

/**
 * Optimal Stopping Engine for open arbitrage locks, spreads, and directional positions.
 * Compares Realized APY if closed today vs Marginal Remaining APY to hold until expiry.
 */
export function evaluateOptimalStopping(
  input: OptimalStoppingInput,
): OptimalStoppingDecision {
  const {
    entryCost,
    mtmExitValue,
    targetBasePayout,
    daysElapsed,
    daysRemaining,
    riskFreeApyPct = 4.0,
    platformPinRiskPremiumPct = 5.0,
    minProfitCapturedPct = 70,
  } = input;

  const hurdleApyPct = riskFreeApyPct + platformPinRiskPremiumPct;
  const safeElapsed = Math.max(0.5, daysElapsed);
  const safeRemaining = Math.max(0.5, daysRemaining);

  const totalTargetProfit = Math.max(1e-9, targetBasePayout - entryCost);
  const currentProfit = mtmExitValue - entryCost;
  const profitCapturedPct = (currentProfit / totalTargetProfit) * 100;
  const realizedRoiPct = entryCost > 0 ? (currentProfit / entryCost) * 100 : 0;

  const realizedApyPct =
    entryCost > 0 && mtmExitValue > 0
      ? (Math.pow(mtmExitValue / entryCost, 365 / safeElapsed) - 1) * 100
      : 0;

  const marginalRemainingApyPct =
    mtmExitValue > 0 && targetBasePayout > 0
      ? (Math.pow(targetBasePayout / mtmExitValue, 365 / safeRemaining) - 1) * 100
      : 0;

  if (mtmExitValue < entryCost * 0.92) {
    return {
      action: "REVIEW_DRAWDOWN",
      profitCapturedPct,
      realizedRoiPct,
      realizedApyPct,
      marginalRemainingApyPct,
      hurdleApyPct,
      headlineRu: "MTM drawdown — review risk limits",
      explanationRu: `Liquidation value sits below entry (${realizedRoiPct.toFixed(1)}%). Holding to expiry preserves the contractual floor.`,
    };
  }

  if (profitCapturedPct >= minProfitCapturedPct && marginalRemainingApyPct < hurdleApyPct) {
    return {
      action: "TAKE_PROFIT_EARLY",
      profitCapturedPct,
      realizedRoiPct,
      realizedApyPct,
      marginalRemainingApyPct,
      hurdleApyPct,
      headlineRu: "Take profit early and redeploy capital",
      explanationRu: `Captured ${profitCapturedPct.toFixed(1)}% of max profit in ${Math.round(daysElapsed)}d (${realizedApyPct.toFixed(1)}% APY). Holding ${Math.round(daysRemaining)}d for the remainder earns only ${marginalRemainingApyPct.toFixed(1)}% APY — below the ${hurdleApyPct.toFixed(1)}% hurdle.`,
    };
  }

  return {
    action: "HOLD_TO_EXPIRY",
    profitCapturedPct,
    realizedRoiPct,
    realizedApyPct,
    marginalRemainingApyPct,
    hurdleApyPct,
    headlineRu: "Hold position (marginal APY above hurdle)",
    explanationRu: `Captured ${profitCapturedPct.toFixed(1)}% of max profit; remaining APY to expiry (${marginalRemainingApyPct.toFixed(1)}%) beats the ${hurdleApyPct.toFixed(1)}% hurdle.`,
  };
}
