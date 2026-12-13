"use client";

import type { DealerGammaRegime, ExecutionPlaybook } from "@/packages/quant-engine";
import { formatUsd } from "./format";

interface ExecutionPlaybookPanelProps {
  playbook: ExecutionPlaybook;
  gexRegime: DealerGammaRegime;
  asset: string;
  spotUsd: number;
}

const REGIME_LABELS: Record<DealerGammaRegime, string> = {
  negative_breakout: "Negative GEX · 50 / 30 / 20 Front-Loaded",
  positive_dampening: "Positive GEX · 35 / 40 / 25 Pullback-Weighted",
  neutral: "Neutral GEX · 40 / 35 / 25 Balanced",
};

export function ExecutionPlaybookPanel({
  playbook,
  gexRegime,
  asset,
  spotUsd,
}: ExecutionPlaybookPanelProps) {
  const spotDigits = spotUsd < 10 ? 2 : 0;
  const priceDigits = playbook.lumpSumAllInPriceUsd < 5 ? 2 : 1;

  return (
    <section
      className="of-surface rounded-2xl p-5 md:p-6 space-y-5"
      aria-labelledby="playbook-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-[68ch]">
          <h2 id="playbook-title" className="text-lg md:text-xl font-semibold m-0">
            3-Tranche Entry, Theta Bleed &amp; 2× Early-Exit Playbook
          </h2>
          <p className="text-xs md:text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
            Deterministic staging plan for{" "}
            <strong className="of-mono" style={{ color: "var(--text-primary)" }}>
              {playbook.contractSymbol}
            </strong>{" "}
            on {playbook.venueName}. Splits your{" "}
            <span className="of-num">{formatUsd(playbook.totalBudgetUsd, 0)}</span> budget across
            pullback triggers instead of crossing the full spread at once.
          </p>
        </div>

        <span
          className={`of-badge ${
            gexRegime === "negative_breakout"
              ? "of-badge-warn"
              : gexRegime === "positive_dampening"
                ? "of-badge-profit"
                : "of-badge-neutral"
          }`}
        >
          {REGIME_LABELS[gexRegime]}
        </span>
      </div>

      {/* 4 Key Playbook Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 of-num">
        <div className="of-surface-elevated rounded-xl p-3">
          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Blended Entry vs Lump Sum
          </div>
          <div className="text-base md:text-lg font-semibold mt-0.5">
            {formatUsd(playbook.trancheBlendedAvgPriceUsd, priceDigits)}
          </div>
          <div className="text-[11px]" style={{ color: "var(--signal-profit)" }}>
            {playbook.tranchePriceImprovementPct > 0
              ? `-${playbook.tranchePriceImprovementPct.toFixed(1)}% vs ${formatUsd(playbook.lumpSumAllInPriceUsd, priceDigits)} now`
              : `Same as ${formatUsd(playbook.lumpSumAllInPriceUsd, priceDigits)} now`}
          </div>
        </div>

        <div className="of-surface-elevated rounded-xl p-3">
          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Daily Time Decay (Theta)
          </div>
          <div
            className="text-base md:text-lg font-semibold mt-0.5"
            style={{
              color:
                playbook.positionThetaUsdPerDay < 0
                  ? "var(--signal-loss)"
                  : "var(--text-primary)",
            }}
          >
            {playbook.positionThetaUsdPerDay < 0 ? "-" : ""}
            {formatUsd(Math.abs(playbook.positionThetaUsdPerDay), 2)}/day
          </div>
          <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
            Full-size carry bleed today
          </div>
        </div>

        <div className="of-surface-elevated rounded-xl p-3">
          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Theta Acceleration Cliff
          </div>
          <div className="text-base md:text-lg font-semibold mt-0.5">
            Day {playbook.thetaCliffDay}
          </div>
          <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
            Cut dead OTM before final 3 weeks
          </div>
        </div>

        <div className="of-surface-elevated rounded-xl p-3">
          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Midpoint 2× Take-Profit (Day {playbook.midpointDay})
          </div>
          <div
            className="text-base md:text-lg font-semibold mt-0.5"
            style={{ color: "var(--signal-profit)" }}
          >
            {playbook.doubleUpSpotAtMidpointUsd !== null
              ? `${asset} ${formatUsd(playbook.doubleUpSpotAtMidpointUsd, spotDigits)}`
              : "Hold to target"}
          </div>
          <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
            {playbook.doubleUpSpotAtMidpointUsd !== null
              ? "Sell 50% to pull original stake out"
              : "Target requires move beyond 2× mid"}
          </div>
        </div>
      </div>

      {/* 3 Tranches Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {playbook.tranches.map((tr) => (
          <div
            key={tr.step}
            className="of-surface-elevated rounded-xl p-4 flex flex-col justify-between gap-2.5"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm">{tr.label}</strong>
                <span className="of-badge of-badge-neutral of-num">{tr.allocationPct}%</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs of-num">
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Budget
                  </div>
                  <div className="font-semibold text-sm">{formatUsd(tr.budgetUsd, 2)}</div>
                </div>
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Trigger Spot
                  </div>
                  <div className="font-semibold text-sm">
                    {formatUsd(tr.triggerSpotUsd, spotDigits)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Est. Entry Price
                  </div>
                  <div className="font-medium">{formatUsd(tr.estOptionPriceUsd, priceDigits)}</div>
                </div>
                <div>
                  <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Est. Size
                  </div>
                  <div className="font-medium">
                    {tr.estContracts.toFixed(2)} {asset}
                  </div>
                </div>
              </div>
            </div>

            <p
              className="text-xs m-0 pt-2 leading-relaxed"
              style={{
                borderTop: "1px solid var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              {tr.rationale}
            </p>
          </div>
        ))}
      </div>

      {/* Concrete Exit Rule */}
      <div
        className="rounded-xl p-3.5 md:p-4 text-xs md:text-sm leading-relaxed"
        style={{
          background: "var(--signal-profit-soft)",
          border: "1px solid color-mix(in oklch, var(--signal-profit) 35%, transparent)",
          color: "var(--text-primary)",
        }}
      >
        <strong className="block mb-1" style={{ color: "var(--signal-profit)" }}>
          Exit discipline
        </strong>
        {playbook.exitRuleSummary}
      </div>
    </section>
  );
}
