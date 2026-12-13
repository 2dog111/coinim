import Decimal from "decimal.js";

export type MmpVenue = "deribit" | "okx" | "bybit" | "derive_v3" | "delta";

export interface MarkoutSample {
  side: "BUY" | "SELL";
  fillPrice: number;
  leaderMid750ms: number;
  leaderMid5s: number;
  leaderMid30s: number;
}

export interface MicrostructureGuardInput {
  recentMarkouts: MarkoutSample[];
  /** Volume-Synchronized Probability of Informed Trading (0..1) */
  vpin: number;
  /** Bid volume with sturdy-size persistence filter */
  sturdyBidVolume: number;
  /** Ask volume with sturdy-size persistence filter */
  sturdyAskVolume: number;
  /** True during scheduled FOMC/CPI/NFP blackout window */
  isMacroReleaseBlackout?: boolean;
  /** Current lead-lag divergence vs Binance/CME ZQ in bps */
  leaderDivergenceBps?: number;
}

export interface MicrostructureDecision {
  action: "QUOTE_NORMAL" | "WIDEN_AND_SKEW" | "HALT_MAKER_QUOTES";
  rollingMarkout750msBps: number;
  rollingMarkout5sBps: number;
  rollingMarkout30sBps: number;
  obi: number;
  vpin: number;
  spreadMultiplier: number;
  skewBps: number;
  reasons: string[];
}

/**
 * Real-time Maker Microstructure Defense Layer:
 * - Tracks 750ms / 5s / 30s markouts vs leader venue (Binance / CME ZQ)
 * - Enforces VPIN > 0.80 halt (Bartlett/O'Hara & arXiv:2606.04217 findings)
 * - Computes sturdy-size OBI to skew or pull stale quotes before adverse selection
 */
export function evaluateMicrostructureGuard(
  input: MicrostructureGuardInput,
): MicrostructureDecision {
  const reasons: string[] = [];

  const avgMarkoutBps = (pick: (s: MarkoutSample) => number): number => {
    if (input.recentMarkouts.length === 0) return 0;
    let sum = 0;
    for (const s of input.recentMarkouts) {
      const sign = s.side === "BUY" ? 1 : -1;
      const bps = ((pick(s) - s.fillPrice) / Math.max(1e-9, s.fillPrice)) * 10_000 * sign;
      sum += bps;
    }
    return Number((sum / input.recentMarkouts.length).toFixed(2));
  };

  const m750 = avgMarkoutBps((s) => s.leaderMid750ms);
  const m5s = avgMarkoutBps((s) => s.leaderMid5s);
  const m30s = avgMarkoutBps((s) => s.leaderMid30s);

  const totalSturdy = Math.max(1e-9, input.sturdyBidVolume + input.sturdyAskVolume);
  const obi = Number(
    ((input.sturdyBidVolume - input.sturdyAskVolume) / totalSturdy).toFixed(4),
  );

  let action: MicrostructureDecision["action"] = "QUOTE_NORMAL";
  let spreadMultiplier = 1;
  let skewBps = 0;

  if (input.isMacroReleaseBlackout) {
    action = "HALT_MAKER_QUOTES";
    reasons.push("Плановый макрорелиз (FOMC/CPI/NFP): Maker-котировки сняты.");
  }
  if (input.vpin > 0.8) {
    action = "HALT_MAKER_QUOTES";
    reasons.push(`Токсичный поток VPIN=${input.vpin.toFixed(3)} > 0.80: пассивное котирование остановлено.`);
  }
  if ((input.leaderDivergenceBps ?? 0) >= 25) {
    action = "HALT_MAKER_QUOTES";
    reasons.push(
      `Лидер (Binance/CME) ушёл на ${input.leaderDivergenceBps} бп: немедленный pull котировок от adverse selection.`,
    );
  }

  if (action !== "HALT_MAKER_QUOTES") {
    if (m5s < 0) {
      action = "WIDEN_AND_SKEW";
      spreadMultiplier = Math.max(spreadMultiplier, 1.8);
      reasons.push(`Отрицательный 5с маркаут (${m5s} бп): расширение спреда в 1.8×.`);
    }
    if (Math.abs(obi) > 0.65) {
      action = "WIDEN_AND_SKEW";
      spreadMultiplier = Math.max(spreadMultiplier, 1.5);
      skewBps = Number((obi * 18).toFixed(1));
      reasons.push(`Экстремальный OBI=${obi.toFixed(2)}: односторонний skew ${skewBps} бп.`);
    }
  }

  return {
    action,
    rollingMarkout750msBps: m750,
    rollingMarkout5sBps: m5s,
    rollingMarkout30sBps: m30s,
    obi,
    vpin: Number(input.vpin.toFixed(4)),
    spreadMultiplier,
    skewBps,
    reasons,
  };
}

export interface UnifiedMmpRequest {
  venue: MmpVenue;
  currency: string;
  /** Window duration in seconds (adapter converts to ms where venue requires ms!) */
  windowSeconds: number;
  /** Freeze duration in seconds (0 = manual reset) */
  frozenSeconds: number;
  quantityLimit: string;
  deltaLimit: string;
  vegaLimit?: string;
  maxQuoteQuantity?: string;
  /** Deribit optional group; NEVER pass empty string "" */
  mmpGroup?: string;
  /** Delta Exchange tag mmp1..mmp5 */
  deltaTag?: "mmp1" | "mmp2" | "mmp3" | "mmp4" | "mmp5";
  /** Derive V3 subaccount id */
  subaccountId?: number;
  /** Delta Exchange only supports MMP on options (NOT perps) */
  instrumentKind?: "option" | "perp";
}

export interface NativeMmpPayload {
  venue: MmpVenue;
  endpoint: string;
  timeUnit: "seconds" | "milliseconds";
  payload: Record<string, unknown>;
}

/**
 * Deribit Net Transaction Delta = Option Delta - Mark Price (at trade time).
 */
export function computeDeribitNetTransactionDelta(
  optionDelta: string,
  markPriceInCoin: string,
): string {
  return new Decimal(optionDelta).minus(new Decimal(markPriceInCoin)).toFixed(6);
}

/**
 * Unified Native MMP Config Builder across 5 venues (Dec 2026 specs).
 * Prevents 1000x s/ms confusion, Derive V3 partial-upsert zeroing trap, and empty Deribit mmp_group.
 */
export function buildNativeMmpConfig(req: UnifiedMmpRequest): NativeMmpPayload {
  const baseCoin = req.currency.trim().toUpperCase();
  const qtyDec = new Decimal(req.quantityLimit);
  const deltaDec = new Decimal(req.deltaLimit);
  if (qtyDec.lte(0) || deltaDec.lte(0)) {
    throw new Error("MMP quantityLimit and deltaLimit must be strictly positive (0 disables protection).");
  }

  switch (req.venue) {
    case "deribit": {
      const payload: Record<string, unknown> = {
        currency: baseCoin,
        interval: Math.min(3600, Math.max(0, Math.round(req.windowSeconds))),
        frozen_time: Math.min(3600, Math.max(0, Math.round(req.frozenSeconds))),
        quantity_limit: qtyDec.toNumber(),
        delta_limit: deltaDec.toNumber(),
        ...(req.vegaLimit ? { vega_limit: new Decimal(req.vegaLimit).toNumber() } : {}),
        ...(req.maxQuoteQuantity
          ? { max_quote_quantity: new Decimal(req.maxQuoteQuantity).toNumber() }
          : {}),
      };
      // Critical Dec 2025/2026 Deribit trap: empty string mmp_group: "" errors — omit if empty
      if (req.mmpGroup && req.mmpGroup.trim().length > 0) {
        payload.mmp_group = req.mmpGroup.trim();
      }
      return {
        venue: "deribit",
        endpoint: "private/set_mmp_config",
        timeUnit: "seconds",
        payload,
      };
    }

    case "okx": {
      return {
        venue: "okx",
        endpoint: "POST /api/v5/account/mmp-config",
        timeUnit: "milliseconds",
        payload: {
          instFamily: `${baseCoin}-USD`,
          timeInterval: String(Math.round(req.windowSeconds * 1000)),
          frozenInterval: String(Math.round(req.frozenSeconds * 1000)),
          qtyLimit: qtyDec.toFixed(2),
        },
      };
    }

    case "bybit": {
      return {
        venue: "bybit",
        endpoint: "POST /v5/account/set-mmp",
        timeUnit: "milliseconds",
        payload: {
          baseCoin,
          window: String(Math.round(req.windowSeconds * 1000)),
          frozenPeriod: String(Math.round(req.frozenSeconds * 1000)),
          qtyLimit: qtyDec.toFixed(2),
          deltaLimit: deltaDec.toFixed(2),
          vegaLimit: new Decimal(req.vegaLimit ?? "500000").toFixed(2),
        },
      };
    }

    case "derive_v3": {
      // Critical Derive V3 FULL UPSERT trap: omitting any field overwrites it with 0 (disabling MMP!)
      if (!req.subaccountId || req.subaccountId <= 0) {
        throw new Error("Derive V3 set_mmp_config requires explicit positive subaccountId.");
      }
      return {
        venue: "derive_v3",
        endpoint: "private/set_mmp_config",
        timeUnit: "milliseconds",
        payload: {
          subaccount_id: req.subaccountId,
          currency: baseCoin,
          mmp_interval: Math.round(req.windowSeconds * 1000),
          mmp_frozen_time: Math.round(req.frozenSeconds * 1000),
          mmp_amount_limit: qtyDec.toFixed(4),
          mmp_delta_limit: deltaDec.toFixed(4),
          // Reminder: orders must explicitly set mmp: true
          requiresOrderMmpFlag: true,
        },
      };
    }

    case "delta": {
      if (req.instrumentKind === "perp") {
        throw new Error("Delta Exchange MMP applies ONLY to options (perps are ignored).");
      }
      return {
        venue: "delta",
        endpoint: "PUT /v2/users/mmp_config",
        timeUnit: "seconds",
        payload: {
          mmp_tag: req.deltaTag ?? "mmp1",
          underlying_asset: baseCoin,
          window_interval: Math.round(req.windowSeconds),
          freeze_interval: Math.round(req.frozenSeconds),
          trade_limit: qtyDec.toFixed(2),
          delta_limit: deltaDec.toFixed(2),
          vega_limit: new Decimal(req.vegaLimit ?? "10000").toFixed(2),
        },
      };
    }
  }
}
