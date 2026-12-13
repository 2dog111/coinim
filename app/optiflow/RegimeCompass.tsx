"use client";

import { useState } from "react";
import type { DealerGexProfile } from "@/packages/quant-engine";
import { formatSignedPct, formatUsd } from "./format";

export interface RegimeCompassData {
  gex: DealerGexProfile;
  ssviSummary: {
    slicesCount: number;
    allSlicesValid: boolean;
    calendarArbitrageFree: boolean;
    minDurrlemanG: number;
  };
  mjdSummary: {
    tailStrikeUsd: number;
    bsProbPct: number;
    mjdProbPct: number;
    tailMultiplier: number;
  };
}

interface RegimeCompassProps {
  data: RegimeCompassData;
  proMode: boolean;
}

export function RegimeCompass({ data, proMode }: RegimeCompassProps) {
  const [open, setOpen] = useState(false);
  const { gex, ssviSummary, mjdSummary } = data;

  const toneClass =
    gex.regime === "negative_breakout"
      ? "of-badge-warn"
      : gex.regime === "positive_dampening"
        ? "of-badge-profit"
        : "of-badge-neutral";

  const displayedStrikes = (() => {
    const nearSpot = gex.strikes.filter(
      (s) => s.strike >= gex.spotUsd * 0.6 && s.strike <= gex.spotUsd * 1.5,
    );
    const pool = nearSpot.length >= 6 ? nearSpot : gex.strikes;
    return [...pool]
      .sort((a, b) => Math.abs(b.netGexUsdM) - Math.abs(a.netGexUsdM))
      .slice(0, 12)
      .sort((a, b) => a.strike - b.strike);
  })();

  const maxAbsStrikeGex = Math.max(
    0.1,
    ...displayedStrikes.map((s) => Math.abs(s.netGexUsdM)),
  );

  return (
    <div className="of-surface rounded-2xl p-3.5 md:p-4">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        aria-expanded={open}
        className="w-full bg-transparent border-0 p-0 text-left cursor-pointer flex flex-wrap items-center justify-between gap-2.5"
        style={{ color: "var(--text-primary)" }}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs md:text-sm min-w-0 flex-1">
          <span
            className={`of-badge ${toneClass} text-left max-w-full`}
            style={{ whiteSpace: "normal", lineHeight: 1.3 }}
          >
            {gex.regime === "negative_breakout"
              ? "▲ "
              : gex.regime === "positive_dampening"
                ? "● "
                : "◆ "}
            Режим рынка: {gex.regimeLabelRu}
          </span>
          {gex.putWallUsd ? (
            <span className="of-num" style={{ color: "var(--text-secondary)" }}>
              Стена падения:{" "}
              <strong style={{ color: "var(--text-primary)" }}>
                {formatUsd(gex.putWallUsd, 0)}
              </strong>
            </span>
          ) : null}
          {gex.callWallUsd ? (
            <span className="of-num" style={{ color: "var(--text-secondary)" }}>
              · Стена роста:{" "}
              <strong style={{ color: "var(--text-primary)" }}>
                {formatUsd(gex.callWallUsd, 0)}
              </strong>
            </span>
          ) : null}
          {gex.gammaFlipUsd ? (
            <span className="of-num" style={{ color: "var(--text-secondary)" }}>
              · Gamma Flip:{" "}
              <strong style={{ color: "var(--text-primary)" }}>
                {formatUsd(gex.gammaFlipUsd, 0)}
              </strong>
            </span>
          ) : null}
        </div>

        <span
          className="text-xs font-semibold shrink-0"
          style={{ color: "var(--accent-primary)" }}
        >
          {open ? "Скрыть GEX / SSVI / MJD ▲" : "Открыть профиль GEX, SSVI и MJD ▼"}
        </span>
      </button>

      {open ? (
        <div
          className="mt-4 pt-4 space-y-4"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <p className="text-xs md:text-sm m-0" style={{ color: "var(--text-secondary)" }}>
            {gex.regimeSummaryRu}
          </p>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 of-num text-xs">
            <div className="of-surface-elevated rounded-xl p-3">
              <div style={{ color: "var(--text-muted)" }}>Total Net GEX (1%)</div>
              <strong
                className="text-base block mt-0.5"
                style={{
                  color:
                    gex.totalNetGexUsdM >= 0
                      ? "var(--signal-profit)"
                      : "var(--signal-loss)",
                }}
              >
                {gex.totalNetGexUsdM >= 0 ? "+" : ""}
                ${gex.totalNetGexUsdM.toFixed(2)}M
              </strong>
            </div>
            <div className="of-surface-elevated rounded-xl p-3">
              <div style={{ color: "var(--text-muted)" }}>VRP (IV30 − RV30)</div>
              <strong className="text-base block mt-0.5">
                {formatSignedPct(gex.vrp30dPct, 1)}
              </strong>
              <span style={{ color: "var(--text-muted)" }}>
                IV {gex.iv30dPct.toFixed(0)}% / RV {gex.rv30dPct.toFixed(0)}%
              </span>
            </div>
            <div className="of-surface-elevated rounded-xl p-3">
              <div style={{ color: "var(--text-muted)" }}>25Δ Risk Reversal</div>
              <strong className="text-base block mt-0.5">
                {formatSignedPct(gex.riskReversal25dPct, 1)}
              </strong>
            </div>
            <div className="of-surface-elevated rounded-xl p-3">
              <div style={{ color: "var(--text-muted)" }}>Поверхность SSVI</div>
              <strong
                className="text-base block mt-0.5"
                style={{
                  color: ssviSummary.allSlicesValid
                    ? "var(--signal-profit)"
                    : "var(--signal-warn)",
                }}
              >
                {ssviSummary.allSlicesValid ? "✓ 0 арбитража" : "Проверка"}
              </strong>
              <span style={{ color: "var(--text-muted)" }}>
                {proMode
                  ? `min g(k)=${ssviSummary.minDurrlemanG.toFixed(2)} · ${ssviSummary.slicesCount} ср.`
                  : `${ssviSummary.slicesCount} экспираций`}
              </span>
            </div>
            <div className="of-surface-elevated rounded-xl p-3">
              <div style={{ color: "var(--text-muted)" }}>
                Хвост MJD (${mjdSummary.tailStrikeUsd})
              </div>
              <strong className="text-base block mt-0.5" style={{ color: "var(--signal-warn)" }}>
                {mjdSummary.mjdProbPct.toFixed(2)}% (×{mjdSummary.tailMultiplier.toFixed(1)})
              </strong>
              <span style={{ color: "var(--text-muted)" }}>
                vs BS {mjdSummary.bsProbPct.toFixed(2)}%
              </span>
            </div>
          </div>

          {/* Compact GEX Bar Profile by Strike */}
          {gex.strikes.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
                Профиль чистой дилерской гаммы (Net GEX по страйкам, $M):
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 of-num text-[11px]">
                {displayedStrikes.map((bar) => {
                  const pct = Math.min(
                    100,
                    Math.round((Math.abs(bar.netGexUsdM) / maxAbsStrikeGex) * 100),
                  );
                  const pos = bar.netGexUsdM >= 0;
                  return (
                    <div
                      key={bar.strike}
                      className="of-surface-elevated rounded-lg p-2 space-y-1"
                    >
                      <div className="flex justify-between">
                        <strong>{formatUsd(bar.strike, 0)}</strong>
                        <span
                          style={{
                            color: pos ? "var(--signal-profit)" : "var(--signal-loss)",
                          }}
                        >
                          {pos ? "+" : ""}
                          {bar.netGexUsdM.toFixed(2)}M
                        </span>
                      </div>
                      <div
                        className="w-full h-1.5 rounded-full overflow-hidden"
                        style={{ background: "var(--bg-canvas)" }}
                      >
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(8, pct)}%`,
                            background: pos ? "var(--signal-profit)" : "var(--signal-loss)",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
