import {
  evaluateAntiPaperArbFilters,
  TwoTickPersistenceFilter,
  type CleverArbOpportunity,
  type InventoryProfile,
} from "@/packages/quant-engine";
import { TelegramRadarController } from "@/packages/telegram";

/** Verified zero-key public RPC pool reused from ~/antropic/eth-liq-watch-21-11-26/ethliq/config.py */
export const REUSED_PUBLIC_RPC_ENDPOINTS = {
  ethereum: [
    "https://ethereum-rpc.publicnode.com",
    "https://eth.drpc.org",
    "https://1rpc.io/eth",
    "https://rpc.flashbots.net",
  ],
  polygon: ["https://polygon-bor-rpc.publicnode.com"],
  base: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"],
  arbitrum: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"],
} as const;

export interface NtpClockCheckResult {
  localMs: number;
  exchangeServerMs: number;
  driftMs: number;
  signedExecutionBlocked: boolean;
  source: string;
}

/**
 * NTP Clock-Drift Watchdog (macOS wake resilience):
 * Compares local wall clock against Deribit / OKX serverTime.
 * If |drift| > 500ms, blocks signed order proposals until NTP re-syncs.
 */
export async function checkExchangeClockDrift(
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<NtpClockCheckResult> {
  const t0 = Date.now();
  try {
    const res = await fetchImpl("https://www.deribit.com/api/v2/public/get_time", {
      signal: AbortSignal.timeout(3000),
    });
    const t1 = Date.now();
    if (res.ok) {
      const json = (await res.json()) as { result?: number };
      if (typeof json.result === "number" && Number.isFinite(json.result)) {
        const localMid = Math.round((t0 + t1) / 2);
        const driftMs = Math.abs(localMid - json.result);
        return {
          localMs: localMid,
          exchangeServerMs: json.result,
          driftMs,
          signedExecutionBlocked: driftMs > 500,
          source: "deribit:public/get_time",
        };
      }
    }
  } catch {
    // fallback to OKX
  }

  try {
    const res = await fetchImpl("https://www.okx.com/api/v5/public/time", {
      signal: AbortSignal.timeout(3000),
    });
    const t1 = Date.now();
    if (res.ok) {
      const json = (await res.json()) as { data?: Array<{ ts?: string }> };
      const ts = Number(json.data?.[0]?.ts ?? "0");
      if (Number.isFinite(ts) && ts > 0) {
        const localMid = Math.round((t0 + t1) / 2);
        const driftMs = Math.abs(localMid - ts);
        return {
          localMs: localMid,
          exchangeServerMs: ts,
          driftMs,
          signedExecutionBlocked: driftMs > 500,
          source: "okx:public/time",
        };
      }
    }
  } catch {
    // offline fallback
  }

  const now = Date.now();
  return {
    localMs: now,
    exchangeServerMs: now,
    driftMs: 0,
    signedExecutionBlocked: false,
    source: "local_fallback",
  };
}

export interface SpotImpulseState {
  spotUsd: number;
  atmIvPct: number;
  timestampMs: number;
}

/**
 * Stage 1 Impulse Detector:
 * Triggers immediate (<300ms) off-cycle Stage 2 MILP scan if spot moves > 0.6% in 60s
 * or ATM IV jumps > 1.5pp (capturing the 30-minute Polymarket lagging window).
 */
export function shouldTriggerImmediateStage2Scan(
  prev: SpotImpulseState | null,
  curr: SpotImpulseState,
): { trigger: boolean; reason?: string } {
  if (!prev) return { trigger: true, reason: "initial_boot_scan" };
  const dtMs = curr.timestampMs - prev.timestampMs;
  if (dtMs <= 60_000 && prev.spotUsd > 0) {
    const spotMovePct = (Math.abs(curr.spotUsd - prev.spotUsd) / prev.spotUsd) * 100;
    if (spotMovePct > 0.6) {
      return { trigger: true, reason: `spot_impulse_${spotMovePct.toFixed(2)}pct` };
    }
    const ivJumpPp = Math.abs(curr.atmIvPct - prev.atmIvPct);
    if (ivJumpPp > 1.5) {
      return { trigger: true, reason: `iv_jump_${ivJumpPp.toFixed(2)}pp` };
    }
  }
  if (dtMs >= 45_000) {
    return { trigger: true, reason: "scheduled_45s_batch" };
  }
  return { trigger: false };
}

/**
 * Two-Stage Radar Processor (Zero Rate-Limit Burn + Two-Tick Persistence 1.8s).
 */
export class TwoStageArbitrageRadar {
  private readonly persistence: TwoTickPersistenceFilter;

  constructor(
    private readonly controller: TelegramRadarController,
    private readonly inventory: InventoryProfile,
    options?: { persistenceMs?: number; minExecutableUsd?: number },
  ) {
    this.persistence = new TwoTickPersistenceFilter(
      options?.persistenceMs ?? 1800,
      options?.minExecutableUsd ?? 100,
    );
  }

  async processStage2Candidates(
    candidates: CleverArbOpportunity[],
    nowMs: number,
  ): Promise<{
    sentCount: number;
    editedCount: number;
    blockedByPersistence: number;
    skippedDedup: number;
  }> {
    let sentCount = 0;
    let editedCount = 0;
    let blockedByPersistence = 0;
    let skippedDedup = 0;

    for (const cand of candidates) {
      const pCheck = this.persistence.observe({
        fingerprint: cand.fingerprint,
        executableUsd: Number(cand.totalCapitalUsd),
        nowMs,
      });

      const antiPaper = evaluateAntiPaperArbFilters({
        opportunity: cand,
        inventory: this.inventory,
        twoTickPersisted: pCheck.persisted,
        persistenceMs: pCheck.elapsedMs,
      });

      if (!pCheck.persisted || !antiPaper.passedAllFilters) {
        blockedByPersistence += 1;
        continue;
      }

      const enriched: CleverArbOpportunity = {
        ...cand,
        antiPaper,
      };
      const res = await this.controller.dispatchOpportunity(enriched, nowMs);
      if (res.outcome === "SENT") sentCount += 1;
      else if (res.outcome === "EDITED") editedCount += 1;
      else if (res.outcome === "SKIPPED_DEDUP") skippedDedup += 1;
    }

    return { sentCount, editedCount, blockedByPersistence, skippedDedup };
  }

  markCandidateDisappeared(fingerprint: string): void {
    this.persistence.markDisappeared(fingerprint);
  }
}

// ============================================================================
// Shared Web-Dashboard <-> Daemon Runtime State Snapshot
// ============================================================================

export interface DaemonDashboardState {
  botHandle: string;
  botMode: "shared_push_only" | "interactive";
  kalshiPersonalMode: boolean;
  epsilonMaxPct: number;
  minExecutableUsd: number;
  batchCadenceSec: number;
  ntpDriftMs: number;
  signedExecutionBlocked: boolean;
  lastScanAtIso: string | null;
  recentSignals: Array<{
    id: string;
    title: string;
    tier: CleverArbOpportunity["tier"];
    asset: string;
    worstCaseRoiPct: string;
    jackpotRoiPct: string;
    excessApyPct: string;
    compatibilityScore: number;
    seenAtIso: string;
  }>;
}

const daemonState: DaemonDashboardState = {
  botHandle: "@dronbanbot",
  botMode: process.env.TELEGRAM_BOT_MODE === "interactive" ? "interactive" : "shared_push_only",
  kalshiPersonalMode: process.env.KALSHI_PERSONAL_MODE === "1",
  epsilonMaxPct: 0.8,
  minExecutableUsd: 100,
  batchCadenceSec: 45,
  ntpDriftMs: 0,
  signedExecutionBlocked: false,
  lastScanAtIso: null,
  recentSignals: [],
};

export function getDaemonDashboardState(): DaemonDashboardState {
  return { ...daemonState, recentSignals: [...daemonState.recentSignals] };
}

export function updateDaemonDashboardState(
  patch: Partial<Pick<DaemonDashboardState, "epsilonMaxPct" | "minExecutableUsd" | "ntpDriftMs" | "signedExecutionBlocked" | "lastScanAtIso" | "recentSignals">>,
): DaemonDashboardState {
  if (patch.epsilonMaxPct !== undefined) {
    daemonState.epsilonMaxPct = Math.min(2, Math.max(0, Number(patch.epsilonMaxPct)));
  }
  if (patch.minExecutableUsd !== undefined) {
    daemonState.minExecutableUsd = Math.max(25, Number(patch.minExecutableUsd));
  }
  if (patch.ntpDriftMs !== undefined) daemonState.ntpDriftMs = patch.ntpDriftMs;
  if (patch.signedExecutionBlocked !== undefined) {
    daemonState.signedExecutionBlocked = patch.signedExecutionBlocked;
  }
  if (patch.lastScanAtIso !== undefined) daemonState.lastScanAtIso = patch.lastScanAtIso;
  if (patch.recentSignals !== undefined) {
    daemonState.recentSignals = patch.recentSignals.slice(0, 10);
  }
  return getDaemonDashboardState();
}
