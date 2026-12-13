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
      headline: "Несовместимо: One-Touch vs European",
      details: [
        `Механика расчета не совпадает (${input.legAPayoffType} vs ${input.legBPayoffType}).`,
        "Барьерный One-Touch может сработать до экспирации и затем откатиться — безрисковая вилка математически невозможна.",
      ],
    };
  }

  let score = 100;

  // Expiry timestamp gap check (Pin Risk)
  if (expiryDiffHours > 24) {
    score -= 45;
    details.push(
      `Разрыв экспирации ${expiryDiffHours.toFixed(1)} ч (высокий Pin Risk — цена может пересечь страйк между закрытиями).`,
    );
  } else if (expiryDiffHours > 1) {
    const penalty = Math.min(35, Math.round(expiryDiffHours * 4));
    score -= penalty;
    details.push(
      `Квази-арбитраж: разрыв времени экспирации ${expiryDiffHours.toFixed(1)} ч (Pin Risk).`,
    );
  } else {
    details.push("Время экспирации совпадает в пределах 1 часа.");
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
      `Разные оракулы (${input.legAOracle} vs ${input.legBOracle}) — возможен минимальный базис на границе страйка.`,
    );
  } else {
    details.push(`Согласованный источник цены (${input.legAOracle}).`);
  }

  score = Math.max(0, Math.min(100, score));

  if (expiryDiffHours > 1 || score < 85) {
    return {
      score,
      status: "QUASI_ARBITRAGE",
      isArbitrageAllowed: true,
      expiryDiffHours,
      headline: `Квази-арбитраж: разрыв экспирации ${expiryDiffHours.toFixed(1)} ч (Pin Risk)`,
      details,
    };
  }

  return {
    score,
    status: "COMPATIBLE",
    isArbitrageAllowed: true,
    expiryDiffHours,
    headline: `Чистое совпадение правил (${score}%)`,
    details,
  };
}
