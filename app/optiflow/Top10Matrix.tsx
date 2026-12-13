"use client";

import { useMemo, useState } from "react";
import {
  evaluateContractForIntent,
  type ContractValuation,
  type ForecastIntent,
  type NormalizedOptionContract,
  type OptionType,
  type SupportedAsset,
} from "@/packages/quant-engine";
import type { AggregatedMarketSnapshot } from "@/lib/venues/aggregator";
import { TOP_10_VENUES } from "@/lib/venues/registry";
import {
  formatShortDateRu,
  formatSignedPct,
  formatUsd,
  formatUsdCompact,
} from "./format";
import { TermTooltip } from "./TermTooltip";

const MONITOR_ASSETS: SupportedAsset[] = ["ETH", "BTC", "SOL", "XRP", "HYPE"];

interface Top10MatrixProps {
  snapshot: AggregatedMarketSnapshot;
  intent: ForecastIntent;
  selectedAsset: SupportedAsset;
  selectedOptionType: OptionType;
  selectedExpiry: string;
  selectedStrike: number;
  budgetUsd: number;
  proMode: boolean;
  loadingMarket: boolean;
  onAssetChange: (asset: SupportedAsset) => void;
  onOptionTypeChange: (opt: OptionType) => void;
  onExpiryChange: (expiry: string) => void;
  onStrikeChange: (strike: number) => void;
  onBudgetChange: (budget: number) => void;
  onPrepareTrade: (valuation: ContractValuation) => void;
}

export function Top10Matrix({
  snapshot,
  intent,
  selectedAsset,
  selectedOptionType,
  selectedExpiry,
  selectedStrike,
  budgetUsd,
  proMode,
  loadingMarket,
  onAssetChange,
  onOptionTypeChange,
  onExpiryChange,
  onStrikeChange,
  onBudgetChange,
  onPrepareTrade,
}: Top10MatrixProps) {
  const [expandedVenueId, setExpandedVenueId] = useState<string | null>(null);

  // Available expiries for current asset + optionType (Google Flights expiry strip)
  const expirySummaries = useMemo(() => {
    const byDate = new Map<
      string,
      { expiryDate: string; minAsk: number; liveCount: number; venueCount: number }
    >();
    for (const c of snapshot.contracts) {
      if (c.optionType !== selectedOptionType || !c.bestAskUsd) continue;
      const cur = byDate.get(c.expiryDate) ?? {
        expiryDate: c.expiryDate,
        minAsk: c.bestAskUsd,
        liveCount: 0,
        venueCount: 0,
      };
      cur.minAsk = Math.min(cur.minAsk, c.bestAskUsd);
      cur.venueCount += 1;
      if (c.dataStatus === "live") cur.liveCount += 1;
      byDate.set(c.expiryDate, cur);
    }
    const sortedAll = [...byDate.values()].sort((a, b) =>
      a.expiryDate.localeCompare(b.expiryDate),
    );
    // Keep meaningful corridor expiries (skip cluster of 1-3d dailies if longer expiries exist)
    const nonDaily = sortedAll.filter((e) => {
      const days =
        (Date.parse(`${e.expiryDate}T08:00:00Z`) - snapshot.updatedAtMs) / 86_400_000;
      return days >= 6 || e.expiryDate === selectedExpiry;
    });
    const baseList = nonDaily.length >= 4 ? nonDaily : sortedAll;
    const picked = baseList.slice(0, 8);
    if (selectedExpiry && !picked.some((e) => e.expiryDate === selectedExpiry)) {
      const sel = sortedAll.find((e) => e.expiryDate === selectedExpiry);
      if (sel) {
        picked.splice(Math.min(picked.length, 4), 0, sel);
      }
    }
    return picked.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  }, [snapshot.contracts, snapshot.updatedAtMs, selectedOptionType, selectedExpiry]);

  // Available strikes for selected expiry
  const availableStrikes = useMemo(() => {
    const strikes = new Set<number>();
    for (const c of snapshot.contracts) {
      if (c.optionType === selectedOptionType && c.expiryDate === selectedExpiry) {
        strikes.add(c.strike);
      }
    }
    return [...strikes].sort((a, b) => a - b);
  }, [snapshot.contracts, selectedOptionType, selectedExpiry]);

  // Build Top-10 comparison rows: match exact (or nearest) strike & expiry per venue
  const rows = useMemo(() => {
    const evalIntent: ForecastIntent = {
      ...intent,
      asset: selectedAsset,
      budgetUsd,
    };

    const result: Array<{
      venueMeta: (typeof TOP_10_VENUES)[number];
      health: AggregatedMarketSnapshot["venues"][number] | undefined;
      valuation: ContractValuation | null;
      matchedExact: boolean;
    }> = [];

    for (const venueMeta of TOP_10_VENUES) {
      const health = snapshot.venues.find((v) => v.venueId === venueMeta.id);
      const venueContracts = snapshot.contracts.filter(
        (c) => c.venueId === venueMeta.id && c.optionType === selectedOptionType,
      );

      let chosen: NormalizedOptionContract | null = null;
      let matchedExact = false;

      if (venueContracts.length > 0) {
        const exact = venueContracts.find(
          (c) => c.expiryDate === selectedExpiry && c.strike === selectedStrike,
        );
        if (exact) {
          chosen = exact;
          matchedExact = true;
        } else {
          // Pick closest expiry + closest strike so user sees closest comparable instrument
          const targetExpTs =
            Date.parse(`${selectedExpiry}T08:00:00Z`) || snapshot.updatedAtMs;
          chosen = [...venueContracts].sort((a, b) => {
            const expDiff =
              Math.abs(a.expiryTimestampMs - targetExpTs) -
              Math.abs(b.expiryTimestampMs - targetExpTs);
            if (Math.abs(expDiff) > 5 * 86_400_000) return expDiff;
            return Math.abs(a.strike - selectedStrike) - Math.abs(b.strike - selectedStrike);
          })[0];
        }
      }

      const valuation = chosen ? evaluateContractForIntent(chosen, evalIntent) : null;
      result.push({ venueMeta, health, valuation, matchedExact });
    }

    // Sort exact-strike CLOB matches first, then nearest-listing CLOB, then RFQ, then offline
    return result.sort((a, b) => {
      const tierOf = (row: (typeof result)[number]) => {
        if (!row.valuation) return 4;
        if (row.valuation.contract.executionMode === "rfq") return 3;
        return row.matchedExact ? 1 : 2;
      };
      const tDiff = tierOf(a) - tierOf(b);
      if (tDiff !== 0) return tDiff;
      if (!a.valuation || !b.valuation) return a.venueMeta.rank - b.venueMeta.rank;
      return (
        a.valuation.execution.allInPricePerContractUsd -
        b.valuation.execution.allInPricePerContractUsd
      );
    });
  }, [snapshot, intent, selectedAsset, selectedOptionType, selectedExpiry, selectedStrike, budgetUsd]);

  const clobPrices = rows
    .filter(
      (r) => r.matchedExact && r.valuation && r.valuation.contract.executionMode === "clob",
    )
    .map((r) => r.valuation!.execution.allInPricePerContractUsd);
  const marketAvgAllIn =
    clobPrices.length > 0
      ? clobPrices.reduce((acc, p) => acc + p, 0) / clobPrices.length
      : 0;

  return (
    <section id="venues" className="scroll-mt-24 space-y-5" aria-labelledby="zone2-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider m-0" style={{ color: "var(--accent-primary)" }}>
            Зона 2 · Монитор ликвидности декабря 2026
          </p>
          <h2 id="zone2-heading" className="text-2xl md:text-3xl font-semibold m-0 mt-1">
            Топ-10 площадок: где купить выгодно прямо сейчас
          </h2>
          <p className="text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
            Ранжирование строго по фактической цене{" "}
            <TermTooltip termKey="allIn" label="All-In под ваш бюджет" /> (прогон L2-стакана VWAP +{" "}
            <TermTooltip termKey="feeCap" label="комиссия с кэпом" />
            ), а не по голой первой строке стакана.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="of-badge of-badge-profit">● Live: {snapshot.liveVenueCount}</span>
          {snapshot.demoVenueCount > 0 ? (
            <span className="of-badge of-badge-demo">
              ⚑ Demo/RFQ: {snapshot.demoVenueCount}
            </span>
          ) : null}
          {snapshot.offlineVenueCount > 0 ? (
            <span className="of-badge of-badge-neutral">
              ⊘ Offline: {snapshot.offlineVenueCount}
            </span>
          ) : null}
        </div>
      </div>

      {/* Google Flights-style Filter Bar (SOLID surface) */}
      <div className="of-surface rounded-2xl p-4 md:p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          {/* Asset selector */}
          <div className="md:col-span-4">
            <span className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-muted)" }}>
              Монета · спот{" "}
              <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                {formatUsd(snapshot.spotUsd, snapshot.spotUsd < 10 ? 3 : 0)}
              </strong>{" "}
              ({snapshot.spotSource})
            </span>
            <div className="flex flex-wrap gap-1.5">
              {MONITOR_ASSETS.map((asset) => {
                const active = asset === selectedAsset;
                return (
                  <button
                    key={asset}
                    type="button"
                    onClick={() => onAssetChange(asset)}
                    disabled={loadingMarket}
                    className="of-touch px-3 rounded-xl text-sm font-semibold cursor-pointer transition-colors"
                    style={{
                      background: active ? "var(--accent-primary)" : "var(--bg-surface-elevated)",
                      color: active ? "var(--accent-primary-ink)" : "var(--text-primary)",
                      border: `1px solid ${active ? "transparent" : "var(--border-subtle)"}`,
                    }}
                  >
                    {asset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Put / Call toggle */}
          <div className="md:col-span-3">
            <span className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-muted)" }}>
              Тип опциона
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onOptionTypeChange("put")}
                className="of-touch px-3 rounded-xl text-sm font-semibold cursor-pointer"
                style={{
                  background:
                    selectedOptionType === "put"
                      ? "var(--signal-loss-soft)"
                      : "var(--bg-surface-elevated)",
                  color:
                    selectedOptionType === "put"
                      ? "var(--signal-loss)"
                      : "var(--text-secondary)",
                  border: `1px solid ${
                    selectedOptionType === "put" ? "var(--signal-loss)" : "var(--border-subtle)"
                  }`,
                }}
              >
                ↘ Put (падение)
              </button>
              <button
                type="button"
                onClick={() => onOptionTypeChange("call")}
                className="of-touch px-3 rounded-xl text-sm font-semibold cursor-pointer"
                style={{
                  background:
                    selectedOptionType === "call"
                      ? "var(--signal-profit-soft)"
                      : "var(--bg-surface-elevated)",
                  color:
                    selectedOptionType === "call"
                      ? "var(--signal-profit)"
                      : "var(--text-secondary)",
                  border: `1px solid ${
                    selectedOptionType === "call"
                      ? "var(--signal-profit)"
                      : "var(--border-subtle)"
                  }`,
                }}
              >
                ↗ Call (рост)
              </button>
            </div>
          </div>

          {/* Strike selector */}
          <div className="md:col-span-2">
            <label
              htmlFor="of-strike-select"
              className="block text-xs font-medium mb-1.5"
              style={{ color: "var(--text-muted)" }}
            >
              Страйк (USD)
            </label>
            <select
              id="of-strike-select"
              value={selectedStrike}
              onChange={(e) => onStrikeChange(Number(e.target.value))}
              className="of-num of-touch w-full px-3 rounded-xl text-sm font-semibold"
              style={{
                background: "var(--bg-surface-elevated)",
                color: "var(--text-primary)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {availableStrikes.map((k) => (
                <option key={k} value={k}>
                  {formatUsd(k, k < 10 ? 2 : 0)}
                </option>
              ))}
            </select>
          </div>

          {/* Dynamic Budget Input (recalculates L2 VWAP slippage) */}
          <div className="md:col-span-3">
            <label
              htmlFor="of-budget-input"
              className="block text-xs font-medium mb-1.5"
              style={{ color: "var(--text-muted)" }}
            >
              Сумма покупки ($) · пересчет L2 VWAP
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="of-budget-input"
                type="number"
                min={25}
                max={250000}
                step={50}
                value={budgetUsd}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val > 0) onBudgetChange(val);
                }}
                className="of-num of-touch w-full px-3 rounded-xl text-sm font-semibold"
                style={{
                  background: "var(--bg-surface-elevated)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border-subtle)",
                }}
              />
              {[500, 2500].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onBudgetChange(preset)}
                  className="of-num of-touch px-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{
                    background:
                      budgetUsd === preset ? "var(--accent-soft)" : "var(--bg-surface-elevated)",
                    color:
                      budgetUsd === preset ? "var(--accent-primary)" : "var(--text-secondary)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  ${preset}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Google Flights Expiry Corridor Strip */}
        <div>
          <span className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-muted)" }}>
            <TermTooltip termKey="expiry" label="Лента дат экспирации" /> (коридор с индикатором ликвидности)
          </span>
          <div className="of-scroll-strip flex gap-2 pb-1">
            {expirySummaries.map((exp) => {
              const active = exp.expiryDate === selectedExpiry;
              const days = Math.max(
                1,
                Math.round(
                  (Date.parse(`${exp.expiryDate}T08:00:00Z`) - snapshot.updatedAtMs) / 86_400_000,
                ),
              );
              return (
                <button
                  key={exp.expiryDate}
                  type="button"
                  onClick={() => onExpiryChange(exp.expiryDate)}
                  className="of-touch shrink-0 px-3.5 py-2 rounded-xl text-left cursor-pointer transition-colors"
                  style={{
                    background: active ? "var(--accent-soft)" : "var(--bg-surface-elevated)",
                    border: `1px solid ${active ? "var(--accent-primary)" : "var(--border-subtle)"}`,
                    color: "var(--text-primary)",
                  }}
                >
                  <div className="text-xs font-semibold whitespace-nowrap">
                    {formatShortDateRu(exp.expiryDate)}{" "}
                    <span className="of-num" style={{ color: "var(--text-muted)" }}>
                      ({days}д)
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5 text-[11px] of-num">
                    <span style={{ color: "var(--text-secondary)" }}>
                      от {formatUsd(exp.minAsk, 1)}
                    </span>
                    <span
                      style={{
                        color: exp.liveCount > 0 ? "var(--signal-profit)" : "var(--signal-demo)",
                      }}
                    >
                      {exp.liveCount > 0 ? "● Live" : "⚑ Demo"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Desktop Table (>= 768px) — STRICTLY SOLID SURFACE, zero Liquid Glass */}
      <div className="hidden md:block of-surface rounded-2xl overflow-hidden">
        <div className="of-scroll-strip">
          <table className={`w-full border-collapse ${proMode ? "text-xs" : "text-sm"}`}>
            <thead>
              <tr
                style={{
                  background: "var(--bg-surface-elevated)",
                  borderBottom: "1px solid var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <th className={`text-left font-semibold ${proMode ? "px-2.5 py-3" : "p-3.5"}`}>Площадка</th>
                <th className={`text-left font-semibold ${proMode ? "px-2 py-3" : "p-3.5"}`}>Расчет</th>
                <th className={`text-right font-semibold ${proMode ? "px-2 py-3" : "p-3.5"}`}>All-In / 1</th>
                <th className={`text-right font-semibold ${proMode ? "px-2 py-3" : "p-3.5"}`}>Комиссия</th>
                <th className={`text-right font-semibold ${proMode ? "px-2 py-3" : "p-3.5"}`}>Проск.</th>
                <th className={`text-right font-semibold ${proMode ? "px-2 py-3" : "p-3.5"}`}>Глубина</th>
                {proMode ? (
                  <>
                    <th className="text-right px-2 py-3 font-semibold">Bid / Ask</th>
                    <th className="text-right px-2 py-3 font-semibold">Spread / IV</th>
                    <th className="text-right px-2 py-3 font-semibold">Δ / Θ</th>
                    <th className="text-right px-2 py-3 font-semibold">OI</th>
                  </>
                ) : null}
                <th className={`text-right font-semibold ${proMode ? "px-2.5 py-3" : "p-3.5"}`}>Действие</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ venueMeta, health, valuation, matchedExact }, idx) => {
                const isBestClob =
                  idx === 0 &&
                  matchedExact &&
                  valuation &&
                  valuation.contract.executionMode === "clob";
                const savingsPct =
                  valuation &&
                  matchedExact &&
                  marketAvgAllIn > 0 &&
                  valuation.contract.executionMode === "clob"
                    ? ((marketAvgAllIn - valuation.execution.allInPricePerContractUsd) /
                        marketAvgAllIn) *
                      100
                    : 0;
                const isExpanded = expandedVenueId === venueMeta.id;
                const cellPad = proMode ? "px-2 py-3" : "p-3.5";

                return (
                  <tr
                    key={venueMeta.id}
                    style={{
                      borderBottom: "1px solid var(--border-subtle)",
                      background: isBestClob
                        ? "color-mix(in oklch, var(--signal-profit) 6%, var(--bg-surface))"
                        : "var(--bg-surface)",
                    }}
                  >
                    <td className={`${cellPad} align-top`}>
                      <div className="flex items-center gap-2 flex-wrap">
                        <strong className={proMode ? "text-xs" : "text-[15px]"}>{venueMeta.name}</strong>
                        <span className="of-badge of-badge-neutral">{venueMeta.type}</span>
                        {isBestClob ? (
                          <span className="of-badge of-badge-profit">↗ Лучшая All-In</span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                        {valuation?.contract.dataStatus === "live" ? (
                          <span className="of-badge of-badge-profit">
                            ● Live {health?.latencyMs ? `· ${health.latencyMs}ms` : ""}
                          </span>
                        ) : valuation?.contract.dataStatus === "rfq_only" ? (
                          <>
                            <span className="of-badge of-badge-warn">◇ RFQ (по запросу)</span>
                            <span className="of-badge of-badge-neutral">
                              Маржинальный (без предоплаты)
                            </span>
                          </>
                        ) : valuation?.contract.dataStatus === "demo_snapshot" ? (
                          <span className="of-badge of-badge-demo">
                            ⚑ DEMO SNAPSHOT — не реальный стакан
                          </span>
                        ) : (
                          <span className="of-badge of-badge-neutral">
                            ⊘ Offline / Geo-restricted
                          </span>
                        )}
                        {valuation?.execution.lowLiquidity ? (
                          <span className="of-badge of-badge-warn">▲ Низкая ликвидность</span>
                        ) : null}
                      </div>
                      {valuation && !matchedExact ? (
                        <div className="text-[11px] mt-1" style={{ color: "var(--text-muted)" }}>
                          Ближайший листинг: {valuation.contract.symbol}
                        </div>
                      ) : null}
                    </td>

                    <td className={`${cellPad} align-top`}>
                      {valuation ? (
                        <div>
                          <span
                            className={`of-badge ${
                              valuation.contract.settlementType === "inverse"
                                ? "of-badge-warn"
                                : "of-badge-neutral"
                            }`}
                          >
                            {valuation.contract.settlementCurrency} ·{" "}
                            {valuation.contract.settlementType === "inverse"
                              ? "Инверсный"
                              : "Линейный"}
                          </span>
                          {valuation.contract.settlementType === "inverse" ? (
                            <div
                              className="text-[11px] mt-1 max-w-[160px]"
                              style={{ color: "var(--text-muted)" }}
                            >
                              Нормализовано в USD; залог в монете
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>—</span>
                      )}
                    </td>

                    <td className={`${cellPad} text-right align-top of-num`}>
                      {valuation ? (
                        <div>
                          <div className={`${proMode ? "text-sm" : "text-[15px]"} font-semibold of-tick-fade`}>
                            {formatUsd(valuation.execution.allInPricePerContractUsd, 2)}
                          </div>
                          {valuation.contract.executionMode === "clob" && Math.abs(savingsPct) >= 0.2 ? (
                            <div
                              className="text-[11px] mt-0.5 whitespace-nowrap"
                              style={{
                                color:
                                  savingsPct > 0 ? "var(--signal-profit)" : "var(--text-muted)",
                              }}
                            >
                              {savingsPct > 0
                                ? `↗ −${savingsPct.toFixed(1)}%`
                                : `+${Math.abs(savingsPct).toFixed(1)}%`}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>—</span>
                      )}
                    </td>

                    <td className={`${cellPad} text-right align-top of-num whitespace-nowrap`}>
                      {valuation ? (
                        <div>
                          <div className="font-medium">
                            {formatUsd(valuation.execution.totalFeeUsd, 2)}
                          </div>
                          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                            cap {(venueMeta.feeSchedule.feeCapPct * 100).toFixed(1)}%
                            {valuation.execution.feeBreakdown.capTriggered ? " ✓" : ""}
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>—</span>
                      )}
                    </td>

                    <td className={`${cellPad} text-right align-top of-num whitespace-nowrap`}>
                      {valuation && valuation.contract.executionMode === "clob" ? (
                        <span
                          style={{
                            color:
                              valuation.execution.slippagePct > 2
                                ? "var(--signal-warn)"
                                : "var(--text-primary)",
                          }}
                        >
                          {valuation.execution.slippagePct.toFixed(2)}%
                        </span>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>RFQ</span>
                      )}
                    </td>

                    <td className={`${cellPad} text-right align-top of-num whitespace-nowrap`}>
                      {valuation ? (
                        <div>
                          <div>{formatUsdCompact(valuation.execution.availableDepthUsd)}</div>
                          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                            {valuation.execution.filledContracts.toFixed(2)} {selectedAsset}
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: "var(--text-muted)" }}>—</span>
                      )}
                    </td>

                    {proMode ? (
                      <>
                        <td className="px-2 py-3 text-right align-top of-mono text-[11px] whitespace-nowrap">
                          {valuation ? (
                            <div>
                              <div>
                                {valuation.execution.bestBidUsd
                                  ? formatUsd(valuation.execution.bestBidUsd, 1)
                                  : "—"}{" "}
                                / {formatUsd(valuation.execution.bestAskUsd, 1)}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedVenueId(isExpanded ? null : venueMeta.id)
                                }
                                className="mt-1 text-[11px] bg-transparent border-0 p-0 cursor-pointer underline"
                                style={{ color: "var(--accent-primary)" }}
                              >
                                {isExpanded ? "Скрыть L2" : `L2 (${valuation.contract.asks.length})`}
                              </button>
                              {isExpanded ? (
                                <div
                                  className="mt-2 p-2 rounded-lg text-left"
                                  style={{
                                    background: "var(--bg-surface-elevated)",
                                    border: "1px solid var(--border-subtle)",
                                  }}
                                >
                                  {valuation.contract.asks.slice(0, 4).map((lvl, i) => (
                                    <div key={i} className="flex justify-between gap-2 text-[11px]">
                                      <span style={{ color: "var(--signal-loss)" }}>
                                        {formatUsd(lvl.priceUsd, 2)}
                                      </span>
                                      <span>{lvl.sizeContracts.toFixed(2)}</span>
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-2 py-3 text-right align-top of-mono text-[11px] whitespace-nowrap">
                          {valuation ? (
                            <div>
                              <div>
                                {valuation.execution.spreadPct !== null
                                  ? `${valuation.execution.spreadPct.toFixed(1)}%`
                                  : "—"}
                              </div>
                              <div style={{ color: "var(--text-muted)" }}>
                                IV{" "}
                                {valuation.contract.markIv
                                  ? `${(valuation.contract.markIv * 100).toFixed(0)}%`
                                  : "—"}
                              </div>
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-2 py-3 text-right align-top of-mono text-[11px] whitespace-nowrap">
                          {valuation ? (
                            <div>
                              <div>Δ {valuation.greeks.delta.toFixed(2)}</div>
                              <div style={{ color: "var(--text-muted)" }}>
                                Θ {formatUsd(valuation.greeks.thetaPerDay, 2)}
                              </div>
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-2 py-3 text-right align-top of-mono text-[11px] whitespace-nowrap">
                          {valuation?.contract.openInterestUsd
                            ? formatUsdCompact(valuation.contract.openInterestUsd)
                            : "—"}
                        </td>
                      </>
                    ) : null}

                    <td className={`${cellPad} text-right align-top`}>
                      {valuation ? (
                        <button
                          type="button"
                          onClick={() => onPrepareTrade(valuation)}
                          className={`of-btn text-xs ${proMode ? "px-2.5" : ""} ${isBestClob ? "of-btn-primary" : ""}`}
                        >
                          {valuation.contract.executionMode === "rfq"
                            ? "RFQ"
                            : proMode
                              ? "Ордер"
                              : "Подготовить ордер"}
                        </button>
                      ) : (
                        <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {health?.errorReason ?? "Недоступно"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards (< 768px) — zero horizontal scroll */}
      <div className="md:hidden space-y-3">
        {rows.map(({ venueMeta, health, valuation }, idx) => {
          const isBestClob = idx === 0 && valuation && valuation.contract.executionMode === "clob";
          return (
            <article
              key={venueMeta.id}
              className="of-surface rounded-2xl p-4 space-y-3"
              style={{
                borderColor: isBestClob ? "var(--signal-profit)" : "var(--border-subtle)",
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <strong className="text-base">{venueMeta.name}</strong>
                    <span className="of-badge of-badge-neutral">{venueMeta.type}</span>
                    {isBestClob ? (
                      <span className="of-badge of-badge-profit">↗ Лучшая All-In</span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {valuation?.contract.dataStatus === "live" ? (
                      <span className="of-badge of-badge-profit">● Live</span>
                    ) : valuation?.contract.dataStatus === "rfq_only" ? (
                      <span className="of-badge of-badge-warn">◇ RFQ · Маржинальный</span>
                    ) : valuation?.contract.dataStatus === "demo_snapshot" ? (
                      <span className="of-badge of-badge-demo whitespace-normal text-left">
                        ⚑ DEMO SNAPSHOT — не реальный стакан
                      </span>
                    ) : (
                      <span className="of-badge of-badge-neutral">⊘ Offline</span>
                    )}
                    {valuation ? (
                      <span
                        className={`of-badge ${
                          valuation.contract.settlementType === "inverse"
                            ? "of-badge-warn"
                            : "of-badge-neutral"
                        }`}
                      >
                        {valuation.contract.settlementCurrency} ·{" "}
                        {valuation.contract.settlementType === "inverse"
                          ? "Инверсный"
                          : "Линейный"}
                      </span>
                    ) : null}
                  </div>
                </div>
                {valuation ? (
                  <div className="text-right of-num shrink-0">
                    <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                      All-In / 1
                    </div>
                    <div className="text-lg font-semibold">
                      {formatUsd(valuation.execution.allInPricePerContractUsd, 2)}
                    </div>
                  </div>
                ) : null}
              </div>

              {valuation ? (
                <>
                  <div className="grid grid-cols-3 gap-2 text-xs of-num pt-2" style={{ borderTop: "1px solid var(--border-subtle)" }}>
                    <div>
                      <div style={{ color: "var(--text-muted)" }}>Комиссия</div>
                      <div className="font-semibold">
                        {formatUsd(valuation.execution.totalFeeUsd, 2)}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: "var(--text-muted)" }}>Проскальз.</div>
                      <div className="font-semibold">
                        {valuation.contract.executionMode === "rfq"
                          ? "RFQ"
                          : `${valuation.execution.slippagePct.toFixed(2)}%`}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: "var(--text-muted)" }}>В стакане</div>
                      <div className="font-semibold">
                        {formatUsdCompact(valuation.execution.availableDepthUsd)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPrepareTrade(valuation)}
                    className={`of-btn w-full ${isBestClob ? "of-btn-primary" : ""}`}
                  >
                    Подготовить ордер ({valuation.execution.filledContracts.toFixed(2)}{" "}
                    {selectedAsset})
                  </button>
                </>
              ) : (
                <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
                  {health?.errorReason ?? "Площадка недоступна"}
                </p>
              )}
            </article>
          );
        })}
      </div>

      {/* Institutional Read-Only Benchmarks Strip */}
      <div className="of-surface rounded-2xl p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm md:text-base font-semibold m-0">
              Рыночный ориентир (Институциональные бенчмарки · Read-Only)
            </h3>
            <p className="text-xs m-0 mt-0.5" style={{ color: "var(--text-muted)" }}>
              Справочный слой открытого интереса и перекоса (Put-Call Skew) на регулируемых рынках США. Без кнопки прямой крипто-покупки.
            </p>
          </div>
          <span className="of-badge of-badge-neutral">Только справка</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {snapshot.benchmarks.map((b) => (
            <div
              key={b.id}
              className="rounded-xl p-3.5 flex flex-col justify-between gap-2"
              style={{
                background: "var(--bg-surface-elevated)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <strong className="text-sm">{b.name}</strong>
                  <div className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                    {b.regulator} · {b.hoursNote}
                  </div>
                </div>
                <span className="of-badge of-badge-neutral text-[11px]">{b.updatedAt}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs of-num pt-2" style={{ borderTop: "1px solid var(--border-subtle)" }}>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>BTC OI</div>
                  <div className="font-semibold text-sm">${b.btcOiUsdBillions.toFixed(1)}B</div>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Put / Call</div>
                  <div className="font-semibold text-sm">{b.putCallRatio.toFixed(2)}</div>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>25Δ Skew</div>
                  <div className="font-semibold text-sm">{formatSignedPct(b.skew25dPct, 1)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
