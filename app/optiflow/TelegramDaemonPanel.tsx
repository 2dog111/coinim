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
    <div
      className="of-surface rounded-2xl p-5 space-y-4"
      aria-labelledby="tg-radar-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="of-badge of-badge-profit">
              ● @dronbanbot · Bot API 10.5 (Push-Only Safe)
            </span>
            <span className="of-badge of-badge-neutral">
              MILP Static Super-Replication · 2-Stage Radar
            </span>
          </div>
          <h3 id="tg-radar-title" className="text-base md:text-lg font-semibold m-0">
            Синхронизация с Telegram-радаром @dronbanbot и MILP-поиском вилок
          </h3>
          <p className="text-xs m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
            Двухступенчатый радар (45с срез + мгновенный триггер при импульсе &gt;0.6%, Two-Tick 1.8s,
            NTP-контроль &lt;500ms). Общий @dronbanbot работает строго через sendMessage без getUpdates.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runMilpScan(epsilonPct)}
          disabled={scanning}
          className="of-btn of-btn-primary text-xs shrink-0"
        >
          {scanning ? "MILP-скан..." : "Запустить MILP-скан сейчас"}
        </button>
      </div>

      {/* Micro-Risk Epsilon Threshold Switcher (0% Tier-A only .. 2% Tier-B) */}
      <div
        className="of-surface-elevated rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs of-num"
      >
        <div className="space-y-0.5">
          <strong style={{ color: "var(--text-primary)" }}>
            Порог микро-риска ε (Tier-A vs Tier-B): {epsilonPct.toFixed(1)}%
          </strong>
          <div style={{ color: "var(--text-muted)" }}>
            {epsilonPct === 0
              ? "Только 🟢 Tier-A (Zero-Loss во всех точках [0 .. 3·S₀])"
              : `🟢 Tier-A + 🟡 Tier-B (макс. просадка ≤ ${epsilonPct.toFixed(1)}%, P(убытка) < 10%, Джекпот/Риск ≥ 12:1)`}
          </div>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Порог микро-риска ε">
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

      {/* Recent MILP / Radar Signals */}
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
                      ? "🟢 Tier-A Zero-Loss"
                      : opp.tier === "TIER_B_BOUNDED_MICRO_RISK"
                        ? `🟡 Tier-B ε-Замок (${opp.worstCaseRoiPct}%)`
                        : "Отбраковано MILP"}
                  </span>
                  <strong>{opp.title}</strong>
                </div>
                <span style={{ color: "var(--text-muted)" }}>
                  Совместимость: {opp.compatibilityScore}% · Oracle Tier {opp.oracleRiskTier}
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div>
                  <span style={{ color: "var(--text-muted)" }}>Худший исход: </span>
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
                  <span style={{ color: "var(--text-muted)" }}>Джекпот: </span>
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
              Барьерная доминация (T₁ &lt; T₂): {lastResult.calendarExplanation}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
