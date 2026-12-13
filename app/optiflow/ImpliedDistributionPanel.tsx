"use client";

import { useMemo, useState } from "react";
import type { MarketImpliedDistribution } from "@/packages/quant-engine";
import { formatUsd } from "./format";

interface ImpliedDistributionPanelProps {
  distribution: MarketImpliedDistribution;
  breakevenUsd?: number | null;
  proMode: boolean;
}

export function ImpliedDistributionPanel({
  distribution,
  breakevenUsd,
  proMode,
}: ImpliedDistributionPanelProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const { points, spotUsd, targetPrice, direction } = distribution;
  const isBearish = direction === "bearish" || targetPrice < spotUsd;

  const chartW = 760;
  const chartH = 230;
  const padL = 44;
  const padR = 24;
  const padT = 26;
  const padB = 34;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const minPrice = points[0]?.priceUsd ?? spotUsd * 0.5;
  const maxPrice = points[points.length - 1]?.priceUsd ?? spotUsd * 1.5;

  const xOf = (price: number) =>
    padL +
    ((Math.min(maxPrice, Math.max(minPrice, price)) - minPrice) /
      Math.max(1e-6, maxPrice - minPrice)) *
      innerW;
  const yOf = (density: number) => padT + (1 - Math.min(1, Math.max(0, density))) * innerH;
  const baseY = padT + innerH;

  const { linePath, fullAreaPath, targetTailPath } = useMemo(() => {
    if (points.length < 2) {
      return { linePath: "", fullAreaPath: "", targetTailPath: "" };
    }
    const coords = points.map((pt) => ({
      x: xOf(pt.priceUsd),
      y: yOf(pt.density),
      price: pt.priceUsd,
    }));
    const line = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(" ");
    const full = `${line} L${coords[coords.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${coords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;

    const tailCoords = coords.filter((c) =>
      isBearish ? c.price <= targetPrice : c.price >= targetPrice,
    );
    let tail = "";
    if (tailCoords.length >= 2) {
      const tailLine = tailCoords
        .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
        .join(" ");
      tail = `${tailLine} L${tailCoords[tailCoords.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${tailCoords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;
    }
    return { linePath: line, fullAreaPath: full, targetTailPath: tail };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, minPrice, maxPrice, targetPrice, isBearish]);

  const defaultIdx = useMemo(() => {
    let best = 0;
    let dist = Infinity;
    points.forEach((pt, i) => {
      const d = Math.abs(pt.priceUsd - targetPrice);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    return best;
  }, [points, targetPrice]);

  const activePoint = points[hoverIdx ?? defaultIdx] ?? points[0];
  const priceDigits = spotUsd < 10 ? 2 : 0;

  const handleSvgPointer = (clientX: number, rect: DOMRect) => {
    if (points.length === 0) return;
    const relX = ((clientX - rect.left) / rect.width) * chartW;
    const ratio = Math.min(1, Math.max(0, (relX - padL) / innerW));
    const hoveredPrice = minPrice + ratio * (maxPrice - minPrice);
    let nearest = 0;
    let bestDist = Infinity;
    points.forEach((pt, idx) => {
      const d = Math.abs(pt.priceUsd - hoveredPrice);
      if (d < bestDist) {
        bestDist = d;
        nearest = idx;
      }
    });
    setHoverIdx(nearest);
  };

  const spotX = xOf(spotUsd);
  const targetX = xOf(targetPrice);
  const medianX = xOf(distribution.p50Usd);
  const breakevenX =
    typeof breakevenUsd === "number" && breakevenUsd > 0 ? xOf(breakevenUsd) : null;

  const tickIndices = [0, 12, 24, 36, Math.max(0, points.length - 1)];

  return (
    <section
      className="of-surface rounded-2xl p-5 md:p-6 space-y-5"
      aria-labelledby="implied-dist-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-[68ch]">
          <h2 id="implied-dist-title" className="text-lg md:text-xl font-semibold m-0">
            Market-Implied Price Distribution ({distribution.asset} · {distribution.horizonDays}d)
          </h2>
          <p className="text-xs md:text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
            Extracted directly from live option prices via Breeden-Litzenberger differentiation
            {distribution.surfaceSource === "ssvi"
              ? " on the calibrated SSVI surface"
              : " (ATM Black-Scholes fallback)"}
            . Shaded area marks your target tail.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs of-num">
          <span className="of-badge of-badge-neutral">
            ATM IV {distribution.atmIvPct.toFixed(1)}%
          </span>
          <span className="of-badge of-badge-profit">
            {distribution.surfaceSource === "ssvi" ? "SSVI Surface" : "BS ATM"}
          </span>
        </div>
      </div>

      {/* 4 Key Distribution Readouts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 of-num">
        <div className="of-surface-elevated rounded-xl p-3">
          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            1σ Expected Move ({distribution.horizonDays}d)
          </div>
          <div className="text-base md:text-lg font-semibold mt-0.5">
            ±{distribution.expectedMove1SigmaPct.toFixed(1)}%
          </div>
          <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
            ±{formatUsd(distribution.expectedMove1SigmaUsd, priceDigits)} from spot
          </div>
        </div>

        <div className="of-surface-elevated rounded-xl p-3">
          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Middle 50% Range (P25–P75)
          </div>
          <div className="text-base md:text-lg font-semibold mt-0.5">
            {formatUsd(distribution.p25Usd, priceDigits)}–{formatUsd(distribution.p75Usd, priceDigits)}
          </div>
          <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
            Median P50: {formatUsd(distribution.p50Usd, priceDigits)}
          </div>
        </div>

        <div className="of-surface-elevated rounded-xl p-3">
          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Target Close vs One-Touch
          </div>
          <div className="text-base md:text-lg font-semibold mt-0.5">
            {distribution.probReachTargetClosePct.toFixed(1)}% /{" "}
            <span style={{ color: "var(--accent-primary)" }}>
              {distribution.probTouchTargetPct.toFixed(1)}%
            </span>
          </div>
          <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
            {distribution.probBreakevenPct !== null
              ? `Breakeven odds: ${distribution.probBreakevenPct.toFixed(1)}%`
              : `European close vs touch`}
          </div>
        </div>

        <div className="of-surface-elevated rounded-xl p-3">
          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            80% Confidence Band (P10–P90)
          </div>
          <div className="text-base md:text-lg font-semibold mt-0.5">
            {formatUsd(distribution.p10Usd, priceDigits)}–{formatUsd(distribution.p90Usd, priceDigits)}
          </div>
          <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
            Downside/Upside Skew: {distribution.downsideSkewRatio.toFixed(2)}×
          </div>
        </div>
      </div>

      {/* Interactive SVG Density Curve */}
      <div
        className="of-surface-elevated rounded-xl p-3 md:p-4 space-y-2"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs of-num">
          <div className="flex flex-wrap items-center gap-3">
            <span style={{ color: "var(--text-secondary)" }}>
              Cursor:{" "}
              <strong style={{ color: "var(--text-primary)" }}>
                {activePoint ? formatUsd(activePoint.priceUsd, priceDigits) : "—"}
              </strong>
            </span>
            {activePoint ? (
              <>
                <span style={{ color: "var(--text-secondary)" }}>
                  Finish ≤ price:{" "}
                  <strong style={{ color: "var(--text-primary)" }}>
                    {activePoint.cdfPct.toFixed(1)}%
                  </strong>
                </span>
                <span style={{ color: "var(--text-secondary)" }}>
                  Finish &gt; price:{" "}
                  <strong style={{ color: "var(--text-primary)" }}>
                    {(100 - activePoint.cdfPct).toFixed(1)}%
                  </strong>
                </span>
              </>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: "var(--text-muted)" }}>
            <span>Solid dashed: Spot</span>
            <span style={{ color: "var(--signal-profit)" }}>Shaded: Target tail</span>
            {breakevenX !== null ? (
              <span style={{ color: "var(--signal-warn)" }}>Dotted: Breakeven</span>
            ) : null}
          </div>
        </div>

        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={`Risk-neutral implied price distribution for ${distribution.asset} in ${distribution.horizonDays} days`}
          onMouseMove={(e) => handleSvgPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
          onTouchMove={(e) => {
            if (e.touches[0]) {
              handleSvgPointer(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }
          }}
        >
          {/* Baseline */}
          <line
            x1={padL}
            y1={baseY}
            x2={chartW - padR}
            y2={baseY}
            stroke="var(--border-strong)"
            strokeWidth="1"
          />

          {/* Full distribution fill */}
          {fullAreaPath ? (
            <path d={fullAreaPath} fill="var(--accent-primary)" fillOpacity="0.11" />
          ) : null}

          {/* Target tail shaded area */}
          {targetTailPath ? (
            <path d={targetTailPath} fill="var(--signal-profit)" fillOpacity="0.28" />
          ) : null}

          {/* Density outline */}
          {linePath ? (
            <path
              d={linePath}
              fill="none"
              stroke="var(--accent-primary)"
              strokeWidth="2.25"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Median marker */}
          {proMode ? (
            <line
              x1={medianX}
              y1={padT}
              x2={medianX}
              y2={baseY}
              stroke="var(--text-muted)"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
          ) : null}

          {/* Spot marker */}
          <line
            x1={spotX}
            y1={padT}
            x2={spotX}
            y2={baseY}
            stroke="var(--text-secondary)"
            strokeWidth="1.25"
            strokeDasharray="4 4"
          />
          <text
            x={spotX}
            y={padT - 8}
            textAnchor="middle"
            fontSize="11"
            fontWeight="600"
            fill="var(--text-secondary)"
          >
            Spot {formatUsd(spotUsd, priceDigits)}
          </text>

          {/* Target marker */}
          <line
            x1={targetX}
            y1={padT}
            x2={targetX}
            y2={baseY}
            stroke="var(--signal-profit)"
            strokeWidth="1.75"
          />
          <text
            x={targetX + (targetX > chartW - padR - 115 ? -8 : 8)}
            y={padT + 12}
            textAnchor={targetX > chartW - padR - 115 ? "end" : "start"}
            fontSize="11"
            fontWeight="700"
            fill="var(--signal-profit)"
          >
            Target {formatUsd(targetPrice, priceDigits)}
          </text>

          {/* Breakeven marker */}
          {breakevenX !== null && breakevenUsd ? (
            <line
              x1={breakevenX}
              y1={padT + 16}
              x2={breakevenX}
              y2={baseY}
              stroke="var(--signal-warn)"
              strokeWidth="1.25"
              strokeDasharray="2 3"
            />
          ) : null}

          {/* Active hover dot */}
          {activePoint ? (
            <g>
              <line
                x1={xOf(activePoint.priceUsd)}
                y1={padT}
                x2={xOf(activePoint.priceUsd)}
                y2={baseY}
                stroke="var(--accent-primary)"
                strokeWidth="1"
                strokeOpacity="0.45"
              />
              <circle
                cx={xOf(activePoint.priceUsd)}
                cy={yOf(activePoint.density)}
                r="4.5"
                fill="var(--accent-primary)"
                stroke="var(--bg-surface)"
                strokeWidth="2"
              />
            </g>
          ) : null}

          {/* X-axis price ticks */}
          {tickIndices.map((idx) => {
            const pt = points[idx];
            if (!pt) return null;
            return (
              <text
                key={`tick-${idx}`}
                x={xOf(pt.priceUsd)}
                y={chartH - 10}
                textAnchor="middle"
                fontSize="11"
                fill="var(--text-muted)"
                className="of-num"
              >
                {formatUsd(pt.priceUsd, priceDigits)}
              </text>
            );
          })}
        </svg>
      </div>

      {/* Plain-English Gorny Takeaway */}
      <p
        className="text-xs md:text-sm m-0 max-w-[78ch] leading-relaxed"
        style={{ color: "var(--text-secondary)" }}
      >
        {distribution.takeaway}
      </p>
    </section>
  );
}
