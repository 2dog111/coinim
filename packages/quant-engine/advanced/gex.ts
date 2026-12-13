import { blackScholesPrice } from "../black-scholes";
import type { NormalizedOptionContract } from "../types";

export type DealerGammaRegime =
  | "positive_dampening"
  | "negative_breakout"
  | "neutral";

export interface GexStrikeBar {
  strike: number;
  callGexUsdM: number;
  putGexUsdM: number;
  netGexUsdM: number;
  totalOiUsd: number;
}

export interface DealerGexProfile {
  asset: string;
  spotUsd: number;
  totalNetGexUsdM: number; // $M per 1% spot move
  regime: DealerGammaRegime;
  regimeLabelRu: string;
  regimeSummaryRu: string;
  callWallUsd: number | null;
  callWallGexUsdM: number;
  putWallUsd: number | null;
  putWallGexUsdM: number;
  gammaFlipUsd: number | null;
  riskReversal25dPct: number; // IV(25d Call) - IV(25d Put) in vol points
  iv30dPct: number;
  rv30dPct: number;
  vrp30dPct: number; // IV_30 - RV_30
  preferredStrategies: string[];
  cautionNote: string;
  strikes: GexStrikeBar[];
}

/**
 * Computes Dealer Gamma Exposure (GEX), Call Wall, Put Wall, Gamma Flip,
 * 25-delta Risk Reversal, and 30d Volatility Risk Premium (VRP = IV30 - RV30).
 * Formula: Net GEX_K = OI_contracts_K * Gamma_K * S^2 * 0.01 (Call +, Put -), in $M.
 */
export function computeDealerGexProfile(
  contracts: NormalizedOptionContract[],
  spotUsd: number,
  options: { rv30dDecimal?: number; nowMs?: number } = {},
): DealerGexProfile {
  const nowMs = options.nowMs ?? Date.now();
  const asset = contracts[0]?.asset ?? "ETH";
  const rv30dDecimal = options.rv30dDecimal ?? (asset === "BTC" ? 0.52 : 0.63);

  const byStrike = new Map<
    number,
    { callGexUsdM: number; putGexUsdM: number; totalOiUsd: number }
  >();

  // Track 25-delta call/put IVs and ~30d ATM IV
  let bestCall25Iv: { dist: number; iv: number } | null = null;
  let bestPut25Iv: { dist: number; iv: number } | null = null;
  let bestAtm30Iv: { dist: number; iv: number } | null = null;

  for (const c of contracts) {
    if (c.dataStatus === "offline" || c.expiryTimestampMs <= nowMs) continue;
    const oiUsd = c.openInterestUsd ?? 0;
    const oiContracts = oiUsd > 0 && spotUsd > 0 ? oiUsd / spotUsd : 0;
    const days = Math.max(0.5, (c.expiryTimestampMs - nowMs) / 86_400_000);
    const iv = c.markIv && c.markIv > 0.05 ? c.markIv : 0.7;

    const bs = blackScholesPrice({
      spot: spotUsd,
      strike: c.strike,
      timeYears: days / 365,
      iv,
      optionType: c.optionType,
    });
    const gamma = c.greeks?.gamma ?? bs.gamma;
    const delta = c.greeks?.delta ?? bs.delta;

    // 25-delta Risk Reversal & 30d ATM IV collection
    if (days >= 15 && days <= 50) {
      if (c.optionType === "call") {
        const d = Math.abs(delta - 0.25);
        if (!bestCall25Iv || d < bestCall25Iv.dist) bestCall25Iv = { dist: d, iv };
      } else {
        const d = Math.abs(delta + 0.25);
        if (!bestPut25Iv || d < bestPut25Iv.dist) bestPut25Iv = { dist: d, iv };
      }
      const atmDist = Math.abs(Math.log(c.strike / spotUsd)) + Math.abs(days - 30) / 100;
      if (!bestAtm30Iv || atmDist < bestAtm30Iv.dist) bestAtm30Iv = { dist: atmDist, iv };
    }

    if (oiContracts <= 0 || gamma <= 0) continue;

    // Net GEX per 1% move in $M: OI_contracts * Gamma * S^2 * 0.01 / 1e6
    const gexUsdM = (oiContracts * gamma * spotUsd * spotUsd * 0.01) / 1_000_000;
    const prev = byStrike.get(c.strike) ?? { callGexUsdM: 0, putGexUsdM: 0, totalOiUsd: 0 };
    if (c.optionType === "call") {
      prev.callGexUsdM += gexUsdM;
    } else {
      prev.putGexUsdM -= gexUsdM;
    }
    prev.totalOiUsd += oiUsd;
    byStrike.set(c.strike, prev);
  }

  const strikes: GexStrikeBar[] = [...byStrike.entries()]
    .map(([strike, v]) => ({
      strike,
      callGexUsdM: v.callGexUsdM,
      putGexUsdM: v.putGexUsdM,
      netGexUsdM: v.callGexUsdM + v.putGexUsdM,
      totalOiUsd: v.totalOiUsd,
    }))
    .sort((a, b) => a.strike - b.strike);

  const totalNetGexUsdM = strikes.reduce((s, b) => s + b.netGexUsdM, 0);

  let callWall: GexStrikeBar | null = null;
  let putWall: GexStrikeBar | null = null;
  for (const bar of strikes) {
    if (bar.callGexUsdM > 0 && (!callWall || bar.callGexUsdM > callWall.callGexUsdM)) {
      callWall = bar;
    }
    if (bar.putGexUsdM < 0 && (!putWall || bar.putGexUsdM < putWall.putGexUsdM)) {
      putWall = bar;
    }
  }

  // Gamma Flip: spot level where Net GEX profile switches sign from negative (put-heavy below) to positive (call-heavy above)
  let gammaFlipUsd: number | null = null;
  let cumulative = 0;
  let prevCum = 0;
  let prevStrike: number | null = null;
  for (const bar of strikes) {
    prevCum = cumulative;
    cumulative += bar.netGexUsdM;
    if (prevStrike !== null && ((prevCum < 0 && cumulative >= 0) || (prevCum > 0 && cumulative <= 0))) {
      const ratio = Math.abs(prevCum) / Math.max(1e-9, Math.abs(prevCum) + Math.abs(cumulative));
      gammaFlipUsd = Number((prevStrike + ratio * (bar.strike - prevStrike)).toFixed(0));
      break;
    }
    prevStrike = bar.strike;
  }
  if (gammaFlipUsd === null && callWall && putWall) {
    gammaFlipUsd = Math.round((callWall.strike + putWall.strike) / 2);
  }

  const regime: DealerGammaRegime =
    totalNetGexUsdM >= 1.5
      ? "positive_dampening"
      : totalNetGexUsdM <= -1.5
        ? "negative_breakout"
        : "neutral";

  const iv30dPct = (bestAtm30Iv?.iv ?? (asset === "BTC" ? 0.58 : 0.705)) * 100;
  const rv30dPct = rv30dDecimal * 100;
  const vrp30dPct = iv30dPct - rv30dPct;
  const riskReversal25dPct =
    bestCall25Iv && bestPut25Iv ? (bestCall25Iv.iv - bestPut25Iv.iv) * 100 : -3.2;

  const regimeLabelRu =
    regime === "positive_dampening"
      ? "Демпфирование волатильности (Позитивная гамма)"
      : regime === "negative_breakout"
        ? "Усиление пробоев (Негативная гамма)"
        : "Нейтральный баланс дилеров";

  const regimeSummaryRu =
    regime === "positive_dampening"
      ? "Маркет-мейкеры гасят резкие движения (продают рост, выкупают просадки). Приоритет: Щит Волатильности (Range), вертикальные спреды и продажа перегретых хвостов на рынках предсказаний."
      : regime === "negative_breakout"
        ? "Дилерское хеджирование ускоряет тренд и пробои. Приоритет: чистые длинные Put/Call, барьеры One-Touch; избегайте коротких непокрытых крыльев."
        : "Баланс гаммы близок к нулю. Выбирайте стратегию строго по All-In цене и перекосу IV/MJD.";

  const preferredStrategies =
    regime === "positive_dampening"
      ? ["Щит Волатильности (Range)", "Вертикальные спреды", "Вилка Put/Call Spread + PM NO"]
      : regime === "negative_breakout"
        ? ["Чистые длинные Put / Call", "Барьерные One-Touch контракты", "Gamma Scalping на пробое"]
        : ["Вертикальные спреды", "Сравнение All-In Топ-20 площадок"];

  const cautionNote =
    regime === "negative_breakout"
      ? "Осторожно с продажей дальних крыльев: при отрицательном GEX пробой Put Wall ускоряет падение."
      : "Следите за переходом спота через Gamma Flip — смена знака гаммы резко меняет волатильность.";

  const topStrikes = [...strikes]
    .sort((a, b) => Math.abs(b.netGexUsdM) - Math.abs(a.netGexUsdM))
    .slice(0, 24)
    .sort((a, b) => a.strike - b.strike);

  return {
    asset,
    spotUsd,
    totalNetGexUsdM,
    regime,
    regimeLabelRu,
    regimeSummaryRu,
    callWallUsd: callWall?.strike ?? null,
    callWallGexUsdM: callWall?.callGexUsdM ?? 0,
    putWallUsd: putWall?.strike ?? null,
    putWallGexUsdM: putWall?.putGexUsdM ?? 0,
    gammaFlipUsd,
    riskReversal25dPct,
    iv30dPct,
    rv30dPct,
    vrp30dPct,
    preferredStrategies,
    cautionNote,
    strikes: topStrikes,
  };
}
