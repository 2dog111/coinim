import {
  DEFAULT_REFERENCE_SPOTS,
  type NormalizedOptionContract,
  type SupportedAsset,
  type VenueId,
} from "@/packages/quant-engine";
import {
  fetchBinanceContracts,
  fetchBybitContracts,
  fetchDeltaContracts,
  fetchDeribitContracts,
  fetchOkxContracts,
  type AdapterFetchResult,
} from "./adapters/cex";
import {
  fetchAevoContracts,
  fetchCoincallContracts,
  fetchDeriveContracts,
  fetchParadexContracts,
} from "./adapters/defi";
import { buildAnchoredDemoContractsForVenue } from "./demo-snapshot";
import {
  INSTITUTIONAL_BENCHMARKS,
  TOP_10_VENUES,
  type InstitutionalBenchmark,
  type VenueHealth,
} from "./registry";

export interface AggregatedMarketSnapshot {
  asset: SupportedAsset;
  spotUsd: number;
  spotSource: string;
  updatedAtMs: number;
  liveVenueCount: number;
  demoVenueCount: number;
  offlineVenueCount: number;
  venues: VenueHealth[];
  contracts: NormalizedOptionContract[];
  benchmarks: InstitutionalBenchmark[];
}

interface CacheEntry {
  data: AggregatedMarketSnapshot;
  expiresAtMs: number;
}

const CACHE_TTL_MS = 15_000;
const marketCache = new Map<string, CacheEntry>();

const ADAPTER_RUNNERS: Partial<Record<VenueId, (asset: SupportedAsset) => Promise<AdapterFetchResult>>> = {
  deribit: fetchDeribitContracts,
  bybit: fetchBybitContracts,
  okx: fetchOkxContracts,
  binance: fetchBinanceContracts,
  derive: fetchDeriveContracts,
  delta: fetchDeltaContracts,
  paradex: fetchParadexContracts,
  coincall: fetchCoincallContracts,
  aevo: fetchAevoContracts,
};

export async function getAggregatedMarket(
  asset: SupportedAsset,
  options: { includeDemoFallback?: boolean; forceRefresh?: boolean } = {},
): Promise<AggregatedMarketSnapshot> {
  const includeDemoFallback = options.includeDemoFallback ?? true;
  const cacheKey = `${asset}:${includeDemoFallback ? "demo" : "liveonly"}`;
  const nowMs = Date.now();
  const cached = marketCache.get(cacheKey);

  if (!options.forceRefresh && cached && cached.expiresAtMs > nowMs) {
    return cached.data;
  }

  const venueIds = TOP_10_VENUES.map((v) => v.id);
  const settled = await Promise.allSettled(
    venueIds.map(async (venueId) => {
      const runner = ADAPTER_RUNNERS[venueId];
      if (!runner) {
        return {
          venueId,
          result: {
            contracts: [],
            spotUsd: null,
            latencyMs: 0,
            errorReason: venueId === "kraken" ? "RFQ-only (Phase 1)" : undefined,
          } satisfies AdapterFetchResult,
        };
      }
      const result = await runner(asset);
      return { venueId, result };
    }),
  );

  // Determine live spot from first healthy CEX/DeFi responder
  let spotUsd = DEFAULT_REFERENCE_SPOTS[asset];
  let spotSource = "Reference Dec 2026";
  const rawResults = new Map<VenueId, AdapterFetchResult>();

  for (const item of settled) {
    if (item.status === "fulfilled") {
      rawResults.set(item.value.venueId, item.value.result);
      if (
        spotSource === "Reference Dec 2026" &&
        item.value.result.spotUsd &&
        item.value.result.spotUsd > 0
      ) {
        spotUsd = item.value.result.spotUsd;
        spotSource = `Live (${item.value.venueId.toUpperCase()})`;
      }
    }
  }

  const allContracts: NormalizedOptionContract[] = [];
  const venueHealthList: VenueHealth[] = [];
  let liveVenueCount = 0;
  let demoVenueCount = 0;
  let offlineVenueCount = 0;

  for (const meta of TOP_10_VENUES) {
    const res = rawResults.get(meta.id);
    const liveContracts = (res?.contracts ?? []).map((c) =>
      c.spotIndexUsd > 0 ? c : { ...c, spotIndexUsd: spotUsd },
    );

    if (meta.id === "kraken") {
      const rfqContracts = includeDemoFallback
        ? buildAnchoredDemoContractsForVenue("kraken", asset, spotUsd, nowMs)
        : [];
      allContracts.push(...rfqContracts);
      if (rfqContracts.length > 0) demoVenueCount += 1;
      venueHealthList.push({
        venueId: meta.id,
        venueName: meta.name,
        venueType: meta.type,
        status: "rfq_only",
        latencyMs: null,
        liveContractCount: 0,
        demoContractCount: rfqContracts.length,
        errorReason: "Фаза 1: RFQ-only · маржинальное исполнение",
        protocolNote: meta.apiProtocolNote,
        updatedAtMs: nowMs,
      });
      continue;
    }

    if (liveContracts.length > 0) {
      liveVenueCount += 1;
      allContracts.push(...liveContracts);
      venueHealthList.push({
        venueId: meta.id,
        venueName: meta.name,
        venueType: meta.type,
        status: "live",
        latencyMs: res?.latencyMs ?? null,
        liveContractCount: liveContracts.length,
        demoContractCount: 0,
        protocolNote: meta.apiProtocolNote,
        updatedAtMs: nowMs,
      });
    } else if (includeDemoFallback && meta.supportedAssets.includes(asset)) {
      const demoContracts = buildAnchoredDemoContractsForVenue(
        meta.id,
        asset,
        spotUsd,
        nowMs,
        res?.errorReason,
      );
      allContracts.push(...demoContracts);
      demoVenueCount += 1;
      venueHealthList.push({
        venueId: meta.id,
        venueName: meta.name,
        venueType: meta.type,
        status: "demo_snapshot",
        latencyMs: res?.latencyMs ?? null,
        liveContractCount: 0,
        demoContractCount: demoContracts.length,
        errorReason: res?.errorReason ?? "Нет публичного стакана — DEMO SNAPSHOT",
        protocolNote: meta.apiProtocolNote,
        updatedAtMs: nowMs,
      });
    } else {
      offlineVenueCount += 1;
      venueHealthList.push({
        venueId: meta.id,
        venueName: meta.name,
        venueType: meta.type,
        status: "offline",
        latencyMs: res?.latencyMs ?? null,
        liveContractCount: 0,
        demoContractCount: 0,
        errorReason:
          res?.errorReason ??
          (meta.supportedAssets.includes(asset)
            ? "Offline / Geo-restricted"
            : `${asset} не торгуется на площадке`),
        protocolNote: meta.apiProtocolNote,
        updatedAtMs: nowMs,
      });
    }
  }

  const snapshot: AggregatedMarketSnapshot = {
    asset,
    spotUsd,
    spotSource,
    updatedAtMs: nowMs,
    liveVenueCount,
    demoVenueCount,
    offlineVenueCount,
    venues: venueHealthList,
    contracts: allContracts,
    benchmarks: INSTITUTIONAL_BENCHMARKS,
  };

  marketCache.set(cacheKey, {
    data: snapshot,
    expiresAtMs: nowMs + CACHE_TTL_MS,
  });

  return snapshot;
}
