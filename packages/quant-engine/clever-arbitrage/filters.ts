import Decimal from "decimal.js";
import type {
  AntiPaperArbSummary,
  CleverArbOpportunity,
  InventoryProfile,
} from "./types";

/**
 * Filter 1: Two-Tick Persistence Filter (Anti-Spoofing).
 * An opportunity MUST survive at least 2 consecutive L2 polls separated by >= 1800ms
 * with executable notional >= minExecutableUsd (default $100) before alerting Telegram.
 */
export class TwoTickPersistenceFilter {
  private readonly seenAt = new Map<string, { firstSeenMs: number; lastSeenMs: number; ticks: number }>();

  constructor(
    private readonly requiredPersistenceMs = 1800,
    private readonly minExecutableUsd = 100,
  ) {}

  observe(params: {
    fingerprint: string;
    executableUsd: number;
    nowMs: number;
  }): { persisted: boolean; ticks: number; elapsedMs: number } {
    if (params.executableUsd < this.minExecutableUsd) {
      this.seenAt.delete(params.fingerprint);
      return { persisted: false, ticks: 0, elapsedMs: 0 };
    }

    const prev = this.seenAt.get(params.fingerprint);
    if (!prev) {
      this.seenAt.set(params.fingerprint, {
        firstSeenMs: params.nowMs,
        lastSeenMs: params.nowMs,
        ticks: 1,
      });
      return { persisted: false, ticks: 1, elapsedMs: 0 };
    }

    // If quote disappeared for > 15s, reset persistence
    if (params.nowMs - prev.lastSeenMs > 15_000) {
      this.seenAt.set(params.fingerprint, {
        firstSeenMs: params.nowMs,
        lastSeenMs: params.nowMs,
        ticks: 1,
      });
      return { persisted: false, ticks: 1, elapsedMs: 0 };
    }

    const nextTicks = prev.ticks + 1;
    const elapsedMs = params.nowMs - prev.firstSeenMs;
    this.seenAt.set(params.fingerprint, {
      firstSeenMs: prev.firstSeenMs,
      lastSeenMs: params.nowMs,
      ticks: nextTicks,
    });

    return {
      persisted: nextTicks >= 2 && elapsedMs >= this.requiredPersistenceMs,
      ticks: nextTicks,
      elapsedMs,
    };
  }

  markDisappeared(fingerprint: string): void {
    this.seenAt.delete(fingerprint);
  }
}

/**
 * Filters 2, 3, 4: Inventory-Ready vs Bridge-Adjusted Profit, Strict Oracle/Compatibility Gate,
 * and Taker-Now vs Smart-Maker evaluation.
 */
export function evaluateAntiPaperArbFilters(params: {
  opportunity: CleverArbOpportunity;
  inventory: InventoryProfile;
  twoTickPersisted: boolean;
  persistenceMs: number;
  minExecutableUsd?: number;
  expiryDeltaMinutes?: number;
}): AntiPaperArbSummary {
  const { opportunity, inventory, twoTickPersisted, persistenceMs } = params;
  const minExec = params.minExecutableUsd ?? 100;
  const expiryDeltaMin = params.expiryDeltaMinutes ?? 0;
  const rejectReasons: string[] = [];

  // 1. Two-Tick Persistence
  if (!twoTickPersisted) {
    rejectReasons.push(
      `Two-Tick Persistence не пройден (${persistenceMs}ms < 1800ms — защита от мигающих котировок).`,
    );
  }

  // 2. Inventory-Ready vs Bridge-Adjusted Profit
  const neededByVenue = new Map<string, number>();
  for (const leg of opportunity.legs) {
    const cost = Math.max(0, Number(leg.costUsd));
    neededByVenue.set(leg.venueId, (neededByVenue.get(leg.venueId) ?? 0) + cost);
  }

  let readyRatio = 1;
  let needsBridge = false;
  for (const [venueId, needed] of neededByVenue.entries()) {
    const free = inventory.balancesByVenueUsd[venueId] ?? 0;
    if (needed > 0 && free < needed) {
      readyRatio = Math.min(readyRatio, free / needed);
      needsBridge = true;
    }
  }
  const totalCap = Number(opportunity.totalCapitalUsd);
  const readyNowUsd = Number((totalCap * readyRatio).toFixed(2));
  const friction = new Decimal(inventory.gasFrictionUsd ?? 0.35).plus(
    needsBridge ? (inventory.bridgeFrictionUsd ?? 3.5) : 0,
  );
  const afterFriction = new Decimal(opportunity.worstCaseNetUsd).minus(friction);

  if (totalCap < minExec) {
    rejectReasons.push(`Объём $${totalCap.toFixed(0)} ниже минимума $${minExec}.`);
  }

  // 3. Strict Compatibility & Oracle Gate
  if (opportunity.oracleRiskTier === 3) {
    rejectReasons.push("Oracle Risk Tier 3 (UMA prose): заблокировано.");
  }
  if (opportunity.tier === "TIER_A_ZERO_LOSS") {
    if (opportunity.compatibilityScore < 95) {
      rejectReasons.push(`Tier-A требует Compatibility >= 95% (факт ${opportunity.compatibilityScore}%).`);
    }
    if (expiryDeltaMin > 15) {
      rejectReasons.push(`Tier-A запрещает разрыв экспирации >15 мин (факт ${expiryDeltaMin} мин).`);
    }
    if (new Decimal(opportunity.fullGridMinNetUsd).lte(0)) {
      rejectReasons.push("Запрет фальшивого Tier-A: обнаружена точка с неположительной выплатой.");
    }
  } else if (opportunity.tier === "TIER_B_BOUNDED_MICRO_RISK") {
    if (opportunity.compatibilityScore < 85) {
      rejectReasons.push(`Tier-B требует Compatibility >= 85% (факт ${opportunity.compatibilityScore}%).`);
    }
  } else {
    rejectReasons.push("Отбраковано MILP-солвером.");
  }

  const takerNet = new Decimal(opportunity.worstCaseNetUsd);
  const thinLegFee = new Decimal(opportunity.legs[0]?.feeUsd ?? "0");
  const smartMakerNet = takerNet.plus(thinLegFee);

  return {
    twoTickPersisted,
    persistenceMs,
    minExecutableUsd: minExec,
    readyNowUsd,
    afterFrictionProfitUsd: afterFriction.toFixed(2),
    compatibilityScore: opportunity.compatibilityScore,
    oracleRiskTier: opportunity.oracleRiskTier,
    takerNetProfitUsd: takerNet.toFixed(2),
    smartMakerNetProfitUsd: smartMakerNet.toFixed(2),
    passedAllFilters: rejectReasons.length === 0,
    rejectReasons,
  };
}
