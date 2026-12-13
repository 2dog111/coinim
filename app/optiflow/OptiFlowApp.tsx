"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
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
  formatDateRu,
  formatSignedPct,
  formatSignedUsd,
  formatUsd,
  formatUsdCompact,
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

type ThemeMode = "dark" | "light" | "high-contrast";

const PRESETS = [
  {
    label: "ETH → $900 за 80 дней ($500)",
    query: "Эфириум через 80 дней будет стоить 900 долларов, бюджет 500$",
  },
  {
    label: "BTC рост +25% за месяц ($1,000)",
    query: "BTC рост +25% за месяц, бюджет $1000",
  },
  {
    label: "Защитить 1 ETH от падения",
    query: "Защитить 1 ETH от падения -25% за 60 дней",
  },
];

const CHIP_ASSETS: SupportedAsset[] = ["ETH", "BTC", "SOL", "XRP", "HYPE"];

interface OptiFlowAppProps {
  initialSnapshot: AggregatedMarketSnapshot;
  initialCrossMarket: CrossMarketScanResult;
  initialRegime: RegimeCompassData;
  initialLifecycle: LifecycleOpsSnapshot;
}

export function OptiFlowApp({
  initialSnapshot,
  initialCrossMarket,
  initialRegime,
  initialLifecycle,
}: OptiFlowAppProps) {
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [proMode, setProMode] = useState(false);

  const [snapshot, setSnapshot] = useState<AggregatedMarketSnapshot>(initialSnapshot);
  const [crossMarket, setCrossMarket] = useState<CrossMarketScanResult | null>(initialCrossMarket);
  const [loadingMarket, setLoadingMarket] = useState(false);
  const [scanningCross, setScanningCross] = useState(false);

  const [queryInput, setQueryInput] = useState(PRESETS[0].query);
  const [intent, setIntent] = useState<ForecastIntent>(() =>
    parseForecastDeterministic(PRESETS[0].query, {
      [initialSnapshot.asset]: initialSnapshot.spotUsd,
    }),
  );

  const [ivShift, setIvShift] = useState<number>(() =>
    defaultEarlyExitIvShift(initialSnapshot.spotUsd, 900),
  );
  const [activeCardIdx, setActiveCardIdx] = useState(0);

  // Derive Zone 2 defaults cleanly without cascading setState effects
  const [monitorOverride, setMonitorOverride] = useState<{
    asset: SupportedAsset;
    optionType?: OptionType;
    expiry?: string;
    strike?: number;
  } | null>(null);

  // Zone 3 Agent sandbox state
  const [policy, setPolicy] = useState<AgentSessionPolicy>(() =>
    createDefaultAgentPolicy(initialSnapshot.updatedAtMs),
  );
  const [paperFills, setPaperFills] = useState<PaperOrderFill[]>([]);
  const [drawerValuation, setDrawerValuation] = useState<ContractValuation | null>(null);
  const [staleWsAgeMs, setStaleWsAgeMs] = useState<number>(0);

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
    setTheme(next);
    try {
      window.localStorage.setItem("optiflow-theme", next);
    } catch {
      // ignore
    }
  };

  // Load market data when asset changes or manual refresh clicked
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

  // Run deterministic optimization (<16ms local recalculation)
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

  // Apply natural-language query immediately (deterministic <1ms) + load asset if switched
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

  return (
    <div className="of-root" data-theme={theme}>
      {/* Floating Sticky Header (Restrained Liquid Glass permitted here) */}
      <header
        className="of-glass sticky top-0 z-40"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <div className="max-w-[1280px] mx-auto px-4 md:px-6 min-h-[68px] py-2 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <a
              href="#top"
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
              aria-label="Разделы платформы"
              className="hidden lg:flex items-center gap-0.5 ml-2"
            >
              {[
                { href: "#forecast", label: "AI-Подбор" },
                { href: "#cross-market", label: "Вилки и Комбо" },
                { href: "#venues", label: "Топ-10 опционов" },
                { href: "#lifecycle", label: "Позиции & MCP" },
                { href: "#agent", label: "Песочница" },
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

          {/* Controls: Plain / Pro Mode + 3 Themes + Live Refresh */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Plain vs Pro Mode Switch */}
            <div
              className="inline-flex p-0.5 rounded-xl"
              role="group"
              aria-label="Режим интерфейса"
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
                Понятный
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

            {/* 3-Theme Switcher (Dark / Light / High-Contrast) */}
            <div
              className="inline-flex p-0.5 rounded-xl"
              role="group"
              aria-label="Тема оформления"
              style={{
                background: "var(--bg-surface-elevated)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {(
                [
                  { id: "dark", label: "Dark" },
                  { id: "light", label: "Light" },
                  { id: "high-contrast", label: "HC" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleThemeChange(t.id)}
                  aria-pressed={theme === t.id}
                  title={
                    t.id === "high-contrast" ? "High-Contrast (максимальный контраст)" : t.label
                  }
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
              onClick={() => void fetchMarketForAsset(snapshot.asset, true)}
              disabled={loadingMarket}
              className="of-btn text-xs px-3"
              title="Обновить котировки с площадок"
            >
              {loadingMarket ? "Обновляю..." : `↻ Live (${snapshot.liveVenueCount}/10)`}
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
              ▲ УСТАРЕВШИЙ СТАКАН (WS STALE {(staleWsAgeMs / 1000).toFixed(1)}s &gt; 2.0s): отправка ордеров заблокирована до ресинка.
            </span>
            <button
              type="button"
              onClick={() => {
                setStaleWsAgeMs(0);
                void fetchMarketForAsset(snapshot.asset, true);
              }}
              className="of-btn of-btn-danger text-xs py-1 px-3 min-h-[34px]"
            >
              Пересинхронизировать
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Cohesive Single-Space Workspace */}
      <main id="top" className="max-w-[1280px] mx-auto px-4 md:px-6 py-6 md:py-10 space-y-12">
        {/* Compact Market Regime Compass (GEX / Gamma Flip / SSVI / MJD) */}
        <RegimeCompass data={initialRegime} proMode={proMode} />

        {/* =================================================================
         * ZONE 1 (HERO): AI FORECAST MATCHER + TOP-3 + PAYOFF VISUALIZER
         * =============================================================== */}
        <section id="forecast" className="space-y-6" aria-labelledby="hero-title">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              <span className="of-badge of-badge-profit">
                ● Топ-10 площадок · декабрь 2026
              </span>
              <span className="of-badge of-badge-neutral">
                Детерминированный Black-Scholes + L2 VWAP
              </span>
            </div>
            <h1
              id="hero-title"
              className="text-3xl md:text-4xl font-semibold tracking-tight m-0 leading-tight"
            >
              Найдите самый выгодный криптоопцион под ваш прогноз за 10 секунд
            </h1>
            <p
              className="text-base md:text-lg m-0 mt-2.5"
              style={{ color: "var(--text-secondary)" }}
            >
              Введите цель по цене и сроку обычными словами — система прогонит бюджет по глубине стакана L2, учтет кэпы комиссий всех 10 бирж и покажет 3 понятных варианта без ловушек.
            </p>
          </div>

          {/* Liquid Glass AI Intent Bar (allowed by design system) */}
          <form
            onSubmit={handleIntentSubmit}
            className="of-glass rounded-2xl p-2.5 md:p-3 flex flex-col sm:flex-row gap-2.5"
            style={{
              border: "1px solid var(--border-strong)",
              boxShadow: "var(--shadow-soft)",
            }}
          >
            <label htmlFor="of-intent-input" className="sr-only">
              Опишите ваш прогноз по криптовалюте
            </label>
            <input
              id="of-intent-input"
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Опишите ваш прогноз, например: Эфириум через 80 дней будет стоить 900 долларов, бюджет 500$"
              className="w-full bg-transparent border-0 px-3.5 py-3 text-base md:text-lg outline-none"
              style={{ color: "var(--text-primary)", minHeight: "48px" }}
            />
            <button
              type="submit"
              className="of-btn of-btn-primary shrink-0 px-5 text-sm md:text-base"
            >
              Подобрать опцион ↗
            </button>
          </form>

          {/* Quick Clickable Presets */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              Быстрые сценарии:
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

          {/* Generative UI — Editable Interactive Chips (<16ms local recalculation) */}
          <div
            className="of-surface rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
            aria-label="Параметры сценария (редактируемые чипы)"
          >
            {/* Chip 1: Asset */}
            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-asset"
                className="block text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Актив · спот{" "}
                <span className="of-num">{formatUsd(intent.currentSpot, intent.currentSpot < 10 ? 2 : 0)}</span>
              </label>
              <select
                id="chip-asset"
                value={intent.asset}
                onChange={(e) => void handleAssetChipChange(e.target.value as SupportedAsset)}
                className="w-full bg-transparent border-0 text-sm font-semibold outline-none cursor-pointer"
                style={{ color: "var(--text-primary)", minHeight: "32px" }}
              >
                {CHIP_ASSETS.map((a) => (
                  <option key={a} value={a} style={{ color: "#111" }}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            {/* Chip 2: Target Price */}
            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-target"
                className="flex justify-between text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                <span>Цель (USD)</span>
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
                type="number"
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

            {/* Chip 3: Horizon */}
            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-horizon"
                className="flex justify-between text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                <span>Горизонт (дней)</span>
                <span className="of-num">~{formatDateRu(intent.targetDate)}</span>
              </label>
              <input
                id="chip-horizon"
                type="number"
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

            {/* Chip 4: Budget */}
            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-budget"
                className="block text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Бюджет / макс. риск ($)
              </label>
              <input
                id="chip-budget"
                type="number"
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

            {/* Chip 5: Settlement Preference */}
            <div className="of-surface-elevated rounded-xl p-2.5">
              <label
                htmlFor="chip-settlement"
                className="block text-[11px] font-medium mb-1"
                style={{ color: "var(--text-muted)" }}
              >
                Валюта расчета
              </label>
              <select
                id="chip-settlement"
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
                <option value="any" style={{ color: "#111" }}>
                  Все (USDT/USDC + Монета)
                </option>
                <option value="stablecoin" style={{ color: "#111" }}>
                  Только USDT / USDC
                </option>
                <option value="coin" style={{ color: "#111" }}>
                  Только инверсные (ETH/BTC)
                </option>
              </select>
            </div>
          </div>

          {/* Anti-Trap Guardrail Banner */}
          {optimization.trapAdvisory.triggered ? (
            <aside
              className="rounded-2xl p-4 md:p-5 flex items-start gap-3.5"
              style={{
                background: "var(--signal-warn-soft)",
                border: "1px solid color-mix(in oklch, var(--signal-warn) 48%, transparent)",
              }}
              aria-label="Советник Anti-Trap Guardrail"
            >
              <span
                aria-hidden="true"
                className="text-lg leading-none mt-0.5 shrink-0"
                style={{ color: "var(--signal-warn)" }}
              >
                ▲
              </span>
              <div className="space-y-1 text-sm">
                <strong className="block" style={{ color: "var(--signal-warn)" }}>
                  {optimization.trapAdvisory.headline}
                </strong>
                <p className="m-0" style={{ color: "var(--text-primary)" }}>
                  {optimization.trapAdvisory.explanation}
                </p>
                {optimization.trapAdvisory.expiryComparison ? (
                  <p className="m-0 text-xs md:text-sm" style={{ color: "var(--text-secondary)" }}>
                    {optimization.trapAdvisory.expiryComparison}
                  </p>
                ) : null}
              </div>
            </aside>
          ) : null}

          {/* Top-3 Recommended Deals Grid */}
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
                    {/* Tier header + status badges */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`of-badge ${
                            card.tier === "max_roi"
                              ? "of-badge-profit"
                              : card.tier === "balanced"
                                ? "of-badge-neutral"
                                : "of-badge-neutral"
                          }`}
                        >
                          {card.tier === "max_roi"
                            ? "↗ "
                            : card.tier === "balanced"
                              ? "◆ "
                              : "◎ "}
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

                    {/* Venue & Data provenance */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <strong>{v.contract.venueName}</strong>
                      <span className="of-badge of-badge-profit">Лучшая All-In</span>
                      {v.contract.dataStatus === "live" ? (
                        <span className="of-badge of-badge-profit">● Live</span>
                      ) : (
                        <span className="of-badge of-badge-demo">
                          ⚑ DEMO SNAPSHOT
                        </span>
                      )}
                    </div>

                    {/* Human Title */}
                    <h3 className="text-base md:text-lg font-semibold m-0 leading-snug">
                      <TermTooltip
                        termKey={v.contract.optionType}
                        label={v.contract.optionType === "put" ? "↘ Put" : "↗ Call"}
                      />{" "}
                      <span className="of-num">{formatUsd(v.contract.strike, 0)}</span> · до{" "}
                      {formatDateRu(v.contract.expiryDate)}
                      <span
                        className="block text-xs font-normal mt-0.5"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {v.valuationMode === "bs_early_exit"
                          ? `Досрочная продажа на ${intent.horizonDays}-й день (+${Math.round(v.remainingDaysAfterTarget)} дн. запаса)`
                          : `Удержание до экспирации (${Math.round(v.daysToExpiry)} дн.)`}
                      </span>
                    </h3>

                    {/* 4 Key Large Numbers (Webby 2026 Clarity Pattern) */}
                    <div
                      className="grid grid-cols-2 gap-3 p-3.5 rounded-xl of-num"
                      style={{
                        background: "var(--bg-surface-elevated)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Потрачу всего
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
                          Получу при {formatUsd(intent.targetPrice, 0)}
                        </div>
                        <div className="text-lg font-semibold mt-0.5">
                          {formatUsd(v.settlement.usdNetPayout, 0)}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          после комиссий
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Чистая прибыль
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
                          <TermTooltip termKey="breakeven" label="Безубыток" />
                        </div>
                        <div className="text-lg font-semibold mt-0.5">
                          {formatUsd(v.breakevenUsd, 0)}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Макс. риск = {formatUsd(v.execution.totalSpentUsd, 0)}
                        </div>
                      </div>
                    </div>

                    {/* Inverse coin-ROI callout when applicable */}
                    {v.settlement.coinRoiPct !== null ? (
                      <p
                        className="text-[11px] m-0 p-2.5 rounded-xl"
                        style={{
                          background: "var(--signal-warn-soft)",
                          color: "var(--signal-warn)",
                        }}
                      >
                        ▲ Инверсный ({v.contract.settlementCurrency}): доходность в монете{" "}
                        <strong className="of-num">
                          {formatSignedPct(v.settlement.coinRoiPct, 1)}
                        </strong>
                        , но свободный залог в монете меняется на{" "}
                        <strong className="of-num">
                          {formatSignedPct(v.settlement.collateralUsdChangePct ?? 0, 1)}
                        </strong>{" "}
                        в $.
                      </p>
                    ) : null}

                    {/* Probability & Liquidity Bars */}
                    <div className="space-y-2 text-xs of-num">
                      <div>
                        <div className="flex justify-between mb-1">
                          <span style={{ color: "var(--text-secondary)" }}>
                            <TermTooltip termKey="probability" label="Рыночная вероятность" />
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
                          <span style={{ color: "var(--text-secondary)" }}>
                            Глубина ликвидности
                          </span>
                          <strong>
                            {formatUsdCompact(v.execution.availableDepthUsd)} · проск.{" "}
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
                        <span>Θ {formatUsd(v.greeks.thetaPerDay, 2)}/д</span>
                        <span>Vega {formatUsd(v.greeks.vegaPer1Pct, 2)}</span>
                      </div>
                    ) : null}
                  </div>

                  {/* Card Actions */}
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCompare10Venues(v);
                      }}
                      className="of-btn text-xs px-3"
                    >
                      Сравнить 10 бирж
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDrawerValuation(v);
                      }}
                      className="of-btn of-btn-primary text-xs px-3"
                    >
                      Подготовить сделку
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Interactive Payoff Curve + P&L Heatmap for active card */}
          {activeCard ? (
            <PayoffVisualizer
              valuation={activeCard.valuation}
              intent={intent}
              ivShift={ivShift}
              onIvShiftChange={setIvShift}
              proMode={proMode}
            />
          ) : null}

          {/* Cross-Market Unified Comparison (Options vs Spread vs Prediction Markets) */}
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

        {/* =================================================================
         * ZONE 4: CROSS-MARKET ARBITRAGE & COMBO SCANNER (20 VENUES)
         * =============================================================== */}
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

        {/* =================================================================
         * ZONE 2: TOP-10 VENUES ALL-IN MONITOR + INSTITUTIONAL BENCHMARKS
         * =============================================================== */}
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

        {/* =================================================================
         * ZONE 5: POSITION LIFECYCLE, SURVIVAL OPS & MCP 2026-07-28
         * =============================================================== */}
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

        {/* Telegram Radar (@dronbanbot) & MILP Clever Arbitrage Sync Panel */}
        <TelegramDaemonPanel asset={snapshot.asset} />

        {/* =================================================================
         * ZONE 3: AI AUTO-BUY AGENT SANDBOX (PHASE 2 CONTOUR)
         * =============================================================== */}
        <AgentSandbox
          policy={policy}
          fills={paperFills}
          onPolicyChange={setPolicy}
        />
      </main>

      {/* Clean Minimal Footer (no legacy cases clutter) */}
      <footer
        className="mt-12 py-8"
        style={{ borderTop: "1px solid var(--border-subtle)" }}
      >
        <div
          className="max-w-[1280px] mx-auto px-4 md:px-6 flex flex-wrap items-center justify-between gap-4 text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          <div>
            <strong style={{ color: "var(--text-secondary)" }}>coin.im · OptiFlow</strong> —
            детерминированный агрегатор криптоопционов Топ-10 (Фаза 1: аналитика + Paper Trading
            песочница).
          </div>
          <div className="flex items-center gap-4">
            <span>Данные обновляются серверным агрегатором</span>
            <span>·</span>
            <span>Фаза 1: Paper Trading</span>
          </div>
        </div>
      </footer>

      {/* Slide-Over Trade Ticket Drawer */}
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
