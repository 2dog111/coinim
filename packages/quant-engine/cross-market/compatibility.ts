import type { PayoffType, ResolutionCompatibility } from "./types";

export interface CompatibilityInput {
  legAPayoffType: PayoffType;
  legBPayoffType: PayoffType;
  legAExpiryMs: number;
  legBExpiryMs: number;
  legAOracle: string;
  legBOracle: string;
}

/**
 * Engine F1: Resolution Compatibility & Oracle Basis Guard (0-100%).
 * Hard-blocks mixing One-Touch and European contracts into risk-free arbitrage.
 */
export function assessResolutionCompatibility(
  input: CompatibilityInput,
): ResolutionCompatibility {
  const details: string[] = [];
  const expiryDiffHours = Math.abs(input.legAExpiryMs - input.legBExpiryMs) / 3_600_000;

  // Hard Blocker: Payoff type mismatch (e.g., European Close vs One-Touch Hit)
  if (input.legAPayoffType !== input.legBPayoffType) {
    return {
      score: 0,
      status: "INCOMPATIBLE_PAYOFF",
      isArbitrageAllowed: false,
      expiryDiffHours,
      headline: "Blocked: One-Touch vs European mismatch",
      details: [
        `Settlement rules do not match (${input.legAPayoffType} vs ${input.legBPayoffType}).`,
        "A One-Touch barrier can trigger intramonth and revert before expiry — a zero-loss lock is mathematically impossible.",
      ],
    };
  }

  let score = 100;

  // Expiry timestamp gap check (Pin Risk)
  if (expiryDiffHours > 24) {
    score -= 45;
    details.push(
      `Expiry gap of ${expiryDiffHours.toFixed(1)}h (high Pin Risk — spot can cross the strike between settlements).`,
    );
  } else if (expiryDiffHours > 1) {
    const penalty = Math.min(35, Math.round(expiryDiffHours * 4));
    score -= penalty;
    details.push(
      `Quasi-arbitrage: ${expiryDiffHours.toFixed(1)}h expiry gap (Pin Risk).`,
    );
  } else {
    details.push("Expiry timestamps align within 1 hour.");
  }

  // Oracle basis comparison
  const normA = input.legAOracle.toLowerCase();
  const normB = input.legBOracle.toLowerCase();
  const sameOracle =
    normA === normB ||
    (normA.includes("chainlink") && normB.includes("chainlink")) ||
    (normA.includes("deribit") && normB.includes("deribit"));

  if (!sameOracle) {
    score -= 8;
    details.push(
      `Different reference oracles (${input.legAOracle} vs ${input.legBOracle}) — slight basis risk right on the strike.`,
    );
  } else {
    details.push(`Matched reference price source (${input.legAOracle}).`);
  }

  score = Math.max(0, Math.min(100, score));

  if (expiryDiffHours > 1 || score < 85) {
    return {
      score,
      status: "QUASI_ARBITRAGE",
      isArbitrageAllowed: true,
      expiryDiffHours,
      headline: `Quasi-arb: ${expiryDiffHours.toFixed(1)}h expiry gap (Pin Risk)`,
      details,
    };
  }

  return {
    score,
    status: "COMPATIBLE",
    isArbitrageAllowed: true,
    expiryDiffHours,
    headline: `Rules matched (${score}%)`,
    details,
  };
}
