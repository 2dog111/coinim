/* ============================================================================
 * Survival Shields: Dead Man's Switch, Post-Outage Refill Guard,
 * On-Chain ERC-7715 POLA Validator, and 4-Level Shadow-to-Live Graduation Gate.
 * ========================================================================== */

export type DmsVenue = "deribit" | "okx" | "binance" | "derive" | "hyperliquid";

export interface DmsVenueState {
  venue: DmsVenue;
  armed: boolean;
  timeoutSec: number;
  endpointNote: string;
  warning?: string;
  dailyTriggersUsed?: number;
  dailyTriggerLimit?: number;
  lastHeartbeatMs: number | null;
}

export class DeadManSwitchManager {
  private states = new Map<DmsVenue, DmsVenueState>();
  private hlTriggersByDay = new Map<string, number>();

  constructor(nowMs = Date.now()) {
    this.states.set("deribit", {
      venue: "deribit",
      armed: true,
      timeoutSec: 30,
      endpointNote: "private/enable_cancel_on_disconnect + public/set_heartbeat (handles error 14021)",
      lastHeartbeatMs: nowMs,
    });
    this.states.set("okx", {
      venue: "okx",
      armed: true,
      timeoutSec: 30,
      endpointNote: "POST /api/v5/trade/cancel-all-after (<=1 req/s, '0' on clean exit)",
      lastHeartbeatMs: nowMs,
    });
    this.states.set("binance", {
      venue: "binance",
      armed: true,
      timeoutSec: 30,
      endpointNote: "POST /eapi/v1/countdownCancelAll + MMP (/eapi/v1/mmpSet)",
      lastHeartbeatMs: nowMs,
    });
    this.states.set("derive", {
      venue: "derive",
      armed: true,
      timeoutSec: 30,
      endpointNote: "WS set_cancel_on_disconnect(true)",
      lastHeartbeatMs: nowMs,
    });
    this.states.set("hyperliquid", {
      venue: "hyperliquid",
      armed: false,
      timeoutSec: 15,
      endpointNote: "scheduleCancel (>=5s ahead, max 10/UTC day)",
      warning: "Внимание: Hyperliquid scheduleCancel также отменяет защитные stop-ордера!",
      dailyTriggersUsed: 0,
      dailyTriggerLimit: 10,
      lastHeartbeatMs: null,
    });
  }

  getAll(): DmsVenueState[] {
    return [...this.states.values()];
  }

  isArmed(venue: DmsVenue): boolean {
    return Boolean(this.states.get(venue)?.armed);
  }

  arm(
    venue: DmsVenue,
    timeoutSec: number,
    nowMs = Date.now(),
  ): { ok: boolean; state: DmsVenueState; error?: string } {
    const prev = this.states.get(venue)!;
    if (venue === "hyperliquid") {
      if (timeoutSec < 5) {
        return {
          ok: false,
          state: prev,
          error: "Hyperliquid scheduleCancel requires time >= 5 seconds ahead",
        };
      }
      const dayKey = new Date(nowMs).toISOString().slice(0, 10);
      const used = this.hlTriggersByDay.get(dayKey) ?? 0;
      if (used >= 10) {
        return {
          ok: false,
          state: { ...prev, armed: false, dailyTriggersUsed: used },
          error: "Hyperliquid scheduleCancel daily limit reached (10 triggers per UTC day)",
        };
      }
      this.hlTriggersByDay.set(dayKey, used + 1);
      const next: DmsVenueState = {
        ...prev,
        armed: true,
        timeoutSec,
        dailyTriggersUsed: used + 1,
        lastHeartbeatMs: nowMs,
      };
      this.states.set(venue, next);
      return { ok: true, state: next };
    }

    const next: DmsVenueState = {
      ...prev,
      armed: true,
      timeoutSec: Math.max(10, timeoutSec),
      lastHeartbeatMs: nowMs,
    };
    this.states.set(venue, next);
    return { ok: true, state: next };
  }

  disarm(venue: DmsVenue): DmsVenueState {
    const prev = this.states.get(venue)!;
    const next: DmsVenueState = { ...prev, armed: false };
    this.states.set(venue, next);
    return next;
  }
}

/* ============================================================================
 * Post-Outage Liquidity Refill Guard (Nov 2026 Deribit 130-min outage lesson)
 * Blocks execution until L2 depth recovers >= 85% of pre-outage median (tau_90).
 * ========================================================================== */

export interface OutageVenueHealth {
  venueId: string;
  preOutageMedianDepthUsd: number;
  currentDepthUsd: number;
  refillRatioPct: number;
  status: "HEALTHY" | "OUTAGE_BLOCKED";
  reason: string;
}

export class PostOutageRefillGuard {
  static readonly MIN_REFILL_RATIO = 0.85;
  private baselines = new Map<string, number>();

  setBaseline(venueId: string, medianDepthUsd: number) {
    this.baselines.set(venueId, Math.max(1, medianDepthUsd));
  }

  evaluate(venueId: string, currentDepthUsd: number): OutageVenueHealth {
    const baseline = this.baselines.get(venueId) ?? currentDepthUsd;
    const ratio = baseline > 0 ? currentDepthUsd / baseline : 1;
    const blocked = ratio < PostOutageRefillGuard.MIN_REFILL_RATIO;
    return {
      venueId,
      preOutageMedianDepthUsd: baseline,
      currentDepthUsd,
      refillRatioPct: Math.min(100, ratio * 100),
      status: blocked ? "OUTAGE_BLOCKED" : "HEALTHY",
      reason: blocked
        ? `Post-Outage Guard: глубина L2 на ${venueId} составила ${(ratio * 100).toFixed(1)}% от предсбойной медианы (<85%) — исполнение заблокировано.`
        : `Глубина стакана восстановлена (${(ratio * 100).toFixed(0)}% ≥ 85%).`,
    };
  }
}

/* ============================================================================
 * On-Chain POLA (EIP-7702 + ERC-7715 Session Key Scope Validator)
 * ========================================================================== */

export interface Erc7715PermissionRequest {
  standard: "EIP-7702+ERC-7715";
  allowedTargets: string[];
  allowedSelectors: string[];
  dailyCapUsd: number;
  validUntil: string | null; // Null/perpetual strictly REJECTED
  requirePreSimulation: boolean;
}

export function validateErc7715SessionKey(
  req: Erc7715PermissionRequest,
  nowMs = Date.now(),
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!req.validUntil) {
    errors.push("Perpetual EIP-7702 delegation is strictly forbidden: validUntil is required.");
  } else {
    const expMs = Date.parse(req.validUntil);
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      errors.push("Session key validUntil is invalid or already expired.");
    } else if (expMs - nowMs > 30 * 86_400_000) {
      errors.push("Session key lifetime exceeds maximum 30-day POLA cap.");
    }
  }
  if (!req.allowedTargets || req.allowedTargets.length === 0) {
    errors.push("ERC-7715 allowedTargets must be a non-empty contract whitelist.");
  }
  if (!req.allowedSelectors || req.allowedSelectors.length === 0) {
    errors.push("ERC-7715 allowedSelectors must restrict callable function selectors.");
  }
  if (req.dailyCapUsd <= 0 || req.dailyCapUsd > 100_000) {
    errors.push("ERC-7715 dailyCapUsd must be bounded (>0 and <=100,000).");
  }
  if (!req.requirePreSimulation) {
    errors.push("Pre-simulation of on-chain transactions is mandatory.");
  }
  return { valid: errors.length === 0, errors };
}

/* ============================================================================
 * 4-Level Shadow-to-Live Graduation Gate
 * ========================================================================== */

export type GraduationLevel = 0 | 1 | 2 | 3;

export interface ShadowMetrics {
  shadowTradesCount: number;
  brierScore: number; // Lower is better (e.g. 0.14)
  marketBenchmarkBrier: number; // e.g. 0.19
  orphanLegCount: number;
  reconciliationErrors: number;
  avgLatencyMs: number;
  killSwitchDrillPassed: boolean;
  dmsDrillPassed: boolean;
}

export interface GraduationGateReport {
  currentMaxUnlockedLevel: GraduationLevel;
  levelLabel: string;
  canUnlockLevel3Auto: boolean;
  progressPct: number;
  criteria: Array<{ label: string; passed: boolean; detail: string }>;
}

export function evaluateShadowGraduationGate(
  metrics: ShadowMetrics,
): GraduationGateReport {
  const criteria = [
    {
      label: "Минимум 20 сделок в Shadow Mode",
      passed: metrics.shadowTradesCount >= 20,
      detail: `${metrics.shadowTradesCount} / 20`,
    },
    {
      label: "Brier Score лучше рыночного бенчмарка",
      passed: metrics.brierScore > 0 && metrics.brierScore < metrics.marketBenchmarkBrier,
      detail: `${metrics.brierScore.toFixed(3)} vs бенчмарк ${metrics.marketBenchmarkBrier.toFixed(3)}`,
    },
    {
      label: "0 «осиротевших» ног (Orphan Legs)",
      passed: metrics.orphanLegCount === 0,
      detail: `${metrics.orphanLegCount} ошибок`,
    },
    {
      label: "0 ошибок реконсиляции",
      passed: metrics.reconciliationErrors === 0,
      detail: `${metrics.reconciliationErrors} ошибок`,
    },
    {
      label: "Пройден тест Kill-Switch",
      passed: metrics.killSwitchDrillPassed,
      detail: metrics.killSwitchDrillPassed ? "Пройден" : "Не пройден",
    },
    {
      label: "Пройден тест Dead Man's Switch",
      passed: metrics.dmsDrillPassed,
      detail: metrics.dmsDrillPassed ? "Пройден" : "Не пройден",
    },
  ];

  const passedCount = criteria.filter((c) => c.passed).length;
  const canUnlockLevel3Auto = passedCount === criteria.length;

  let currentMaxUnlockedLevel: GraduationLevel = 1; // Shadow Mode default
  if (canUnlockLevel3Auto) {
    currentMaxUnlockedLevel = 3;
  } else if (
    metrics.shadowTradesCount >= 5 &&
    metrics.orphanLegCount === 0 &&
    metrics.killSwitchDrillPassed
  ) {
    currentMaxUnlockedLevel = 2; // Micro-Live HITL ($100-$500 + mandatory confirmation)
  }

  const labels: Record<GraduationLevel, string> = {
    0: "Уровень 0: Paper",
    1: "Уровень 1: Shadow Mode (Инкубатор)",
    2: "Уровень 2: Micro-Live HITL ($100–$500)",
    3: "Уровень 3: Policy-Capped Auto",
  };

  return {
    currentMaxUnlockedLevel,
    levelLabel: labels[currentMaxUnlockedLevel],
    canUnlockLevel3Auto,
    progressPct: Math.round((passedCount / criteria.length) * 100),
    criteria,
  };
}
