export type OracleRiskTier = 1 | 2 | 3;

export type OracleSourceKind =
  | "chainlink_60s_twap"
  | "cf_benchmarks_brti"
  | "exchange_30m_twap"
  | "cftc_official_registry"
  | "hypercore_mark_price"
  | "uma_subjective_prose";

export type PayoffPathKind = "european_close" | "one_touch_hit" | "range_bucket";
export type SettlementCurrencyKind = "LINEAR_STABLE" | "INVERSE_COIN";
export type JurisdictionCode = "GLOBAL" | "US" | "EU" | "UK";

export interface OracleAuditInput {
  pmVenue: string;
  optionVenue: string;
  oracleSource: OracleSourceKind;
  pmExpiryUtcIso: string;
  optionExpiryUtcIso: string;
  pmPayoffType: PayoffPathKind;
  optionPayoffType: PayoffPathKind;
  pmSettlementCurrency: SettlementCurrencyKind;
  optionSettlementCurrency: SettlementCurrencyKind;
  annualizedIv: number;
  hasActiveUmaDispute?: boolean;
  hasEventToFilingLag?: boolean;
  jurisdiction?: JurisdictionCode;
  quoteAsset?: string;
  requestedCapitalSharePct?: number;
  nowUtcIso?: string;
}

export interface OracleAuditVerdict {
  oracleTier: OracleRiskTier;
  autonomousArbAllowed: boolean;
  status: "CLEAN" | "BASIS_EXPOSED" | "BLOCKED";
  expiryDeltaMinutes: number;
  basisSizeMultiplier: number; // 0..1 scale-down factor
  venueCounterpartyCapPct: number;
  blockers: string[];
  warnings: string[];
}

export function classifyOracleRiskTier(source: OracleSourceKind): OracleRiskTier {
  switch (source) {
    case "chainlink_60s_twap":
    case "cf_benchmarks_brti":
    case "exchange_30m_twap":
    case "hypercore_mark_price":
      return 1;
    case "cftc_official_registry":
      return 2;
    case "uma_subjective_prose":
      return 3;
  }
}

/**
 * Pre-Trade Oracle, Settlement Basis, Payoff-Path & Regulatory Jurisdiction Gate (Dec 2026).
 */
export function auditOracleAndBasis(input: OracleAuditInput): OracleAuditVerdict {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const oracleTier = classifyOracleRiskTier(input.oracleSource);

  // 1. Oracle Risk Tier & UMA dispute rules
  if (oracleTier === 3) {
    blockers.push(
      "Oracle Risk Tier 3 (субъективная формулировка UMA): автономный арбитраж запрещён.",
    );
  }
  if (input.hasActiveUmaDispute) {
    blockers.push("Обнаружен активный спор UMA DVM (48–96ч заморозки, риск 50/50): вход заблокирован.");
  }
  if (input.hasEventToFilingLag) {
    blockers.push(
      "Разрыв между датой события и датой публикации отчёта (кейс Strategy 32 BTC, июнь 2026): высокий риск спора оракула.",
    );
  }

  // 2. Payoff path & settlement currency compatibility
  if (input.pmPayoffType !== input.optionPayoffType) {
    blockers.push(
      `Несовместимый тип выплаты (${input.pmPayoffType} vs ${input.optionPayoffType}): запрещено объединять Touch и European в безрисковую вилку.`,
    );
  }
  if (input.pmSettlementCurrency !== input.optionSettlementCurrency) {
    warnings.push(
      `Разная валюта расчёта (${input.optionSettlementCurrency} vs ${input.pmSettlementCurrency}): требуется двойной валютный учёт (coin vs USD), это не зеркальный лок.`,
    );
  }

  // 3. Expiry hour/window gap -> Basis Mismatch Penalty
  const tPm = Date.parse(input.pmExpiryUtcIso);
  const tOpt = Date.parse(input.optionExpiryUtcIso);
  const expiryDeltaMinutes =
    Number.isFinite(tPm) && Number.isFinite(tOpt)
      ? Math.abs(tPm - tOpt) / 60_000
      : 0;

  let basisSizeMultiplier = 1;
  if (expiryDeltaMinutes > 15) {
    const dtYears = expiryDeltaMinutes / (365 * 24 * 60);
    const gapVol = Math.max(0.05, input.annualizedIv) * Math.sqrt(dtYears);
    // Shrink max hedge size inversely with gap volatility (14h ETH gap -> ~2.8% 1-sigma -> scale down)
    basisSizeMultiplier = Number(Math.max(0.15, 1 / (1 + 18 * gapVol)).toFixed(3));
    warnings.push(
      `BASIS_EXPOSED: разрыв экспирации ${(expiryDeltaMinutes / 60).toFixed(1)} ч (1σ дрейф ≈ ${(gapVol * 100).toFixed(2)}%). Размер хеджа ограничен до ${(basisSizeMultiplier * 100).toFixed(0)}%.`,
    );
  }

  if (input.oracleSource === "hypercore_mark_price") {
    warnings.push(
      "Hyperliquid HIP-4 рассчитывается по сэмплам mark-price (не OHLCV и не TWAP) — возможен сдвиг на несколько тиков.",
    );
  }

  // 4. Regulatory Counterparty Cap & Geo-Matrix (Dec 2026)
  let venueCounterpartyCapPct = 25;
  const pmLower = input.pmVenue.toLowerCase();
  const optLower = input.optionVenue.toLowerCase();
  const nowMs = input.nowUtcIso ? Date.parse(input.nowUtcIso) : Date.parse("2026-12-13T12:00:00Z");

  // Kalshi NY AG TRO preliminary injunction hearing early Jan 2027 -> tighten cap
  if (pmLower.includes("kalshi")) {
    const janHearingWindow = nowMs >= Date.parse("2026-12-01T00:00:00Z") && nowMs <= Date.parse("2027-01-31T23:59:59Z");
    venueCounterpartyCapPct = janHearingWindow ? 10 : 20;
    warnings.push(
      `Регуляторный лимит Kalshi: потолок доли капитала снижен до ${venueCounterpartyCapPct}% (слушание NY AG в январе 2027).`,
    );
  }

  // Bybit EU winds down USDT services from 2026-12-14 under MiCA
  const dec14Ms = Date.parse("2026-12-14T00:00:00Z");
  if (
    input.jurisdiction === "EU" &&
    (optLower.includes("bybit") || pmLower.includes("bybit")) &&
    (input.quoteAsset ?? "").toUpperCase() === "USDT" &&
    nowMs >= dec14Ms - 24 * 3600 * 1000
  ) {
    blockers.push(
      "Bybit EU сворачивает USDT-сервисы под MiCA с 14 декабря 2026 года: USDT-маршрутизация для EU-аккаунта заблокирована.",
    );
  }

  if (
    input.requestedCapitalSharePct !== undefined &&
    input.requestedCapitalSharePct > venueCounterpartyCapPct
  ) {
    blockers.push(
      `Превышен VenueCounterpartyCap (${input.requestedCapitalSharePct}% > ${venueCounterpartyCapPct}% на ${input.pmVenue}).`,
    );
  }

  const status: OracleAuditVerdict["status"] =
    blockers.length > 0
      ? "BLOCKED"
      : expiryDeltaMinutes > 15 || warnings.length > 0
        ? "BASIS_EXPOSED"
        : "CLEAN";

  return {
    oracleTier,
    autonomousArbAllowed: blockers.length === 0,
    status,
    expiryDeltaMinutes: Number(expiryDeltaMinutes.toFixed(1)),
    basisSizeMultiplier,
    venueCounterpartyCapPct,
    blockers,
    warnings,
  };
}
