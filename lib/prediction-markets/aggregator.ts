import {
  buildUnified4InstrumentComparison,
  parseForecastDeterministic,
  scanCrossVenueDutchBooks,
  scanMonotonicityViolations,
  scanSuperReplicationLocks,
  scanTailReversionSignals,
  scanVolatilityShields,
  type CrossMarketScanResult,
  type ForecastIntent,
  type NormalizedPredictionContract,
  type PredictionVenueHealth,
  type PredictionVenueId,
  type SupportedAsset,
} from "@/packages/quant-engine";
import { getAggregatedMarket } from "@/lib/venues/aggregator";
import {
  fetchHyperliquidHip4OnDemand,
  fetchKalshiOnDemand,
  fetchLimitlessOnDemand,
  fetchPolymarketOnDemand,
  fetchWave2Adapter,
  type PmAdapterResult,
} from "./adapters";
import { buildDemoPredictionSnapshot } from "./demo-snapshot";
import { TOP_10_PREDICTION_VENUES } from "./registry";

const PM_CACHE_TTL_MS = 25_000;

interface PmCacheEntry {
  pmVenues: PredictionVenueHealth[];
  pmContracts: NormalizedPredictionContract[];
  pmLiveCount: number;
  fetchedAt: number;
  expiresAt: number;
}

const pmCache = new Map<string, PmCacheEntry>();

async function fetchPredictionSnapshotOnDemand(
  asset: SupportedAsset,
  spotUsd: number,
  options: { includeDemoFallback?: boolean; forceRefresh?: boolean } = {},
): Promise<PmCacheEntry> {
  const includeDemo = options.includeDemoFallback ?? true;
  const cacheKey = `${asset}:${includeDemo ? "demo" : "live"}`;
  const nowMs = Date.now();
  const cached = pmCache.get(cacheKey);
  if (!options.forceRefresh && cached && cached.expiresAt > nowMs) {
    return cached;
  }

  // Parallel server-side fan-out (strictly On-Demand, 4000ms timeout per venue, zero 24/7 WS)
  const runners: Array<{ venueId: PredictionVenueId; run: () => Promise<PmAdapterResult> }> = [
    { venueId: "polymarket", run: () => fetchPolymarketOnDemand(asset) },
    { venueId: "kalshi", run: () => fetchKalshiOnDemand(asset) },
    { venueId: "hyperliquid_hip4", run: () => fetchHyperliquidHip4OnDemand(asset) },
    { venueId: "limitless", run: () => fetchLimitlessOnDemand(asset) },
    { venueId: "predict_fun", run: () => fetchWave2Adapter("predict_fun") },
    { venueId: "opinion", run: () => fetchWave2Adapter("opinion") },
    { venueId: "xo_market", run: () => fetchWave2Adapter("xo_market") },
    { venueId: "polymarket_us", run: () => fetchWave2Adapter("polymarket_us") },
    { venueId: "magic_markets", run: () => fetchWave2Adapter("magic_markets") },
    { venueId: "gemini_titan", run: () => fetchWave2Adapter("gemini_titan") },
  ];

  const settled = await Promise.allSettled(
    runners.map(async (r) => ({ venueId: r.venueId, res: await r.run() })),
  );

  const byVenue = new Map<PredictionVenueId, PmAdapterResult>();
  for (const s of settled) {
    if (s.status === "fulfilled") {
      byVenue.set(s.value.venueId, s.value.res);
    }
  }

  const demoAll = includeDemo ? buildDemoPredictionSnapshot(asset, spotUsd, nowMs) : [];
  const demoByVenue = new Map<PredictionVenueId, NormalizedPredictionContract[]>();
  for (const c of demoAll) {
    const arr = demoByVenue.get(c.venueId) ?? [];
    arr.push(c);
    demoByVenue.set(c.venueId, arr);
  }

  const pmContracts: NormalizedPredictionContract[] = [];
  const pmVenues: PredictionVenueHealth[] = [];
  let pmLiveCount = 0;

  for (const meta of TOP_10_PREDICTION_VENUES) {
    const res = byVenue.get(meta.id);
    const liveList = res?.contracts ?? [];
    const demoList = demoByVenue.get(meta.id) ?? [];

    if (liveList.length > 0) {
      pmLiveCount += 1;
      pmContracts.push(...liveList);
      // If live venues have no long-horizon demo reference markets yet, also keep demo reference rows explicitly tagged demo_snapshot for cross-market corridor scanning
      if (includeDemo && meta.id === "polymarket") {
        pmContracts.push(...demoList);
      }
      pmVenues.push({
        venueId: meta.id,
        venueName: meta.name,
        venueType: meta.type,
        status: "live_snapshot",
        latencyMs: res?.latencyMs ?? null,
        liveContractCount: liveList.length,
        demoContractCount: includeDemo && meta.id === "polymarket" ? demoList.length : 0,
        note: res?.note ?? "Live Snapshot",
        fetchedAt: nowMs,
      });
    } else if (res?.status === "live_snapshot") {
      // Endpoint reachable (200) but currently 0 contracts matching asset
      const usingDemo = includeDemo && demoList.length > 0;
      if (usingDemo) {
        pmContracts.push(...demoList);
      } else {
        pmLiveCount += 1;
      }
      pmVenues.push({
        venueId: meta.id,
        venueName: meta.name,
        venueType: meta.type,
        status: usingDemo ? "demo_snapshot" : "live_snapshot",
        latencyMs: res.latencyMs,
        liveContractCount: 0,
        demoContractCount: usingDemo ? demoList.length : 0,
        note: res.note,
        fetchedAt: nowMs,
      });
    } else {
      if (includeDemo && demoList.length > 0) {
        pmContracts.push(...demoList);
      }
      pmVenues.push({
        venueId: meta.id,
        venueName: meta.name,
        venueType: meta.type,
        status:
          res?.status === "auth_required"
            ? "auth_required"
            : includeDemo && demoList.length > 0
              ? "demo_snapshot"
              : (res?.status ?? "offline"),
        latencyMs: res?.latencyMs ?? null,
        liveContractCount: 0,
        demoContractCount: includeDemo ? demoList.length : 0,
        note: res?.note ?? "Offline / Demo Snapshot",
        fetchedAt: nowMs,
      });
    }
  }

  const entry: PmCacheEntry = {
    pmVenues,
    pmContracts,
    pmLiveCount,
    fetchedAt: nowMs,
    expiresAt: nowMs + PM_CACHE_TTL_MS,
  };
  pmCache.set(cacheKey, entry);
  return entry;
}

export async function runOnDemandCrossMarketScan(input: {
  asset: SupportedAsset;
  budgetUsd: number;
  targetPrice?: number;
  horizonDays?: number;
  rawQuery?: string;
  includeDemoFallback?: boolean;
  forceRefresh?: boolean;
}): Promise<CrossMarketScanResult> {
  const optionsSnap = await getAggregatedMarket(input.asset, {
    includeDemoFallback: input.includeDemoFallback ?? true,
    forceRefresh: input.forceRefresh ?? false,
  });

  const pmSnap = await fetchPredictionSnapshotOnDemand(input.asset, optionsSnap.spotUsd, {
    includeDemoFallback: input.includeDemoFallback ?? true,
    forceRefresh: input.forceRefresh ?? false,
  });

  const nowMs = pmSnap.fetchedAt;
  const baseIntent: ForecastIntent = input.rawQuery
    ? parseForecastDeterministic(input.rawQuery, { [input.asset]: optionsSnap.spotUsd }, nowMs)
    : {
        rawQuery: `${input.asset} target $${input.targetPrice ?? Math.round(optionsSnap.spotUsd * 0.62)} in ${input.horizonDays ?? 80}d`,
        asset: input.asset,
        currentSpot: optionsSnap.spotUsd,
        targetPrice: input.targetPrice ?? Math.round(optionsSnap.spotUsd * 0.614),
        horizonDays: input.horizonDays ?? 80,
        targetDate: new Date(nowMs + (input.horizonDays ?? 80) * 86_400_000)
          .toISOString()
          .slice(0, 10),
        direction:
          (input.targetPrice ?? optionsSnap.spotUsd * 0.62) < optionsSnap.spotUsd
            ? "bearish"
            : "bullish",
        budgetUsd: input.budgetUsd,
        settlementPreference: "any",
        riskProfile: "balanced",
        parseSource: "deterministic",
      };

  const intent: ForecastIntent = {
    ...baseIntent,
    asset: input.asset,
    currentSpot: optionsSnap.spotUsd,
    budgetUsd: input.budgetUsd,
    ...(typeof input.targetPrice === "number" && input.targetPrice > 0
      ? {
          targetPrice: input.targetPrice,
          direction: input.targetPrice < optionsSnap.spotUsd ? "bearish" : "bullish",
        }
      : {}),
    ...(typeof input.horizonDays === "number" && input.horizonDays > 0
      ? {
          horizonDays: input.horizonDays,
          targetDate: new Date(nowMs + input.horizonDays * 86_400_000)
            .toISOString()
            .slice(0, 10),
        }
      : {}),
  };

  // Select nearest ATM option IV inside a 15–120d window rather than the first arbitrary row
  let bestAtmDist = Infinity;
  let bestAtmIv: number | null = null;
  for (const c of optionsSnap.contracts) {
    if (!c.markIv || c.markIv <= 0.15 || c.markIv > 3.0 || optionsSnap.spotUsd <= 0) continue;
    const days = (c.expiryTimestampMs - nowMs) / 86_400_000;
    if (days < 15 || days > 120) continue;
    const dist = Math.abs(Math.log(c.strike / optionsSnap.spotUsd)) + Math.abs(days - 45) / 180;
    if (dist < bestAtmDist) {
      bestAtmDist = dist;
      bestAtmIv = c.markIv;
    }
  }
  const atmIv =
    bestAtmIv ??
    optionsSnap.contracts.find((c) => c.markIv && c.markIv > 0.15 && c.markIv <= 3.0)?.markIv ??
    (input.asset === "BTC" ? 0.58 : 0.705);

  const superReplicationLocks = scanSuperReplicationLocks({
    options: optionsSnap.contracts,
    pmContracts: pmSnap.pmContracts,
    spotUsd: optionsSnap.spotUsd,
    budgetUsd: input.budgetUsd,
    nowMs,
  });

  const volatilityShields = scanVolatilityShields({
    options: optionsSnap.contracts,
    pmContracts: pmSnap.pmContracts,
    spotUsd: optionsSnap.spotUsd,
    nowMs,
  });

  const dutchBooks = scanCrossVenueDutchBooks(pmSnap.pmContracts, nowMs);
  const monotonicityViolations = scanMonotonicityViolations(pmSnap.pmContracts);
  const tailSignals = scanTailReversionSignals({
    pmContracts: pmSnap.pmContracts,
    spotUsd: optionsSnap.spotUsd,
    atmIv,
    budgetUsd: input.budgetUsd,
    nowMs,
  });

  const unifiedComparison = buildUnified4InstrumentComparison({
    intent,
    options: optionsSnap.contracts,
    pmContracts: pmSnap.pmContracts,
    locks: superReplicationLocks,
    nowMs,
  });

  return {
    snapshotAtMs: nowMs,
    asset: input.asset,
    spotUsd: optionsSnap.spotUsd,
    spotSource: optionsSnap.spotSource,
    budgetUsd: input.budgetUsd,
    optionsLiveCount: optionsSnap.liveVenueCount,
    pmLiveCount: pmSnap.pmLiveCount,
    pmVenues: pmSnap.pmVenues,
    pmContracts: pmSnap.pmContracts,
    unifiedComparison,
    superReplicationLocks,
    volatilityShields,
    dutchBooks,
    monotonicityViolations,
    tailSignals,
  };
}
