"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  buildExecutionPlaybook,
  buildMarketImpliedDistribution,
  computeDealerGexProfile,
  defaultEarlyExitIvShift,
  optimizeContractsForIntent,
  parseForecastDeterministic,
  type ContractValuation,
  type CrossMarketScanResult,
  type ForecastIntent,
  type OptionType,
  type SuperReplicationLock,
  type SupportedAsset,
} from "@/packages/quant-engine";
import type { AggregatedMarketSnapshot } from "@/lib/venues/aggregator";
import {
  createDefaultAgentPolicy,
  type AgentSessionPolicy,
  type PaperOrderFill,
} from "@/lib/execution/types";
import { AgentSandbox } from "./AgentSandbox";
import {
  formatDateEn,
  formatSignedPct,
  formatSignedUsd,
  formatUsd,
  formatUsdCompact,
  formatUtcTime,
} from "./format";
import { PayoffVisualizer } from "./PayoffVisualizer";
import { TermTooltip } from "./TermTooltip";
import { Top10Matrix } from "./Top10Matrix";
import { TradeTicketDrawer } from "./TradeTicketDrawer";
import { UnifiedComparisonPanel } from "./UnifiedComparisonPanel";
import { CrossMarketScanner } from "./CrossMarketScanner";
import { RegimeCompass, type RegimeCompassData } from "./RegimeCompass";
import { LifecycleAgentOps, type LifecycleOpsSnapshot } from "./LifecycleAgentOps";
import { TelegramDaemonPanel } from "./TelegramDaemonPanel";
import { ImpliedDistributionPanel } from "./ImpliedDistributionPanel";
import { ExecutionPlaybookPanel } from "./ExecutionPlaybookPanel";

type ThemeMode = "light" | "dark" | "high-contrast";

const THEME_STORAGE_KEY = "optiflow-theme";
const THEME_EVENT = "optiflow:theme-change";

function subscribeTheme(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(THEME_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(THEME_EVENT, callback);
  };
}

function getClientThemeSnapshot(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark" || saved === "high-contrast") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "light";
}

function getServerThemeSnapshot(): ThemeMode {
  return "light";
}

const PRESETS = [
  {
    label: "ETH to $900 in 80d ($500)",
    query: "ETH drops to $900 in 80 days, budget $500",
  },
  {
    label: "BTC +25% in 30d ($1,000)",
    query: "BTC +25% in 30 days, budget $1000",
  },
  {
    label: "Hedge 1 ETH against -25%",
    query: "Hedge 1 ETH against -25% drop in 60 days",
  },
];

const CHIP_ASSETS: SupportedAsset[] = ["ETH", "BTC", "SOL", "XRP", "HYPE"];

export interface InitialScenarioParams {
  asset: SupportedAsset;
  targetPrice: number;
  horizonDays: number;
  budgetUsd: number;
  settlementPreference: ForecastIntent["settlementPreference"];
  queryText: string;
}

interface OptiFlowAppProps {
  initialSnapshot: AggregatedMarketSnapshot;
  initialCrossMarket: CrossMarketScanResult;
  initialScenario?: InitialScenarioParams;
  initialRegime: RegimeCompassData;
  initialLifecycle: LifecycleOpsSnapshot;
}

const AUTO_REFRESH_MS = 60_000;

function buildScenarioShareQuery(intent: ForecastIntent): string {
  const params = new URLSearchParams();
  params.set("asset", intent.asset);
  params.set(
    "target",
    intent.currentSpot < 10
      ? intent.targetPrice.toFixed(2)
      : String(Math.round(intent.targetPrice)),
  );
  params.set("days", String(Math.round(intent.horizonDays)));
  params.set("budget", String(Math.round(intent.budgetUsd)));
  if (intent.settlementPreference !== "any") {
    params.set("settle", intent.settlementPreference);
  }
  return params.toString();
}

export function OptiFlowApp({
  initialSnapshot,
  initialCrossMarket,
  initialScenario,
  initialRegime,
  initialLifecycle,
}: OptiFlowAppProps) {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getClientThemeSnapshot,
    getServerThemeSnapshot,
  );
  const [proMode, setProMode] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [linkCopied, setLinkCopied] = useState(false);

  const [snapshot, setSnapshot] = useState<AggregatedMarketSnapshot>(initialSnapshot);
  const [crossMarket, setCrossMarket] = useState<CrossMarketScanResult | null>(initialCrossMarket);
  const [loadingMarket, setLoadingMarket] = useState(false);
  const [scanningCross, setScanningCross] = useState(false);

  const defaultQuery = initialScenario?.queryText ?? PRESETS[0].query;
  const [queryInput, setQueryInput] = useState(defaultQuery);
  const [intent, setIntent] = useState<ForecastIntent>(() => {
    const base = parseForecastDeterministic(defaultQuery, {
      [initialSnapshot.asset]: initialSnapshot.spotUsd,
    });
    if (!initialScenario) {
      return {
        ...base,
        targetDate: new Date(
          initialSnapshot.updatedAtMs + base.horizonDays * 86_400_000,
        )
          .toISOString()
          .slice(0, 10),
      };
    }
    return {
      ...base,
      asset: initialScenario.asset,
      currentSpot: initialSnapshot.spotUsd,
      targetPrice: initialScenario.targetPrice,
      direction:
        initialScenario.targetPrice < initialSnapshot.spotUsd
          ? "bearish"
          : "bullish",
      horizonDays: initialScenario.horizonDays,
      targetDate: new Date(
        initialSnapshot.updatedAtMs + initialScenario.horizonDays * 86_400_000,
      )
        .toISOString()
        .slice(0, 10),
      budgetUsd: initialScenario.budgetUsd,
      settlementPreference: initialScenario.settlementPreference,
      rawQuery: initialScenario.queryText,
    };
  });

  const [ivShift, setIvShift] = useState<number>(() =>
    defaultEarlyExitIvShift(
      initialSnapshot.spotUsd,
      initialScenario?.targetPrice ?? 900,
    ),
  );
  const [activeCardIdx, setActiveCardIdx] = useState(0);

  const [monitorOverride, setMonitorOverride] = useState<{
    asset: SupportedAsset;
    optionType?: OptionType;
    expiry?: string;
    strike?: number;
  } | null>(null);

  const [policy, setPolicy] = useState<AgentSessionPolicy>(() =>
    createDefaultAgentPolicy(initialSnapshot.updatedAtMs),
  );
  const [paperFills, setPaperFills] = useState<PaperOrderFill[]>([]);
  const [drawerValuation, setDrawerValuation] = useState<ContractValuation | null>(null);
  const [staleWsAgeMs, setStaleWsAgeMs] = useState<number>(0);

  const snapshotRef = useRef(snapshot);
  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    const onStaleEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ ageMs?: number }>).detail;
      setStaleWsAgeMs(typeof detail?.ageMs === "number" ? detail.ageMs : 0);
    };
    window.addEventListener("optiflow:ws-stale", onStaleEvent);
    return () => window.removeEventListener("optiflow:ws-stale", onStaleEvent);
  }, []);

  const isFeedStale = staleWsAgeMs > 2000;

  const handleThemeChange = (next: ThemeMode) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  };

  // Load market data when asset changes, manual refresh clicked, or 60s timer ticks
  const fetchMarketForAsset = useCallback(
    async (asset: SupportedAsset, forceRefresh = false) => {
      setLoadingMarket(true);
      try {
        const res = await fetch(
          `/api/options/market?asset=${encodeURIComponent(asset)}${forceRefresh ? "&refresh=1" : ""}`,
          { cache: "no-store" },
        );
        if (!res.ok) return null;
        const data = (await res.json()) as AggregatedMarketSnapshot;
        setSnapshot(data);
        return data;
      } catch {
        return null;
      } finally {
        setLoadingMarket(false);
      }
    },
    [],
  );

  // Automatic 60-second live refresh — runs only while the tab is visible
  useEffect(() => {
    if (!autoRefresh) return;

    const tick = () => {
      if (document.visibilityState !== "visible") return;
      void fetchMarketForAsset(snapshotRef.current.asset, false);
    };

    const intervalId = window.setInterval(tick, AUTO_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        const ageMs = Date.now() - snapshotRef.current.updatedAtMs;
        if (ageMs >= AUTO_REFRESH_MS) {
          void fetchMarketForAsset(snapshotRef.current.asset, false);
        }
      }
    };

    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [autoRefresh, fetchMarketForAsset]);

  // Deterministic optimization (<16ms local recalculation)
  const optimization = useMemo(
    () =>
      optimizeContractsForIntent(snapshot.contracts, intent, {
        ivShift,
        nowMs: snapshot.updatedAtMs,
      }),
    [snapshot.contracts, snapshot.updatedAtMs, intent, ivShift],
  );

  const activeCard =
    optimization.cards[activeCardIdx] ?? optimization.cards[0] ?? null;

  const activeGexRegime = useMemo(() => {
    if (snapshot.asset === initialSnapshot.asset) {
      return initialRegime.gex.regime;
    }
    return computeDealerGexProfile(snapshot.contracts, snapshot.spotUsd, {
      nowMs: snapshot.updatedAtMs,
    }).regime;
  }, [
    snapshot.asset,
    snapshot.contracts,
    snapshot.spotUsd,
    snapshot.updatedAtMs,
    initialSnapshot.asset,
    initialRegime.gex.regime,
  ]);

  const impliedDistribution = useMemo(
    () =>
      buildMarketImpliedDistribution({
        contracts: snapshot.contracts,
        intent,
        breakevenUsd: activeCard?.valuation.breakevenUsd ?? null,
        nowMs: snapshot.updatedAtMs,
      }),
    [snapshot.contracts, snapshot.updatedAtMs, intent, activeCard],
  );

  const executionPlaybook = useMemo(
    () =>
      activeCard
        ? buildExecutionPlaybook({
            valuation: activeCard.valuation,
            intent,
            gexRegime: activeGexRegime,
          })
        : null,
    [activeCard, intent, activeGexRegime],
  );

  const didMountUrlSyncRef = useRef(false);
  useEffect(() => {
    if (!didMountUrlSyncRef.current) {
      didMountUrlSyncRef.current = true;
      return;
    }
    try {
      const qs = buildScenarioShareQuery(intent);
      const nextUrl = `${window.location.pathname}?${qs}${window.location.hash}`;
      window.history.replaceState(null, "", nextUrl);
    } catch {
      // Ignore history API restrictions
    }
  }, [
    intent.asset,
    intent.targetPrice,
    intent.horizonDays,
    intent.budgetUsd,
    intent.settlementPreference,
    intent,
  ]);

  const handleCopyScenarioLink = async () => {
    const qs = buildScenarioShareQuery(intent);
    const fullUrl = `${window.location.origin}${window.location.pathname}?${qs}`;
    try {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}?${qs}${window.location.hash}`,
      );
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl);
      }
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  const leadContract = optimization.cards[0]?.valuation.contract ?? snapshot.contracts[0] ?? null;
  const activeOverride =
    monitorOverride && monitorOverride.asset === snapshot.asset ? monitorOverride : null;
  const monitorOptionType: OptionType =
    activeOverride?.optionType ?? leadContract?.optionType ?? "put";
  const monitorExpiry =
    activeOverride?.expiry ?? leadContract?.expiryDate ?? "";
  const monitorStrike =
    activeOverride?.strike ?? leadContract?.strike ?? 1100;

  const setMonitorOptionType = (optionType: OptionType) =>
    setMonitorOverride((prev) => ({
      ...(prev && prev.asset === snapshot.asset ? prev : { asset: snapshot.asset }),
      optionType,
    }));
  const setMonitorExpiry = (expiry: string) =>
    setMonitorOverride((prev) => ({
      ...(prev && prev.asset === snapshot.asset ? prev : { asset: snapshot.asset }),
      expiry,
    }));
  const setMonitorStrike = (strike: number) =>
    setMonitorOverride((prev) => ({
      ...(prev && prev.asset === snapshot.asset ? prev : { asset: snapshot.asset }),
      strike,
    }));

  const runCrossMarketScanNow = useCallback(
    async (
      params: {
        asset: SupportedAsset;
        budgetUsd: number;
        targetPrice: number;
        horizonDays: number;
        rawQuery?: string;
        forceRefresh?: boolean;
      },
    ) => {
      setScanningCross(true);
      try {
        const res = await fetch("/api/scan/cross-market", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        });
        if (!res.ok) return;
        const data = (await res.json()) as CrossMarketScanResult;
        setCrossMarket(data);
      } catch {
        // Keep previous snapshot on network hiccup
      } finally {
        setScanningCross(false);
      }
    },
    [],
  );

  const applyNaturalQuery = async (text: string) => {
    setQueryInput(text);
    const parsed = parseForecastDeterministic(text, {
      [snapshot.asset]: snapshot.spotUsd,
    });

    if (parsed.asset !== snapshot.asset) {
      const fresh = await fetchMarketForAsset(parsed.asset);
      const updated = parseForecastDeterministic(
        text,
        fresh ? { [fresh.asset]: fresh.spotUsd } : undefined,
      );
      setIntent(updated);
      setIvShift(defaultEarlyExitIvShift(updated.currentSpot, updated.targetPrice));
      setActiveCardIdx(0);
      void runCrossMarketScanNow({
        asset: updated.asset,
        budgetUsd: updated.budgetUsd,
        targetPrice: updated.targetPrice,
        horizonDays: updated.horizonDays,
        rawQuery: text,
      });
      return;
    }

    setIntent(parsed);
    setIvShift(defaultEarlyExitIvShift(parsed.currentSpot, parsed.targetPrice));
    setActiveCardIdx(0);
    void runCrossMarketScanNow({
      asset: parsed.asset,
      budgetUsd: parsed.budgetUsd,
      targetPrice: parsed.targetPrice,
      horizonDays: parsed.horizonDays,
      rawQuery: text,
    });
  };

  const handleIntentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void applyNaturalQuery(queryInput);
  };

  const handleAssetChipChange = async (nextAsset: SupportedAsset) => {
    const fresh = await fetchMarketForAsset(nextAsset);
    const nextSpot = fresh?.spotUsd ?? intent.currentSpot;
    const moveRatio =
      intent.currentSpot > 0 ? intent.targetPrice / intent.currentSpot : 0.62;
    const nextTarget = Number((nextSpot * moveRatio).toFixed(nextSpot < 10 ? 2 : 0));
    setIntent((prev) => ({
      ...prev,
      asset: nextAsset,
      currentSpot: nextSpot,
      targetPrice: nextTarget,
      direction: nextTarget < nextSpot ? "bearish" : "bullish",
    }));
    setActiveCardIdx(0);
  };

  const handleCompare10Venues = (val: ContractValuation) => {
    setMonitorOverride({
      asset: snapshot.asset,
      optionType: val.contract.optionType,
      expiry: val.contract.expiryDate,
      strike: val.contract.strike,
    });
    const el = document.getElementById("venues");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handlePaperFill = (fill: PaperOrderFill) => {
    setPaperFills((prev) => [fill, ...prev]);
    setPolicy((prev) => ({
      ...prev,
      dailySpentUsd: Number((prev.dailySpentUsd + fill.ticket.spendUsd).toFixed(2)),
    }));
  };

  const handleInspectLockInAgent = (lock: SuperReplicationLock) => {
    const matchingVal =
      optimization.allEvaluated.find(
        (v) =>
          v.contract.venueId === lock.optionVenueId &&
          v.contract.expiryDate === lock.expiryDate &&
          (v.contract.strike === lock.upperStrike || v.contract.strike === lock.lowerStrike),
      ) ?? optimization.cards[0]?.valuation;
    if (matchingVal) {
      setDrawerValuation(matchingVal);
    } else {
      const el = document.getElementById("agent");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const targetMovePct =
    intent.currentSpot > 0
      ? ((intent.targetPrice - intent.currentSpot) / intent.currentSpot) * 100
      : 0;

  const updatedUtc = formatUtcTime(snapshot.updatedAtMs);

  return (
    <div className="of-root" data-theme={theme}>
      <a
        href="#forecast"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 of-btn of-btn-primary text-xs"
      >
        Skip to main content
      </a>

      {/* Floating Sticky Header */}
      <header
        className="of-glass sticky top-0 z-40"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <div className="max-w-[1280px] mx-auto px-4 md:px-6 min-h-[68px] py-2 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <a
              href="#top"
              translate="no"
              className="inline-flex items-center gap-2 no-underline shrink-0"
              style={{ color: "var(--text-primary)" }}
            >
              <span
                aria-hidden="true"
                className="w-8 h-8 rounded-xl inline-flex items-center justify-center font-bold text-sm"
                style={{
                  background: "var(--accent-primary)",
                  color: "var(--accent-primary-ink)",
                }}
              >
                O
              </span>
              <span className="font-bold text-base tracking-tight whitespace-nowrap">
                coin.im{" "}
                <span className="font-medium" style={{ color: "var(--text-muted)" }}>
                  · OptiFlow
                </span>
              </span>
            </a>

            <nav
              aria-label="Primary sections"
              className="hidden lg:flex items-center gap-0.5 ml-2"
            >
              {[
                { href: "#forecast", label: "Matcher" },
                { href: "#cross-market", label: "Arb" },
                { href: "#venues", label: "Top-10" },
                { href: "#lifecycle", label: "Lifecycle" },
                { href: "#agent", label: "Sandbox" },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="of-touch px-2.5 rounded-xl inline-flex items-center text-[13px] font-medium no-underline whitespace-nowrap transition-colors"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>

          {/* Controls: Plain / Pro Mode + 3 Themes + Auto-60s Live Refresh */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <div
              className="inline-flex p-0.5 rounded-xl"
              role="group"
              aria-label="Display density"
              style={{
                background: "var(--bg-surface-elevated)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <button
                type="button"
                onClick={() => setProMode(false)}
                aria-pressed={!proMode}
                className="of-touch px-3 rounded-[10px] text-xs font-semibold border-0 cursor-pointer"
                style={{
                  background: !proMode ? "var(--accent-primary)" : "transparent",
                  color: !proMode ? "var(--accent-primary-ink)" : "var(--text-secondary)",
                }}
              >
                Plain
              </button>
              <button
                type="button"
                onClick={() => setProMode(true)}
                aria-pressed={proMode}
                className="of-touch px-3 rounded-[10px] text-xs font-semibold border-0 cursor-pointer"
                style={{
                  background: proMode ? "var(--accent-primary)" : "transparent",
                  color: proMode ? "var(--accent-primary-ink)" : "var(--text-secondary)",
                }}
              >
                Pro
              </button>
            </div>

            <div
              className="inline-flex p-0.5 rounded-xl"
              role="group"
              aria-label="Color theme"
              style={{
                background: "var(--bg-surface-elevated)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {(
                [
                  { id: "light", label: "Light" },
                  { id: "dark", label: "Dark" },
                  { id: "high-contrast", label: "HC" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleThemeChange(t.id)}
                  aria-pressed={theme === t.id}
                  title={t.id === "high-contrast" ? "High Contrast" : t.label}
                  className="of-touch px-2.5 rounded-[10px] text-xs font-semibold border-0 cursor-pointer"
                  style={{
                    background:
                      theme === t.id ? "var(--bg-surface)" : "transparent",
                    color:
                      theme === t.id ? "var(--text-primary)" : "var(--text-muted)",
                    border:
                      theme === t.id ? "1px solid var(--border-strong)" : "1px solid transparent",
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              aria-pressed={autoRefresh}
              title={
                autoRefresh
                  ? `Auto-refresh every 60s while tab is active (last updated ${updatedUtc} UTC). Click to pause.`
                  : `Auto-refresh paused (last updated ${updatedUtc} UTC). Click to resume.`
              }
              className="of-btn text-xs px-2.5 whitespace-nowrap of-num"
            >
              {autoRefresh ? "Auto 60s" : "Paused"}
            </button>

            <button
              type="button"
              onClick={() => void fetchMarketForAsset(snapshot.asset, true)}
              disabled={loadingMarket}
              className="of-btn text-xs px-3 whitespace-nowrap of-num"
              title={`Updated ${updatedUtc} UTC — click to refresh all 10 exchanges now`}
            >
              {loadingMarket ? "Updating…" : `Live ${snapshot.liveVenueCount}/10`}
            </button>
          </div>
        </div>
      </header>

      {/* Stale WebSocket / Orderbook Watchdog Banner (>2s) */}
      {isFeedStale ? (
        <div
          data-testid="stale-ws-banner"
          role="alert"
          className="max-w-[1280px] mx-auto px-4 md:px-6 pt-3"
        >
          <div
            className="rounded-xl px-4 py-2.5 text-xs md:text-sm font-semibold flex flex-wrap items-center justify-between gap-2 of-num"
            style={{
              background: "var(--signal-loss-soft)",
              border: "1px solid var(--signal-loss)",
              color: "var(--signal-loss)",
            }}
          >
            <span>
              STALE ORDERBOOK (WS lag {(staleWsAgeMs / 1000).toFixed(1)}s &gt; 2.0s): order submission locked until resync.
            </span>
            <button
              type="button"
              onClick={() => {
                setStaleWsAgeMs(0);
                void fetchMarketForAsset(snapshot.asset, true);
              }}
              className="of-btn of-btn-danger text-xs py-1 px-3 min-h-[36px]"
            >
              Resync Book
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Workspace */}
      <main id="top" className="max-w-[1280px] mx-auto px-4 md:px-6 py-6 md:py-10 space-y-12">
        <RegimeCompass data={initialRegime} proMode={proMode} />

        {/* ZONE 1: FORECAST MATCHER + TOP-3 + PAYOFF CURVE */}
        <section id="forecast" className="scroll-mt-24 space-y-6" aria-labelledby="hero-title">
          <div className="max-w-[70ch]">
            <h1
              id="hero-title"
              className="text-3xl md:text-4xl font-semibold tracking-tight m-0 leading-tight"
            >
              Compare crypto options and prediction markets by real all-in cost
            </h1>
            <p
              className="text-base md:text-lg m-0 mt-3"
              style={{ color: "var(--text-secondary)" }}
            >
              Enter a price target, horizon, and budget. OptiFlow sweeps L2 orderbooks across 10 options exchanges and 10 prediction markets, applies each venue&apos;s fee cap, and flags strike traps before you place a trade.
            </p>
          </div>

          {/* Forecast Intent Bar */}
          <form
            onSubmit={handleIntentSubmit}
            className="of-glass rounded-2xl p-2.5 md:p-3 flex flex-col sm:flex-row gap-2.5"
            style={{
              border: "1px solid var(--border-strong)",
              boxShadow: "var(--shadow-soft)",
            }}
          >
            <label htmlFor="of-intent-input" className="sr-only">
              Describe your crypto price forecast, timeframe, and budget
            </label>
            <input
              id="of-intent-input"
              name="forecastQuery"
              type="text"
              autoComplete="off"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="ETH drops to $900 in 80 days, budget $500…"
              className="w-full bg-transparent border-0 px-3.5 py-3 text-base md:text-lg outline-none"
              style={{ color: "var(--text-primary)", minHeight: "48px" }}
            />
            <button
              type="submit"
              className="of-btn of-btn-primary shrink-0 px-5 text-sm md:text-base"
            >
              Find Contracts
            </button>
          </form>

          {/* Quick Presets + Shareable Permalink */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                Examples:
              </span>
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => void applyNaturalQuery(preset.query)}
                  className="of-touch px-3.5 py-2 rounded-full text-xs md:text-sm font-medium cursor-pointer transition-colors"
                  style={{
                    background: "var(--bg-surface)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleCopyScenarioLink()}
              className="of-btn text-xs px-3.5 whitespace-nowrap"
              title="Copy a direct URL for this exact asset, target, horizon, and budget"
            >
              {linkCopied ? "Link Copied" : "Copy Scenario Link"}
            </button>
          </div>

          {/* Interactive Scenario Chips (<16ms local recalculation) */}
          <div
            className="of-surface rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
            aria-label="Scenario parameters"
          >
            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-asset"
                className="block text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Asset · spot{" "}
                <span className="of-num">{formatUsd(intent.currentSpot, intent.currentSpot < 10 ? 2 : 0)}</span>
              </label>
              <select
                id="chip-asset"
                name="asset"
                value={intent.asset}
                onChange={(e) => void handleAssetChipChange(e.target.value as SupportedAsset)}
                className="w-full bg-transparent border-0 text-sm font-semibold outline-none cursor-pointer"
                style={{ color: "var(--text-primary)", minHeight: "32px" }}
              >
                {CHIP_ASSETS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-target"
                className="flex justify-between text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                <span>Target Price (USD)</span>
                <span
                  className="of-num font-semibold"
                  style={{
                    color: targetMovePct >= 0 ? "var(--signal-profit)" : "var(--signal-loss)",
                  }}
                >
                  {targetMovePct >= 0 ? "↗ " : "↘ "}
                  {formatSignedPct(targetMovePct, 1)}
                </span>
              </label>
              <input
                id="chip-target"
                name="targetPrice"
                type="number"
                inputMode="decimal"
                min={0.01}
                step={intent.currentSpot > 5000 ? 500 : intent.currentSpot > 200 ? 25 : 1}
                value={intent.targetPrice}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    setIntent((prev) => ({
                      ...prev,
                      targetPrice: val,
                      direction: val < prev.currentSpot ? "bearish" : "bullish",
                    }));
                  }
                }}
                className="of-num w-full bg-transparent border-0 text-sm font-semibold outline-none"
                style={{ color: "var(--text-primary)", minHeight: "32px" }}
              />
            </div>

            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-horizon"
                className="flex justify-between text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                <span>Horizon (days)</span>
                <span className="of-num">{formatDateEn(intent.targetDate)}</span>
              </label>
              <input
                id="chip-horizon"
                name="horizonDays"
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                value={intent.horizonDays}
                onChange={(e) => {
                  const days = Math.min(365, Math.max(1, Number(e.target.value) || 1));
                  const targetDate = new Date(Date.now() + days * 86_400_000)
                    .toISOString()
                    .slice(0, 10);
                  setIntent((prev) => ({ ...prev, horizonDays: days, targetDate }));
                }}
                className="of-num w-full bg-transparent border-0 text-sm font-semibold outline-none"
                style={{ color: "var(--text-primary)", minHeight: "32px" }}
              />
            </div>

            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-budget"
                className="block text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Budget / Max Loss ($)
              </label>
              <input
                id="chip-budget"
                name="budgetUsd"
                type="number"
                inputMode="numeric"
                min={25}
                max={250000}
                step={50}
                value={intent.budgetUsd}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    setIntent((prev) => ({ ...prev, budgetUsd: val }));
                  }
                }}
                className="of-num w-full bg-transparent border-0 text-sm font-semibold outline-none"
                style={{ color: "var(--text-primary)", minHeight: "32px" }}
              />
            </div>

            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-settlement"
                className="block text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Settlement Currency
              </label>
              <select
                id="chip-settlement"
                name="settlementPreference"
                value={intent.settlementPreference}
                onChange={(e) =>
                  setIntent((prev) => ({
                    ...prev,
                    settlementPreference: e.target.value as ForecastIntent["settlementPreference"],
                  }))
                }
                className="w-full bg-transparent border-0 text-sm font-semibold outline-none cursor-pointer"
                style={{ color: "var(--text-primary)", minHeight: "32px" }}
              >
                <option value="any">All (Stablecoin + Coin)</option>
                <option value="stablecoin">Linear only (USDT / USDC)</option>
                <option value="coin">Inverse only (ETH / BTC)</option>
              </select>
            </div>
          </div>

          {/* Strike Trap Guardrail */}
          {optimization.trapAdvisory.triggered ? (
            <aside
              className="rounded-2xl p-4 md:p-5 space-y-1 text-sm"
              style={{
                background: "var(--signal-warn-soft)",
                border: "1px solid color-mix(in oklch, var(--signal-warn) 48%, transparent)",
              }}
              aria-label="Strike trap warning"
            >
              <strong className="block" style={{ color: "var(--signal-warn)" }}>
                {optimization.trapAdvisory.headline}
              </strong>
              <p className="m-0 max-w-[74ch]" style={{ color: "var(--text-primary)" }}>
                {optimization.trapAdvisory.explanation}
              </p>
              {optimization.trapAdvisory.expiryComparison ? (
                <p className="m-0 text-xs md:text-sm max-w-[74ch]" style={{ color: "var(--text-secondary)" }}>
                  {optimization.trapAdvisory.expiryComparison}
                </p>
              ) : null}
            </aside>
          ) : null}

          {/* Top-3 Contracts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {optimization.cards.map((card, idx) => {
              const v = card.valuation;
              const isSelected = idx === activeCardIdx;
              const isProfit = v.settlement.usdNetProfit >= 0;
              const probClamped = Math.min(98, Math.max(2, v.marketProbProfitPct));
              const depthRatio = Math.min(
                100,
                Math.round((v.execution.availableDepthUsd / Math.max(1, intent.budgetUsd * 5)) * 100),
              );

              return (
                <article
                  key={`${card.tier}-${v.contract.id}`}
                  onClick={() => setActiveCardIdx(idx)}
                  className="of-surface rounded-2xl p-5 flex flex-col justify-between gap-4 cursor-pointer transition-colors"
                  style={{
                    borderColor: isSelected ? "var(--accent-primary)" : "var(--border-subtle)",
                    boxShadow: isSelected ? "0 0 0 1px var(--accent-primary)" : undefined,
                  }}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`of-badge ${
                            card.tier === "max_roi" ? "of-badge-profit" : "of-badge-neutral"
                          }`}
                        >
                          {card.tierLabel}
                        </span>
                        <p className="text-xs m-0 mt-1" style={{ color: "var(--text-muted)" }}>
                          {card.tierSubtitle}
                        </p>
                      </div>
                      <span
                        className={`of-badge ${
                          v.contract.settlementType === "inverse"
                            ? "of-badge-warn"
                            : "of-badge-neutral"
                        }`}
                      >
                        {v.contract.settlementCurrency}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <strong>{v.contract.venueName}</strong>
                      <span className="of-badge of-badge-profit">Lowest All-In</span>
                      {v.contract.dataStatus === "live" ? (
                        <span className="of-badge of-badge-profit">Live</span>
                      ) : (
                        <span className="of-badge of-badge-demo">DEMO SNAPSHOT</span>
                      )}
                    </div>

                    <h3 className="text-base md:text-lg font-semibold m-0 leading-snug">
                      <TermTooltip
                        termKey={v.contract.optionType}
                        label={v.contract.optionType === "put" ? "Put" : "Call"}
                      />{" "}
                      <span className="of-num">{formatUsd(v.contract.strike, 0)}</span> ·{" "}
                      {formatDateEn(v.contract.expiryDate)}
                      <span
                        className="block text-xs font-normal mt-0.5"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {v.valuationMode === "bs_early_exit"
                          ? `Early exit on day ${intent.horizonDays} (+${Math.round(v.remainingDaysAfterTarget)}d remaining)`
                          : `Hold to expiry (${Math.round(v.daysToExpiry)}d)`}
                      </span>
                    </h3>

                    <div
                      className="grid grid-cols-2 gap-3 p-3.5 rounded-xl of-num"
                      style={{
                        background: "var(--bg-surface-elevated)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Total Outlay
                        </div>
                        <div className="text-lg font-semibold mt-0.5">
                          {formatUsd(v.execution.totalSpentUsd, 0)}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {v.execution.filledContracts.toFixed(2)} {v.contract.asset} · All-In{" "}
                          {formatUsd(v.execution.allInPricePerContractUsd, 1)}
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Payout at {formatUsd(intent.targetPrice, 0)}
                        </div>
                        <div className="text-lg font-semibold mt-0.5">
                          {formatUsd(v.settlement.usdNetPayout, 0)}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          after exit fees
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Net Profit
                        </div>
                        <div
                          className="text-lg font-semibold mt-0.5"
                          style={{
                            color: isProfit ? "var(--signal-profit)" : "var(--signal-loss)",
                          }}
                        >
                          {isProfit ? "↗ " : "↘ "}
                          {formatSignedUsd(v.settlement.usdNetProfit, 0)}
                        </div>
                        <div
                          className="text-xs font-semibold"
                          style={{
                            color: isProfit ? "var(--signal-profit)" : "var(--signal-loss)",
                          }}
                        >
                          {formatSignedPct(v.settlement.usdRoiPct, 1)} ROI
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          <TermTooltip termKey="breakeven" label="Breakeven" />
                        </div>
                        <div className="text-lg font-semibold mt-0.5">
                          {formatUsd(v.breakevenUsd, 0)}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Max loss = {formatUsd(v.execution.totalSpentUsd, 0)}
                        </div>
                      </div>
                    </div>

                    {v.settlement.coinRoiPct !== null ? (
                      <p
                        className="text-[11px] m-0 p-2.5 rounded-xl"
                        style={{
                          background: "var(--signal-warn-soft)",
                          color: "var(--signal-warn)",
                        }}
                      >
                        Inverse ({v.contract.settlementCurrency}): coin return{" "}
                        <strong className="of-num">
                          {formatSignedPct(v.settlement.coinRoiPct, 1)}
                        </strong>
                        , while idle coin collateral moves{" "}
                        <strong className="of-num">
                          {formatSignedPct(v.settlement.collateralUsdChangePct ?? 0, 1)}
                        </strong>{" "}
                        in USD.
                      </p>
                    ) : null}

                    <div className="space-y-2 text-xs of-num">
                      <div>
                        <div className="flex justify-between mb-1">
                          <span style={{ color: "var(--text-secondary)" }}>
                            <TermTooltip termKey="probability" label="Implied Hit Rate" />
                          </span>
                          <strong>~{probClamped.toFixed(0)}%</strong>
                        </div>
                        <div
                          className="w-full h-1.5 rounded-full overflow-hidden"
                          style={{ background: "var(--bg-surface-elevated)" }}
                        >
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${probClamped}%`,
                              background: "var(--accent-primary)",
                            }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between mb-1">
                          <span style={{ color: "var(--text-secondary)" }}>Orderbook Depth</span>
                          <strong>
                            {formatUsdCompact(v.execution.availableDepthUsd)} · slip{" "}
                            {v.execution.slippagePct.toFixed(2)}%
                          </strong>
                        </div>
                        <div
                          className="w-full h-1.5 rounded-full overflow-hidden"
                          style={{ background: "var(--bg-surface-elevated)" }}
                        >
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(12, depthRatio)}%`,
                              background: v.execution.lowLiquidity
                                ? "var(--signal-warn)"
                                : "var(--signal-profit)",
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {proMode ? (
                      <div
                        className="of-mono text-[11px] pt-2 flex flex-wrap gap-x-3 gap-y-1"
                        style={{
                          borderTop: "1px solid var(--border-subtle)",
                          color: "var(--text-muted)",
                        }}
                      >
                        <span>IV {((v.contract.markIv ?? 0.7) * 100).toFixed(1)}%</span>
                        <span>Δ {v.greeks.delta.toFixed(2)}</span>
                        <span>Γ {v.greeks.gamma.toFixed(4)}</span>
                        <span>Θ {formatUsd(v.greeks.thetaPerDay, 2)}/d</span>
                        <span>Vega {formatUsd(v.greeks.vegaPer1Pct, 2)}</span>
                      </div>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCompare10Venues(v);
                      }}
                      className="of-btn text-xs px-3"
                    >
                      Compare 10 Venues
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDrawerValuation(v);
                      }}
                      className="of-btn of-btn-primary text-xs px-3"
                    >
                      Prepare Ticket
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {activeCard ? (
            <PayoffVisualizer
              valuation={activeCard.valuation}
              intent={intent}
              ivShift={ivShift}
              onIvShiftChange={setIvShift}
              proMode={proMode}
            />
          ) : null}

          <ImpliedDistributionPanel
            distribution={impliedDistribution}
            breakevenUsd={activeCard?.valuation.breakevenUsd ?? null}
            proMode={proMode}
          />

          {executionPlaybook ? (
            <ExecutionPlaybookPanel
              playbook={executionPlaybook}
              gexRegime={activeGexRegime}
              asset={intent.asset}
              spotUsd={intent.currentSpot}
            />
          ) : null}

          {crossMarket?.unifiedComparison ? (
            <UnifiedComparisonPanel
              comparison={crossMarket.unifiedComparison}
              proMode={proMode}
              onJumpToScanner={() => {
                const el = document.getElementById("cross-market");
                if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            />
          ) : null}
        </section>

        <CrossMarketScanner
          scan={crossMarket}
          scanning={scanningCross}
          proMode={proMode}
          onRunScan={(forceRefresh) =>
            void runCrossMarketScanNow({
              asset: intent.asset,
              budgetUsd: intent.budgetUsd,
              targetPrice: intent.targetPrice,
              horizonDays: intent.horizonDays,
              rawQuery: queryInput,
              forceRefresh,
            })
          }
          onInspectLockInAgent={handleInspectLockInAgent}
        />

        <Top10Matrix
          snapshot={snapshot}
          intent={intent}
          selectedAsset={snapshot.asset}
          selectedOptionType={monitorOptionType}
          selectedExpiry={monitorExpiry}
          selectedStrike={monitorStrike}
          budgetUsd={intent.budgetUsd}
          proMode={proMode}
          loadingMarket={loadingMarket}
          onAssetChange={(a) => void handleAssetChipChange(a)}
          onOptionTypeChange={setMonitorOptionType}
          onExpiryChange={setMonitorExpiry}
          onStrikeChange={setMonitorStrike}
          onBudgetChange={(b) => setIntent((prev) => ({ ...prev, budgetUsd: b }))}
          onPrepareTrade={(val) => setDrawerValuation(val)}
        />

        <LifecycleAgentOps
          data={initialLifecycle}
          killSwitchActive={policy.killSwitchActive}
          onToggleKillSwitch={() =>
            setPolicy((prev) => ({
              ...prev,
              killSwitchActive: !prev.killSwitchActive,
            }))
          }
          gexRegimeLabel={initialRegime.gex.regimeLabelRu}
        />

        <TelegramDaemonPanel asset={snapshot.asset} />

        <AgentSandbox
          policy={policy}
          fills={paperFills}
          onPolicyChange={setPolicy}
        />
      </main>

      <footer
        className="mt-12 py-8"
        style={{ borderTop: "1px solid var(--border-subtle)" }}
      >
        <div
          className="max-w-[1280px] mx-auto px-4 md:px-6 flex flex-wrap items-center justify-between gap-4 text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          <div>
            <strong translate="no" style={{ color: "var(--text-secondary)" }}>
              coin.im · OptiFlow
            </strong>{" "}
            — deterministic crypto options and prediction-market pricing engine (Phase 1: analytics and paper sandbox).
          </div>
          <div className="flex items-center gap-3 of-num">
            <span>Auto-refresh every 60s on active tab</span>
            <span>·</span>
            <span>Updated {updatedUtc} UTC</span>
          </div>
        </div>
      </footer>

      <TradeTicketDrawer
        key={drawerValuation?.contract.id ?? "closed"}
        valuation={drawerValuation}
        policy={policy}
        feedStale={isFeedStale}
        onClose={() => setDrawerValuation(null)}
        onPaperFill={handlePaperFill}
      />
    </div>
  );
}
