import { normCdf, normPdf } from "@/packages/quant-engine";

export interface BinaryPositionInput {
  direction: "below" | "above"; // below = digital put ($1 if S_T <= K), above = digital call
  spot: number;
  strike: number;
  timeYears: number;
  iv: number;
  shares: number; // Number of $1 payout contracts
  rate?: number;
}

export interface BinaryGreeksResult {
  pricePerShare: number;
  positionValueUsd: number;
  deltaPerShare: number; // dV / dS
  gammaPerShare: number; // d^2V / dS^2
  thetaPerDayPerShare: number;
  vegaPer1PctPerShare: number;
  positionDeltaUnderlying: number; // Total Delta in underlying units (e.g. ETH)
  positionGammaUnderlying: number; // Total Gamma (dDelta / dS)
  distanceToStrikePct: number;
  hoursToExpiry: number;
  pinRiskAlert: boolean;
  pinRiskSeverity: "none" | "elevated" | "critical";
  pinRiskMessage: string | null;
}

export interface PortfolioLegGreeks {
  label: string;
  kind: "option" | "prediction_binary" | "perp";
  deltaUnderlying: number;
  gammaUnderlying: number;
  thetaUsdPerDay: number;
  vegaUsdPer1Pct: number;
  pinRiskAlert?: boolean;
}

export interface UnifiedPortfolioGreeks {
  deltaNetUnderlying: number;
  gammaNetUnderlying: number;
  thetaNetUsdPerDay: number;
  vegaNetUsdPer1Pct: number;
  hasPinRiskAlert: boolean;
  legs: PortfolioLegGreeks[];
}

/**
 * Exact analytical Cash-or-Nothing Digital Option Greeks (Prediction Market shares).
 * Digital Put:  V = e^(-rT) * N(-d2), Delta = -e^(-rT)*n(d2)/(S*sigma*sqrt(T)), Gamma = +e^(-rT)*n(d2)*d1/(S^2*sigma^2*T)
 * Digital Call: V = e^(-rT) * N(d2),  Delta = +e^(-rT)*n(d2)/(S*sigma*sqrt(T)), Gamma = -e^(-rT)*n(d2)*d1/(S^2*sigma^2*T)
 */
export function computeBinaryOptionGreeks(input: BinaryPositionInput): BinaryGreeksResult {
  const { direction, spot, strike, timeYears, iv, shares, rate = 0.04 } = input;
  const safeT = Math.max(1e-7, timeYears);
  const sqrtT = Math.sqrt(safeT);
  const sigmaSqrtT = Math.max(1e-8, iv * sqrtT);
  const discount = Math.exp(-rate * safeT);

  const d1 = (Math.log(spot / strike) + (rate + 0.5 * iv * iv) * safeT) / sigmaSqrtT;
  const d2 = d1 - sigmaSqrtT;
  const nd2Pdf = normPdf(d2);

  const isPut = direction === "below";
  const pricePerShare = discount * (isPut ? normCdf(-d2) : normCdf(d2));
  const sign = isPut ? -1 : 1;

  const deltaPerShare = (sign * discount * nd2Pdf) / (spot * sigmaSqrtT);
  const gammaPerShare = (-sign * discount * nd2Pdf * d1) / (spot * spot * sigmaSqrtT * sigmaSqrtT);

  // Analytical vega and theta for completeness
  const vegaRaw = (-sign * discount * nd2Pdf * d1) / iv;
  const vegaPer1PctPerShare = vegaRaw / 100;
  const thetaAnnual =
    rate * pricePerShare +
    sign *
      discount *
      nd2Pdf *
      ((Math.log(spot / strike) / (2 * safeT * sigmaSqrtT)) -
        ((rate - 0.5 * iv * iv) / (2 * sigmaSqrtT)));
  const thetaPerDayPerShare = thetaAnnual / 365;

  const positionDeltaUnderlying = deltaPerShare * shares;
  const positionGammaUnderlying = gammaPerShare * shares;
  const distanceToStrikePct = Math.abs((spot - strike) / Math.max(1e-9, strike)) * 100;
  const hoursToExpiry = safeT * 365 * 24;

  const nearStrikeAndExpiry = distanceToStrikePct < 5 && hoursToExpiry < 72;
  const explosiveDelta = Math.abs(positionDeltaUnderlying) >= 5 && hoursToExpiry < 72;
  const pinRiskAlert = nearStrikeAndExpiry || explosiveDelta;
  const pinRiskSeverity: BinaryGreeksResult["pinRiskSeverity"] =
    distanceToStrikePct < 3 && hoursToExpiry < 36
      ? "critical"
      : pinRiskAlert
        ? "elevated"
        : "none";

  const pinRiskMessage = pinRiskAlert
    ? `PIN RISK ALERT: спот в ${distanceToStrikePct.toFixed(1)}% от страйка $${strike} за ${hoursToExpiry.toFixed(0)}ч до экспирации (Δ=${positionDeltaUnderlying.toFixed(2)}, Γ=${positionGammaUnderlying.toFixed(4)}). Рекомендуется досрочное закрытие или Perp-стабилизация.`
    : null;

  return {
    pricePerShare,
    positionValueUsd: pricePerShare * shares,
    deltaPerShare,
    gammaPerShare,
    thetaPerDayPerShare,
    vegaPer1PctPerShare,
    positionDeltaUnderlying,
    positionGammaUnderlying,
    distanceToStrikePct,
    hoursToExpiry,
    pinRiskAlert,
    pinRiskSeverity,
    pinRiskMessage,
  };
}

export function aggregatePortfolioGreeks(legs: PortfolioLegGreeks[]): UnifiedPortfolioGreeks {
  return {
    deltaNetUnderlying: legs.reduce((s, l) => s + l.deltaUnderlying, 0),
    gammaNetUnderlying: legs.reduce((s, l) => s + l.gammaUnderlying, 0),
    thetaNetUsdPerDay: legs.reduce((s, l) => s + l.thetaUsdPerDay, 0),
    vegaNetUsdPer1Pct: legs.reduce((s, l) => s + l.vegaUsdPer1Pct, 0),
    hasPinRiskAlert: legs.some((l) => Boolean(l.pinRiskAlert)),
    legs,
  };
}
