"use client";

import { useState } from "react";
import type { CleverArbOpportunity, SupportedAsset } from "@/packages/quant-engine";

interface TelegramDaemonPanelProps {
  asset: SupportedAsset;
}

export function TelegramDaemonPanel({ asset }: TelegramDaemonPanelProps) {
  const [epsilonPct, setEpsilonPct] = useState<number>(0.8);
  const [scanning, setScanning] = useState(false);
  const [lastResult, setLastResult] = useState<{
    scannedAt: string;
    opportunities: CleverArbOpportunity[];
    calendarExplanation: string;
  } | null>(null);

  const runMilpScan = async (nextEps = epsilonPct) => {
    setScanning(true);
    try {
      const scanAsset =
        asset === "BTC" || asset === "ETH" || asset === "SOL" || asset === "HYPE"
          ? asset
          : "ETH";
      const res = await fetch("/api/scan/clever-arb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          asset: scanAsset,
          budgetUsd: 500,
          epsilonMaxPct: nextEps,
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        scannedAt: string;
        opportunities: CleverArbOpportunity[];
        calendarBarrier?: { explanationRu?: string };
      };
      setLastResult({
        scannedAt: data.scannedAt,
        opportunities: data.opportunities ?? [],
        calendarExplanation: data.calendarBarrier?.explanationRu ?? "",
      });
    } catch {
      // Keep UI stable on network hiccup
    } finally {
      setScanning(false);
    }
  };

  return (
    <section
      className="of-surface rounded-2xl p-5 space-y-4"
      aria-labelledby="tg-radar-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-[70ch]">
          <h3 id="tg-radar-title" className="text-base md:text-lg font-semibold m-0">
            MILP Static Super-Replication &amp; Telegram Radar Sync
          </h3>
          <p className="text-xs m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
            Two-stage radar checks discrete lot rounding, venue fee floors, Two-Tick persistence (1.8s), and NTP drift (&lt;500ms) before pushing alerts to @dronbanbot via push-only Bot API 10.5.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runMilpScan(epsilonPct)}
          disabled={scanning}
          className="of-btn of-btn-primary text-xs shrink-0"
        >
          {scanning ? "Running MILP…" : "Run MILP Scan"}
        </button>
      </div>

      {/* Micro-Risk Epsilon Threshold Switcher */}
      <div className="of-surface-elevated rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs of-num">
        <div className="space-y-0.5">
          <strong style={{ color: "var(--text-primary)" }}>
            Micro-Risk Cap ε (Tier-A vs Tier-B): {epsilonPct.toFixed(1)}%
          </strong>
          <div style={{ color: "var(--text-muted)" }}>
            {epsilonPct === 0
              ? "Tier-A only: strictly positive net payout across every grid point [0 .. 3·S₀]"
              : `Tier-A + Tier-B: worst-case drawdown ≤ ${epsilonPct.toFixed(1)}%, P(loss) < 10%, Jackpot/Risk ≥ 12:1`}
          </div>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Micro-risk cap epsilon">
          {[0, 0.5, 0.8, 1.5, 2.0].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => {
                setEpsilonPct(v);
                void runMilpScan(v);
              }}
              aria-pressed={epsilonPct === v}
              className="of-touch px-2.5 rounded-lg text-xs font-semibold border-0 cursor-pointer of-num"
              style={{
                background: epsilonPct === v ? "var(--accent-primary)" : "var(--bg-surface)",
                color: epsilonPct === v ? "var(--accent-primary-ink)" : "var(--text-secondary)",
              }}
            >
              {v === 0 ? "0% (Tier-A)" : `${v}%`}
            </button>
          ))}
        </div>
      </div>

      {lastResult ? (
        <div className="space-y-2.5 text-xs">
          {lastResult.opportunities.map((opp) => (
            <div
              key={opp.id}
              className="of-surface-elevated rounded-xl p-3.5 space-y-2 of-num"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`of-badge ${
                      opp.tier === "TIER_A_ZERO_LOSS"
                        ? "of-badge-profit"
                        : opp.tier === "TIER_B_BOUNDED_MICRO_RISK"
                          ? "of-badge-warn"
                          : "of-badge-neutral"
                    }`}
                  >
                    {opp.tier === "TIER_A_ZERO_LOSS"
                      ? "Tier-A Zero-Loss"
                      : opp.tier === "TIER_B_BOUNDED_MICRO_RISK"
                        ? `Tier-B ε-Lock (${opp.worstCaseRoiPct}%)`
                        : "Rejected by MILP"}
                  </span>
                  <strong>{opp.title}</strong>
                </div>
                <span style={{ color: "var(--text-muted)" }}>
                  Match: {opp.compatibilityScore}% · Oracle Tier {opp.oracleRiskTier}
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div>
                  <span style={{ color: "var(--text-muted)" }}>Worst-Case: </span>
                  <strong
                    style={{
                      color:
                        Number(opp.worstCaseNetUsd) >= 0
                          ? "var(--signal-profit)"
                          : "var(--signal-warn)",
                    }}
                  >
                    {Number(opp.worstCaseNetUsd) >= 0 ? "+" : ""}${opp.worstCaseNetUsd} ({opp.worstCaseRoiPct}%)
                  </strong>
                </div>
                <div>
                  <span style={{ color: "var(--text-muted)" }}>Jackpot: </span>
                  <strong style={{ color: "var(--signal-profit)" }}>
                    +${opp.jackpotNetUsd} (+{opp.jackpotRoiPct}%)
                  </strong>
                </div>
                <div>
                  <span style={{ color: "var(--text-muted)" }}>Excess APY: </span>
                  <strong>+{opp.excessApyPct}%</strong>
                </div>
                <div>
                  <span style={{ color: "var(--text-muted)" }}>Buffer: </span>
                  <strong>{opp.bufferToBreakevenCents}¢</strong>
                </div>
              </div>
              <p className="m-0" style={{ color: "var(--text-secondary)" }}>
                {opp.explanationRu}
              </p>
            </div>
          ))}
          {lastResult.calendarExplanation ? (
            <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              Calendar barrier check (T₁ &lt; T₂): {lastResult.calendarExplanation}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
