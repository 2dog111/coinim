"use client";

import { useState } from "react";
import type { UnifiedInstrumentComparison } from "@/packages/quant-engine";
import { formatDateRu, formatSignedPct, formatSignedUsd, formatUsd } from "./format";

interface UnifiedComparisonPanelProps {
  comparison: UnifiedInstrumentComparison;
  proMode: boolean;
  onJumpToScanner: () => void;
}

export function UnifiedComparisonPanel({
  comparison,
  proMode,
  onJumpToScanner,
}: UnifiedComparisonPanelProps) {
  const [view, setView] = useState<"overlay" | "table">("overlay");

  const chartW = 760;
  const chartH = 260;
  const padL = 68;
  const padR = 24;
  const padT = 24;
  const padB = 36;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const pts = comparison.multiCurve;
  const minP = pts[0]?.priceUsd ?? comparison.targetPrice * 0.7;
  const maxP = pts[pts.length - 1]?.priceUsd ?? comparison.targetPrice * 1.4;
  const allVals = pts.flatMap((p) => [
    p.pureOptionNetUsd,
    p.verticalSpreadNetUsd,
    p.predictionMarketNetUsd,
  ]);
  const minY = Math.min(...allVals, -comparison.budgetUsd) * 1.12;
  const maxY = Math.max(...allVals, comparison.budgetUsd) * 1.1;

  const xOf = (p: number) => padL + ((p - minP) / Math.max(1e-6, maxP - minP)) * innerW;
  const yOf = (y: number) => padT + ((maxY - y) / Math.max(1e-6, maxY - minY)) * innerH;

  const buildPath = (pick: (pt: (typeof pts)[number]) => number) =>
    pts
      .map((pt, i) => `${i === 0 ? "M" : "L"}${xOf(pt.priceUsd).toFixed(1)},${yOf(pick(pt)).toFixed(1)}`)
      .join(" ");

  const purePath = buildPath((p) => p.pureOptionNetUsd);
  const spreadPath = buildPath((p) => p.verticalSpreadNetUsd);
  const pmPath = buildPath((p) => p.predictionMarketNetUsd);

  const pm = comparison.predictionMarket;
  const lock = comparison.bestLock;

  return (
    <div className="space-y-4">
      {/* Cross-Market Smart Cards inside Zone 1 (PM Card + Golden Combo Card) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {pm ? (
          <article className="of-surface rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="of-badge of-badge-neutral">
                  ◎ Лучшая ставка · Рынок предсказаний
                </span>
                {pm.dataStatus === "live_snapshot" ? (
                  <span className="of-badge of-badge-profit">● Live Snapshot</span>
                ) : (
                  <span className="of-badge of-badge-demo">⚑ DEMO SNAPSHOT</span>
                )}
              </div>

              <h3 className="text-base md:text-lg font-semibold m-0">
                {pm.venueName} · {pm.label}
              </h3>

              <p className="text-xs md:text-sm m-0" style={{ color: "var(--text-secondary)" }}>
                Оценка опционного рынка:{" "}
                <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                  {comparison.fairDigitalProbPct.toFixed(1)}%
                </strong>{" "}
                (закрытие) ·{" "}
                <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                  {comparison.oneTouchProbPct.toFixed(1)}%
                </strong>{" "}
                (касание One-Touch, ×{comparison.oneTouchRatio.toFixed(2)}). Цена толпы:{" "}
                <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                  {(pm.allInCostPerShare * 100).toFixed(1)}¢
                </strong>
                .
              </p>

              <div
                className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl of-num"
                style={{
                  background: "var(--bg-surface-elevated)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Вход (All-In)
                  </div>
                  <div className="text-base font-semibold">
                    {(pm.allInCostPerShare * 100).toFixed(1)}¢
                  </div>
                </div>
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Выплата при цели
                  </div>
                  <div className="text-base font-semibold">
                    {formatUsd(pm.payoutAtTargetUsd, 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    ROI при цели
                  </div>
                  <div
                    className="text-base font-semibold"
                    style={{
                      color:
                        pm.roiAtTargetPct >= 0 ? "var(--signal-profit)" : "var(--signal-loss)",
                    }}
                  >
                    {formatSignedPct(pm.roiAtTargetPct, 0)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Quarter-Kelly
                  </div>
                  <div className="text-base font-semibold">
                    {pm.kelly.quarterKellyPct > 0
                      ? `${pm.kelly.quarterKellyPct.toFixed(1)}%`
                      : "0% (нет +EV)"}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs" style={{ color: "var(--text-muted)" }}>
              <span>При недолете до цели бинарная ставка сгорает в $0</span>
              <button
                type="button"
                onClick={onJumpToScanner}
                className="of-btn text-xs px-3"
              >
                Все 10 рынков →
              </button>
            </div>
          </article>
        ) : null}

        {lock ? (
          <article
            className="of-surface rounded-2xl p-5 flex flex-col justify-between gap-4"
            style={{
              borderColor: "var(--signal-warn)",
              background:
                "color-mix(in oklch, var(--signal-warn) 7%, var(--bg-surface))",
            }}
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="of-badge of-badge-warn">
                  ★ Найдена вилка / Комбо (+EV)
                </span>
                <span className="of-badge of-badge-profit">
                  Совместимость: {lock.compatibility.score}%
                </span>
              </div>

              <h3 className="text-base md:text-lg font-semibold m-0">
                {lock.title}
              </h3>

              <p className="text-xs md:text-sm m-0" style={{ color: "var(--text-secondary)" }}>
                Цена толпы на {lock.pmVenueName}:{" "}
                <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                  {(lock.pmYesPrice * 100).toFixed(1)}¢
                </strong>{" "}
                при оценке опционов{" "}
                <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                  {(lock.fairEuropeanProb * 100).toFixed(1)}%
                </strong>
                . Обе ставки сработают вместе при цене ${lock.lowerStrike}–${lock.upperStrike}.
              </p>

              <div
                className="grid grid-cols-3 gap-2.5 p-3 rounded-xl of-num"
                style={{
                  background: "var(--bg-surface-elevated)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Мин. гарантия
                  </div>
                  <div className="text-base font-semibold" style={{ color: "var(--signal-profit)" }}>
                    ↗ {formatSignedPct(lock.economics.taker.guaranteedMinProfitPct, 1)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Excess APY
                  </div>
                  <div className="text-base font-semibold" style={{ color: "var(--signal-profit)" }}>
                    {formatSignedPct(lock.economics.taker.excessApyPct, 1)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Джекпот середины
                  </div>
                  <div className="text-base font-semibold" style={{ color: "var(--signal-warn)" }}>
                    ↗ {formatSignedPct(lock.economics.taker.goldenMiddleJackpotRoiPct, 0)}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onJumpToScanner}
              className="of-btn of-btn-primary w-full text-xs"
            >
              Открыть в Сканере Вилок и Комбо (20 площадок) ↓
            </button>
          </article>
        ) : null}
      </div>

      {/* Unified 4-Instrument Scenario Comparator (Pure Option vs Vertical Spread vs Prediction Market) */}
      <section className="of-surface rounded-2xl p-5 md:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h3 className="text-base md:text-lg font-semibold m-0">
              Что выгоднее под ваш прогноз: Опцион, Спред или Рынок предсказаний?
            </h3>
            <p className="text-xs md:text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
              <strong style={{ color: "var(--text-primary)" }}>Вердикт:</strong>{" "}
              {comparison.verdictHeadline}. {comparison.verdictExplanation}
            </p>
          </div>

          <div
            className="inline-flex p-1 rounded-xl shrink-0"
            role="tablist"
            style={{
              background: "var(--bg-surface-elevated)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "overlay"}
              onClick={() => setView("overlay")}
              className="of-touch px-3 py-1.5 rounded-lg text-xs font-semibold border-0 cursor-pointer"
              style={{
                background: view === "overlay" ? "var(--accent-primary)" : "transparent",
                color: view === "overlay" ? "var(--accent-primary-ink)" : "var(--text-secondary)",
              }}
            >
              Наложение кривых
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "table"}
              onClick={() => setView("table")}
              className="of-touch px-3 py-1.5 rounded-lg text-xs font-semibold border-0 cursor-pointer"
              style={{
                background: view === "table" ? "var(--accent-primary)" : "transparent",
                color: view === "table" ? "var(--accent-primary-ink)" : "var(--text-secondary)",
              }}
            >
              Таблица сценариев
            </button>
          </div>
        </div>

        {view === "overlay" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 inline-block" style={{ background: "var(--accent-primary)" }} />
                {comparison.pureOption.label} (чистый опцион)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 inline-block" style={{ background: "var(--signal-profit)" }} />
                {comparison.verticalSpread.label} (спред)
              </span>
              {pm ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 inline-block" style={{ background: "var(--signal-warn)" }} />
                  {pm.venueName} YES (ступенька)
                </span>
              ) : null}
              {proMode ? (
                <span className="of-mono ml-auto" style={{ color: "var(--text-muted)" }}>
                  Q(close)={comparison.fairDigitalProbPct.toFixed(1)}% · P(touch)={comparison.oneTouchProbPct.toFixed(1)}% (×{comparison.oneTouchRatio.toFixed(2)})
                </span>
              ) : null}
            </div>

            <div
              className="w-full overflow-hidden rounded-xl"
              style={{
                background: "var(--bg-canvas)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-auto block"
                role="img"
                aria-label="Сравнение кривых выплат опциона, спреда и рынка предсказаний"
              >
                <line
                  x1={padL}
                  x2={chartW - padR}
                  y1={yOf(0)}
                  y2={yOf(0)}
                  stroke="var(--border-strong)"
                  strokeWidth="1.2"
                />
                <text x={padL - 8} y={yOf(0) + 4} textAnchor="end" fill="var(--text-muted)" fontSize="11" className="of-mono">
                  $0
                </text>
                <text x={padL - 8} y={yOf(maxY * 0.85) + 4} textAnchor="end" fill="var(--text-muted)" fontSize="11" className="of-mono">
                  {formatSignedUsd(maxY * 0.85, 0)}
                </text>
                <text x={padL - 8} y={yOf(-comparison.budgetUsd) + 4} textAnchor="end" fill="var(--text-muted)" fontSize="11" className="of-mono">
                  {formatSignedUsd(-comparison.budgetUsd, 0)}
                </text>

                {/* Target Price Vertical */}
                <line
                  x1={xOf(comparison.targetPrice)}
                  x2={xOf(comparison.targetPrice)}
                  y1={padT}
                  y2={chartH - padB}
                  stroke="var(--border-strong)"
                  strokeDasharray="4 4"
                />
                <text
                  x={xOf(comparison.targetPrice)}
                  y={chartH - 12}
                  textAnchor="middle"
                  fill="var(--text-primary)"
                  fontSize="11"
                  fontWeight="600"
                  className="of-mono"
                >
                  Цель {formatUsd(comparison.targetPrice, 0)}
                </text>

                {/* Curves */}
                <path d={purePath} fill="none" stroke="var(--accent-primary)" strokeWidth="2.5" />
                <path d={spreadPath} fill="none" stroke="var(--signal-profit)" strokeWidth="2.5" strokeDasharray="6 3" />
                {pm ? (
                  <path d={pmPath} fill="none" stroke="var(--signal-warn)" strokeWidth="2.4" />
                ) : null}

                <text x={padL} y={chartH - 12} textAnchor="start" fill="var(--text-muted)" fontSize="11" className="of-mono">
                  {formatUsd(minP, 0)}
                </text>
                <text x={chartW - padR} y={chartH - 12} textAnchor="end" fill="var(--text-muted)" fontSize="11" className="of-mono">
                  {formatUsd(maxP, 0)}
                </text>
              </svg>
            </div>
          </div>
        ) : (
          <div className="of-scroll-strip rounded-xl" style={{ border: "1px solid var(--border-subtle)" }}>
            <table className="w-full border-collapse text-xs md:text-sm of-num">
              <thead>
                <tr
                  style={{
                    background: "var(--bg-surface-elevated)",
                    borderBottom: "1px solid var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <th className="text-left p-3 font-semibold">
                    Сценарий ({formatDateRu(comparison.expiryDate)})
                  </th>
                  <th className="text-right p-3 font-semibold">Цена {comparison.asset}</th>
                  <th className="text-right p-3 font-semibold">{comparison.pureOption.label}</th>
                  <th className="text-right p-3 font-semibold">{comparison.verticalSpread.label}</th>
                  <th className="text-right p-3 font-semibold">
                    {pm ? pm.venueName : "Рынок предсказаний"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {comparison.scenarios.map((row) => (
                  <tr
                    key={row.label}
                    style={{ borderBottom: "1px solid var(--border-subtle)" }}
                  >
                    <td className="p-3 font-medium">{row.label}</td>
                    <td className="p-3 text-right font-semibold">{formatUsd(row.priceUsd, 0)}</td>
                    <td className="p-3 text-right">{formatUsd(row.pureOptionPayoutUsd, 0)}</td>
                    <td className="p-3 text-right">{formatUsd(row.verticalSpreadPayoutUsd, 0)}</td>
                    <td className="p-3 text-right font-semibold">
                      {formatUsd(row.predictionMarketPayoutUsd, 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
