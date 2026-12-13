"use client";

import { useMemo, useState } from "react";
import {
  buildPayoffCurve,
  buildPayoffMatrix,
  type ContractValuation,
  type ForecastIntent,
} from "@/packages/quant-engine";
import {
  formatDateRu,
  formatSignedPct,
  formatSignedUsd,
  formatUsd,
} from "./format";
import { TermTooltip } from "./TermTooltip";

interface PayoffVisualizerProps {
  valuation: ContractValuation;
  intent: ForecastIntent;
  ivShift: number;
  onIvShiftChange: (next: number) => void;
  proMode: boolean;
}

export function PayoffVisualizer({
  valuation,
  intent,
  ivShift,
  onIvShiftChange,
  proMode,
}: PayoffVisualizerProps) {
  const [tab, setTab] = useState<"curve" | "matrix">("curve");
  const totalDays = Math.max(1, Math.round(valuation.daysToExpiry));
  const defaultDay = Math.min(totalDays, Math.max(0, Math.round(intent.horizonDays)));
  const [dayOffset, setDayOffset] = useState<number>(defaultDay);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const clampedDay = Math.min(totalDays, Math.max(0, dayOffset));

  const baseNowMs = valuation.contract.updatedAtMs;
  const curve = useMemo(
    () => buildPayoffCurve(valuation, intent, clampedDay, { ivShift, nowMs: baseNowMs }),
    [valuation, intent, clampedDay, ivShift, baseNowMs],
  );

  const matrix = useMemo(
    () => buildPayoffMatrix(valuation, intent, { ivShift, nowMs: baseNowMs }),
    [valuation, intent, ivShift, baseNowMs],
  );

  const chartW = 760;
  const chartH = 290;
  const padL = 68;
  const padR = 24;
  const padT = 24;
  const padB = 38;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const minPrice = curve[0]?.priceUsd ?? intent.targetPrice * 0.7;
  const maxPrice = curve[curve.length - 1]?.priceUsd ?? intent.currentSpot * 1.4;
  const rawMinPnl = Math.min(...curve.map((p) => p.netProfitUsd), -valuation.execution.totalSpentUsd);
  const rawMaxPnl = Math.max(...curve.map((p) => p.netProfitUsd), valuation.execution.totalSpentUsd);
  const minPnl = rawMinPnl * 1.15;
  const maxPnl = Math.max(rawMaxPnl * 1.12, 100);

  const xOf = (price: number) =>
    padL + ((price - minPrice) / Math.max(1e-6, maxPrice - minPrice)) * innerW;
  const yOf = (pnl: number) =>
    padT + ((maxPnl - pnl) / Math.max(1e-6, maxPnl - minPnl)) * innerH;

  const zeroY = yOf(0);
  const linePath = curve
    .map((pt, i) => `${i === 0 ? "M" : "L"}${xOf(pt.priceUsd).toFixed(1)},${yOf(pt.netProfitUsd).toFixed(1)}`)
    .join(" ");

  // Shaded positive area above zero line
  const positiveAreaPath = useMemo(() => {
    if (curve.length < 2) return "";
    const parts = curve.map(
      (pt, i) =>
        `${i === 0 ? "M" : "L"}${xOf(pt.priceUsd).toFixed(1)},${Math.min(zeroY, yOf(pt.netProfitUsd)).toFixed(1)}`,
    );
    const lastX = xOf(curve[curve.length - 1].priceUsd).toFixed(1);
    const firstX = xOf(curve[0].priceUsd).toFixed(1);
    return `${parts.join(" ")} L${lastX},${zeroY.toFixed(1)} L${firstX},${zeroY.toFixed(1)} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curve, minPnl, maxPnl, minPrice, maxPrice]);

  // Target point index
  const targetPointIdx = useMemo(() => {
    let bestIdx = 0;
    let bestDist = Infinity;
    curve.forEach((pt, idx) => {
      const d = Math.abs(pt.priceUsd - intent.targetPrice);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }, [curve, intent.targetPrice]);

  const activePoint = curve[hoverIdx ?? targetPointIdx] ?? curve[0];
  const activeDateIso = useMemo(
    () => new Date(baseNowMs + clampedDay * 86_400_000).toISOString().slice(0, 10),
    [baseNowMs, clampedDay],
  );

  const handleSvgPointer = (clientX: number, rect: DOMRect) => {
    const relX = ((clientX - rect.left) / rect.width) * chartW;
    const ratio = Math.min(1, Math.max(0, (relX - padL) / innerW));
    const targetP = minPrice + ratio * (maxPrice - minPrice);
    let nearest = 0;
    let bestDist = Infinity;
    curve.forEach((pt, idx) => {
      const dist = Math.abs(pt.priceUsd - targetP);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = idx;
      }
    });
    setHoverIdx(nearest);
  };

  const yTicks = [maxPnl, maxPnl * 0.5, 0, -valuation.execution.totalSpentUsd];

  return (
    <section
      className="of-surface rounded-2xl p-5 md:p-6"
      aria-label="Интерактивный график выплат и матрица P&L"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base md:text-lg font-semibold m-0">
            Профиль прибыли и убытка:{" "}
            <span className="of-num">
              {valuation.contract.optionType === "put" ? "Put" : "Call"}{" "}
              {formatUsd(valuation.contract.strike, 0)}
            </span>{" "}
            <span className="text-sm font-normal" style={{ color: "var(--text-secondary)" }}>
              · {valuation.contract.venueName} · до {formatDateRu(valuation.contract.expiryDate)}
            </span>
          </h3>
          <p className="text-xs md:text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
            Ведите курсором или пальцем по графику для точного расчета на любую цену и дату (пересчет &lt;16ms).
          </p>
        </div>

        <div
          className="inline-flex p-1 rounded-xl"
          role="tablist"
          aria-label="Вид визуализации P&L"
          style={{
            background: "var(--bg-surface-elevated)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "curve"}
            onClick={() => setTab("curve")}
            className="of-touch px-3.5 py-2 rounded-lg text-sm font-semibold border-0 cursor-pointer transition-colors"
            style={{
              background: tab === "curve" ? "var(--accent-primary)" : "transparent",
              color: tab === "curve" ? "var(--accent-primary-ink)" : "var(--text-secondary)",
            }}
          >
            График прибыли
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "matrix"}
            onClick={() => setTab("matrix")}
            className="of-touch px-3.5 py-2 rounded-lg text-sm font-semibold border-0 cursor-pointer transition-colors"
            style={{
              background: tab === "matrix" ? "var(--accent-primary)" : "transparent",
              color: tab === "matrix" ? "var(--accent-primary-ink)" : "var(--text-secondary)",
            }}
          >
            Таблица Цена × Дата
          </button>
        </div>
      </div>

      {tab === "curve" ? (
        <div>
          {/* Scrubbing live readout strip */}
          {activePoint ? (
            <div
              className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl mb-4"
              style={{
                background: "var(--bg-surface-elevated)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div>
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Цена {intent.asset} ({clampedDay === totalDays ? "экспирация" : `день ${clampedDay}`})
                </div>
                <div className="of-num text-base font-semibold mt-0.5">
                  {formatUsd(activePoint.priceUsd, 0)}
                </div>
              </div>
              <div>
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Оценка 1 опциона
                </div>
                <div className="of-num text-base font-semibold mt-0.5">
                  {formatUsd(activePoint.optionValueUsd, 2)}
                </div>
              </div>
              <div>
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Чистая прибыль / убыток
                </div>
                <div
                  className="of-num text-base font-semibold mt-0.5"
                  style={{
                    color:
                      activePoint.netProfitUsd >= 0
                        ? "var(--signal-profit)"
                        : "var(--signal-loss)",
                  }}
                >
                  {activePoint.netProfitUsd >= 0 ? "↗ " : "↘ "}
                  {formatSignedUsd(activePoint.netProfitUsd, 0)}
                </div>
              </div>
              <div>
                <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Итоговый ROI
                </div>
                <div
                  className="of-num text-base font-semibold mt-0.5"
                  style={{
                    color:
                      activePoint.roiPct >= 0 ? "var(--signal-profit)" : "var(--signal-loss)",
                  }}
                >
                  {activePoint.roiPct >= 0 ? "↗ " : "↘ "}
                  {formatSignedPct(activePoint.roiPct, 1)}
                </div>
              </div>
            </div>
          ) : null}

          {/* Smooth single-Y-axis SVG chart (no dual axis, no liquid glass) */}
          <div className="w-full overflow-hidden rounded-xl" style={{ background: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}>
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-auto block select-none touch-none"
              role="img"
              aria-label={`График прибыли и убытка для ${valuation.contract.symbol}`}
              onPointerMove={(e) =>
                handleSvgPointer(e.clientX, e.currentTarget.getBoundingClientRect())
              }
              onPointerDown={(e) =>
                handleSvgPointer(e.clientX, e.currentTarget.getBoundingClientRect())
              }
              onPointerLeave={() => setHoverIdx(null)}
            >
              {/* Horizontal grid lines */}
              {yTicks.map((tick, idx) => {
                const y = yOf(tick);
                const isZero = Math.abs(tick) < 0.01;
                return (
                  <g key={idx}>
                    <line
                      x1={padL}
                      x2={chartW - padR}
                      y1={y}
                      y2={y}
                      stroke={isZero ? "var(--border-strong)" : "var(--border-subtle)"}
                      strokeDasharray={isZero ? undefined : "3 4"}
                      strokeWidth={isZero ? 1.5 : 1}
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="var(--text-muted)"
                      fontSize="11"
                      className="of-mono"
                    >
                      {formatSignedUsd(tick, 0)}
                    </text>
                  </g>
                );
              })}

              {/* Shaded profit zone above $0 */}
              {positiveAreaPath ? (
                <path
                  d={positiveAreaPath}
                  fill="var(--signal-profit)"
                  fillOpacity="0.16"
                />
              ) : null}

              {/* Vertical marker: Current Spot */}
              <line
                x1={xOf(intent.currentSpot)}
                x2={xOf(intent.currentSpot)}
                y1={padT}
                y2={chartH - padB}
                stroke="var(--text-muted)"
                strokeDasharray="4 4"
                strokeWidth="1.2"
              />
              <text
                x={xOf(intent.currentSpot)}
                y={padT - 8}
                textAnchor="middle"
                fill="var(--text-muted)"
                fontSize="11"
                className="of-mono"
              >
                Спот {formatUsd(intent.currentSpot, 0)}
              </text>

              {/* Vertical marker: Target Price */}
              <line
                x1={xOf(intent.targetPrice)}
                x2={xOf(intent.targetPrice)}
                y1={padT}
                y2={chartH - padB}
                stroke="var(--accent-primary)"
                strokeWidth="1.8"
              />
              <text
                x={xOf(intent.targetPrice)}
                y={chartH - 12}
                textAnchor="middle"
                fill="var(--accent-primary)"
                fontSize="11"
                fontWeight="600"
                className="of-mono"
              >
                Цель {formatUsd(intent.targetPrice, 0)}
              </text>

              {/* Breakeven diamond */}
              {valuation.breakevenUsd > minPrice && valuation.breakevenUsd < maxPrice ? (
                <g transform={`translate(${xOf(valuation.breakevenUsd)}, ${zeroY})`}>
                  <polygon points="0,-6 6,0 0,6 -6,0" fill="var(--signal-warn)" />
                </g>
              ) : null}

              {/* Payoff Curve */}
              <path
                d={linePath}
                fill="none"
                stroke="var(--accent-primary)"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Active scrubbed point indicator */}
              {activePoint ? (
                <g>
                  <line
                    x1={xOf(activePoint.priceUsd)}
                    x2={xOf(activePoint.priceUsd)}
                    y1={padT}
                    y2={chartH - padB}
                    stroke="var(--text-secondary)"
                    strokeOpacity="0.45"
                    strokeWidth="1"
                  />
                  <circle
                    cx={xOf(activePoint.priceUsd)}
                    cy={yOf(activePoint.netProfitUsd)}
                    r="6"
                    fill={
                      activePoint.netProfitUsd >= 0
                        ? "var(--signal-profit)"
                        : "var(--signal-loss)"
                    }
                    stroke="var(--bg-surface)"
                    strokeWidth="2.5"
                  />
                </g>
              ) : null}

              {/* X-axis end labels */}
              <text
                x={padL}
                y={chartH - 12}
                textAnchor="start"
                fill="var(--text-muted)"
                fontSize="11"
                className="of-mono"
              >
                {formatUsd(minPrice, 0)}
              </text>
              <text
                x={chartW - padR}
                y={chartH - 12}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="11"
                className="of-mono"
              >
                {formatUsd(maxPrice, 0)}
              </text>
            </svg>
          </div>
        </div>
      ) : (
        /* OptionStrat-style Price x Date P&L Heatmap */
        <div className="of-scroll-strip rounded-xl" style={{ border: "1px solid var(--border-subtle)" }}>
          <table className="w-full border-collapse text-xs md:text-sm of-num">
            <thead>
              <tr style={{ background: "var(--bg-surface-elevated)" }}>
                <th
                  className="text-left p-2.5 font-semibold"
                  style={{ borderBottom: "1px solid var(--border-subtle)", color: "var(--text-secondary)" }}
                >
                  Цена {intent.asset}
                </th>
                {matrix.dates.map((d) => {
                  const isTargetCol = Math.abs(d.dayOffset - intent.horizonDays) <= 3;
                  return (
                    <th
                      key={d.dayOffset}
                      className="text-right p-2.5 font-semibold whitespace-nowrap"
                      style={{
                        borderBottom: "1px solid var(--border-subtle)",
                        color: isTargetCol ? "var(--accent-primary)" : "var(--text-secondary)",
                      }}
                    >
                      {d.label}
                      {isTargetCol ? " ★" : ""}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {matrix.prices.map((price, rIdx) => {
                const isTargetRow = Math.abs(price - intent.targetPrice) / Math.max(1, intent.targetPrice) < 0.03;
                return (
                  <tr
                    key={price}
                    style={{
                      borderBottom: "1px solid var(--border-subtle)",
                      background: isTargetRow ? "var(--accent-soft)" : undefined,
                    }}
                  >
                    <td className="p-2.5 font-semibold whitespace-nowrap">
                      {formatUsd(price, 0)}
                      {isTargetRow ? (
                        <span className="ml-1.5 text-[11px]" style={{ color: "var(--accent-primary)" }}>
                          цель
                        </span>
                      ) : null}
                    </td>
                    {matrix.cells[rIdx].map((cell) => {
                      const positive = cell.netProfitUsd >= 0;
                      const intensity = Math.min(0.32, Math.abs(cell.roiPct) / 600 + 0.08);
                      return (
                        <td
                          key={cell.dayOffset}
                          className="p-2.5 text-right whitespace-nowrap"
                          style={{
                            background: positive
                              ? `color-mix(in oklch, var(--signal-profit) ${Math.round(intensity * 100)}%, var(--bg-surface))`
                              : `color-mix(in oklch, var(--signal-loss) ${Math.round(intensity * 100)}%, var(--bg-surface))`,
                            color: positive ? "var(--signal-profit)" : "var(--signal-loss)",
                          }}
                        >
                          <div className="font-semibold">
                            {positive ? "↗" : "↘"} {formatSignedUsd(cell.netProfitUsd, 0)}
                          </div>
                          <div className="text-[11px] opacity-85">
                            {formatSignedPct(cell.roiPct, 0)}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Interactive Date & IV Sliders */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 pt-4" style={{ borderTop: "1px solid var(--border-subtle)" }}>
        <div>
          <div className="flex items-center justify-between text-xs md:text-sm mb-1">
            <label htmlFor="of-date-slider" style={{ color: "var(--text-secondary)" }}>
              Дата оценки:{" "}
              <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                День {clampedDay} из {totalDays} ({formatDateRu(activeDateIso)})
              </strong>
            </label>
            <button
              type="button"
              onClick={() => setDayOffset(defaultDay)}
              className="text-xs bg-transparent border-0 cursor-pointer underline"
              style={{ color: "var(--accent-primary)" }}
            >
              На цель ({defaultDay}д)
            </button>
          </div>
          <input
            id="of-date-slider"
            type="range"
            min={0}
            max={totalDays}
            value={clampedDay}
            onChange={(e) => setDayOffset(Number(e.target.value))}
            className="of-range"
          />
        </div>

        <div>
          <div className="flex items-center justify-between text-xs md:text-sm mb-1">
            <label htmlFor="of-iv-slider" style={{ color: "var(--text-secondary)" }}>
              <TermTooltip termKey="ivShift" label="Сдвиг IV при досрочной продаже" />:{" "}
              <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                {formatSignedPct(ivShift * 100, 0)}
              </strong>
            </label>
            {proMode ? (
              <span className="of-mono text-xs" style={{ color: "var(--text-muted)" }}>
                Mark IV {((valuation.contract.markIv ?? 0.7) * 100).toFixed(1)}% · Δ{" "}
                {valuation.greeks.delta.toFixed(2)} · Θ {formatUsd(valuation.greeks.thetaPerDay, 2)}/д
              </span>
            ) : (
              <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                Безубыток:{" "}
                <strong className="of-num" style={{ color: "var(--signal-warn)" }}>
                  {formatUsd(valuation.breakevenUsd, 0)}
                </strong>
              </span>
            )}
          </div>
          <input
            id="of-iv-slider"
            type="range"
            min={-15}
            max={35}
            step={1}
            value={Math.round(ivShift * 100)}
            onChange={(e) => onIvShiftChange(Number(e.target.value) / 100)}
            className="of-range"
          />
        </div>
      </div>
    </section>
  );
}
