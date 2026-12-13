"use client";

import { useState } from "react";
import type {
  CrossMarketScanResult,
  PmExecutionMode,
  SuperReplicationLock,
} from "@/packages/quant-engine";
import { formatDateEn, formatSignedPct, formatUsd, formatUtcTime } from "./format";

interface CrossMarketScannerProps {
  scan: CrossMarketScanResult | null;
  scanning: boolean;
  proMode: boolean;
  onRunScan: (forceRefresh?: boolean) => void;
  onInspectLockInAgent: (lock: SuperReplicationLock) => void;
}

export function CrossMarketScanner({
  scan,
  scanning,
  proMode,
  onRunScan,
  onInspectLockInAgent,
}: CrossMarketScannerProps) {
  const [execMode, setExecMode] = useState<PmExecutionMode>("taker");
  const [strictCompatOnly, setStrictCompatOnly] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [inspectedLock, setInspectedLock] = useState<SuperReplicationLock | null>(null);

  const snapshotTime = scan ? `${formatUtcTime(scan.snapshotAtMs)} UTC` : "—";

  const locks = (scan?.superReplicationLocks ?? []).filter(
    (l) => !strictCompatOnly || l.compatibility.score >= 85,
  );
  const dutchBooks = (scan?.dutchBooks ?? []).filter(
    (d) => !strictCompatOnly || d.compatibility.score >= 85,
  );
  const shields = scan?.volatilityShields ?? [];
  const monotonicity = scan?.monotonicityViolations ?? [];
  const tailSignals = scan?.tailSignals ?? [];

  return (
    <section id="cross-market" className="scroll-mt-24 space-y-5" aria-labelledby="zone4-heading">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-[70ch]">
          <h2 id="zone4-heading" className="text-2xl md:text-3xl font-semibold m-0">
            Cross-Market Arbitrage &amp; Combo Scanner
          </h2>
          <p className="text-sm m-0 mt-1.5" style={{ color: "var(--text-secondary)" }}>
            Scans 10 options exchanges against 10 prediction markets on demand (25s server cache, no idle WebSocket drain). Blocks One-Touch vs European mismatches and ranks locks by Excess APY under both Taker and 0% Maker fees.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onRunScan(true)}
          disabled={scanning}
          className="of-btn of-btn-primary px-5"
        >
          {scanning ? "Scanning 20 venues…" : "Scan 20 Venues Now"}
        </button>
      </div>

      {/* Controls Strip */}
      <div className="of-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="of-badge of-badge-neutral of-mono">
            Snapshot {snapshotTime}
          </span>
          {scan ? (
            <>
              <span className="of-badge of-badge-profit">
                Options Live: {scan.optionsLiveCount}/10
              </span>
              <span className="of-badge of-badge-profit">
                Prediction Markets Live: {scan.pmLiveCount}/10
              </span>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            className="inline-flex p-0.5 rounded-xl"
            role="group"
            aria-label="Fee assumption mode"
            style={{
              background: "var(--bg-surface-elevated)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={() => setExecMode("taker")}
              aria-pressed={execMode === "taker"}
              className="of-touch px-3 rounded-[10px] text-xs font-semibold border-0 cursor-pointer"
              style={{
                background: execMode === "taker" ? "var(--accent-primary)" : "transparent",
                color: execMode === "taker" ? "var(--accent-primary-ink)" : "var(--text-secondary)",
              }}
            >
              Taker (Instant)
            </button>
            <button
              type="button"
              onClick={() => setExecMode("maker")}
              aria-pressed={execMode === "maker"}
              className="of-touch px-3 rounded-[10px] text-xs font-semibold border-0 cursor-pointer"
              style={{
                background: execMode === "maker" ? "var(--accent-primary)" : "transparent",
                color: execMode === "maker" ? "var(--accent-primary-ink)" : "var(--text-secondary)",
              }}
            >
              Maker (Limit · 0%)
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none of-touch px-2">
            <input
              type="checkbox"
              checked={strictCompatOnly}
              onChange={(e) => setStrictCompatOnly(e.target.checked)}
              className="w-4 h-4"
            />
            <span>Strict rule match only (≥85%)</span>
          </label>
        </div>
      </div>

      {/* Top-10 Prediction Markets Status Strip */}
      {scan ? (
        <div className="of-surface rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
            <strong style={{ color: "var(--text-secondary)" }}>
              Prediction Market Feed Status (4s fan-out timeout)
            </strong>
            <span style={{ color: "var(--text-muted)" }}>
              One-Touch and European payoffs are never mixed
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {scan.pmVenues.map((v) => {
              const badgeClass =
                v.status === "live_snapshot"
                  ? "of-badge-profit"
                  : v.status === "demo_snapshot"
                    ? "of-badge-demo"
                    : v.status === "auth_required"
                      ? "of-badge-warn"
                      : "of-badge-neutral";
              const label =
                v.status === "live_snapshot"
                  ? "Live"
                  : v.status === "demo_snapshot"
                    ? "Demo"
                    : v.status === "auth_required"
                      ? "Auth/BYOK"
                      : "Offline";
              return (
                <span
                  key={v.venueId}
                  title={v.note}
                  className={`of-badge ${badgeClass}`}
                >
                  {v.venueName} · {label}
                  {v.latencyMs ? ` (${v.latencyMs}ms)` : ""}
                </span>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 1. Super-Replication Locks */}
      <div className="space-y-3">
        <h3 className="text-base md:text-lg font-semibold m-0">
          Super-Replication Locks: Spread + Prediction Market NO ({locks.length})
        </h3>
        {locks.length === 0 ? (
          <div className="of-surface rounded-2xl p-5 text-sm" style={{ color: "var(--text-secondary)" }}>
            No locks clear the current fee and compatibility threshold. Switch to <strong>Maker (Limit · 0%)</strong> or relax the rule-match filter to inspect quasi-arbitrage pairs.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {locks.slice(0, 4).map((lock) => {
              const econ = execMode === "taker" ? lock.economics.taker : lock.economics.maker;
              const isExpanded = expandedId === lock.id;
              const compatClass =
                lock.compatibility.score >= 85 ? "of-badge-profit" : "of-badge-warn";

              return (
                <article
                  key={lock.id}
                  className="of-surface rounded-2xl p-5 flex flex-col justify-between gap-4"
                  style={{
                    borderColor: econ.isProfitable
                      ? "var(--signal-profit)"
                      : "var(--border-subtle)",
                  }}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="of-badge of-badge-profit">
                          Lock + Middle Jackpot
                        </span>
                        <span className={`of-badge ${compatClass}`}>
                          Rule Match: {lock.compatibility.score}%
                        </span>
                        {lock.isTailReversionWindow ? (
                          <span className="of-badge of-badge-warn">
                            ~30m Tail Window
                          </span>
                        ) : null}
                      </div>
                      {lock.pmDataStatus !== "live_snapshot" || lock.optionDataStatus !== "live" ? (
                        <span className="of-badge of-badge-demo">DEMO SNAPSHOT</span>
                      ) : (
                        <span className="of-badge of-badge-profit">Live</span>
                      )}
                    </div>

                    <h4 className="text-base font-semibold m-0">{lock.title}</h4>

                    <div className="flex flex-wrap gap-2 text-xs">
                      <span
                        className="of-badge of-badge-neutral of-num text-left"
                        style={{ whiteSpace: "normal" }}
                      >
                        Leg 1: {lock.optionVenueName}{" "}
                        {lock.kind === "bearish_put_spread_pm_no" ? "Put" : "Call"} Spread $
                        {lock.upperStrike}/${lock.lowerStrike} ·{" "}
                        {(
                          (execMode === "taker"
                            ? lock.spreadAllInPerDollarTaker
                            : lock.spreadAllInPerDollarMaker) * 100
                        ).toFixed(1)}
                        ¢
                      </span>
                      <span
                        className="of-badge of-badge-neutral of-num text-left"
                        style={{ whiteSpace: "normal" }}
                      >
                        Leg 2: {lock.pmVenueName} NO · {(lock.pmNoPrice * 100).toFixed(1)}¢
                      </span>
                    </div>

                    <div
                      className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl of-num"
                      style={{
                        background: "var(--bg-surface-elevated)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Floor Return
                        </div>
                        <div
                          className="text-base font-semibold mt-0.5"
                          style={{
                            color: econ.isProfitable
                              ? "var(--signal-profit)"
                              : "var(--signal-loss)",
                          }}
                        >
                          {econ.isProfitable ? "↗ " : "↘ "}
                          {formatSignedPct(econ.guaranteedMinProfitPct, 2)}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Excess APY {formatSignedPct(econ.excessApyPct, 1)}
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Middle Jackpot
                        </div>
                        <div
                          className="text-base font-semibold mt-0.5"
                          style={{ color: "var(--signal-warn)" }}
                        >
                          ↗ {formatSignedPct(econ.goldenMiddleJackpotRoiPct, 1)}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          ${lock.lowerStrike}–${lock.upperStrike}
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Capital / Lock Cost
                        </div>
                        <div className="text-base font-semibold mt-0.5">
                          {formatUsd(lock.requiredCapitalUsd, 0)}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {(econ.lockCost * 100).toFixed(2)}¢ / $1
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Buffer to BE
                        </div>
                        <div className="text-base font-semibold mt-0.5">
                          {((1 - econ.lockCost) * 100).toFixed(1)}¢
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          by {formatDateEn(lock.expiryDate)}
                        </div>
                      </div>
                    </div>

                    {lock.compatibility.status === "QUASI_ARBITRAGE" ? (
                      <div
                        className="rounded-xl p-2.5 text-xs"
                        style={{
                          background: "var(--signal-warn-soft)",
                          color: "var(--signal-warn)",
                        }}
                      >
                        {lock.compatibility.headline}
                      </div>
                    ) : null}

                    <div>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : lock.id)}
                        className="text-xs bg-transparent border-0 p-0 cursor-pointer underline"
                        style={{ color: "var(--accent-primary)" }}
                      >
                        {isExpanded
                          ? "Hide execution order & fee math"
                          : "Legging order & Taker vs Maker breakdown"}
                      </button>
                      {isExpanded ? (
                        <div
                          className="mt-2 p-3 rounded-xl text-xs space-y-1.5"
                          style={{
                            background: "var(--bg-surface-elevated)",
                            border: "1px solid var(--border-subtle)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          <div>
                            <strong style={{ color: "var(--text-primary)" }}>Execution order:</strong>{" "}
                            {lock.leggingOrder}
                          </div>
                          <div>
                            <strong style={{ color: "var(--text-primary)" }}>
                              Taker vs Maker:
                            </strong>{" "}
                            Taker = {(lock.economics.taker.lockCost * 100).toFixed(2)}¢ (
                            {formatSignedPct(lock.economics.taker.guaranteedMinProfitPct, 2)}), Maker ={" "}
                            {(lock.economics.maker.lockCost * 100).toFixed(2)}¢ (
                            {formatSignedPct(lock.economics.maker.guaranteedMinProfitPct, 2)}).
                          </div>
                          {proMode ? (
                            <div className="of-mono text-[11px]">
                              Q_BL(close)={(lock.fairEuropeanProb * 100).toFixed(2)}% · PM_YES=
                              {(lock.pmYesPrice * 100).toFixed(2)}¢ · Δt=
                              {lock.compatibility.expiryDiffHours.toFixed(1)}h
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setInspectedLock(lock)}
                      className="of-btn text-xs"
                    >
                      Inspect Payoff Zones
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectLockInAgent(lock)}
                      className="of-btn of-btn-primary text-xs"
                    >
                      Open in Ticket Drawer
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Three-Leg Volatility Shield + Dutch Books + Tail Signals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="of-surface rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="of-badge of-badge-neutral">3-Leg Volatility Shield</span>
            {shields[0]?.hasPositiveEv ? (
              <span className="of-badge of-badge-profit">+EV Range Edge</span>
            ) : (
              <span className="of-badge of-badge-neutral">$0 Flat Profile</span>
            )}
          </div>
          {shields[0] ? (
            <>
              <h3 className="text-base font-semibold m-0">
                Long Put ${shields[0].putStrike} + Long Call ${shields[0].callStrike} +{" "}
                {shields[0].pmVenueName} Range
              </h3>
              <p className="text-xs m-0" style={{ color: "var(--text-secondary)" }}>
                {shields[0].verdict}
              </p>
              <div
                className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl of-num text-xs"
                style={{
                  background: "var(--bg-surface-elevated)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Strangle Cost</div>
                  <strong className="text-sm">{formatUsd(shields[0].strangleCostUsd, 2)}</strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Range Shares (N)</div>
                  <strong className="text-sm">{shields[0].rangeSharesN.toFixed(0)}</strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Flat Expiry P&amp;L</div>
                  <strong className="text-sm" style={{ color: "var(--signal-profit)" }}>
                    {formatUsd(shields[0].flatNetProfitUsd, 0)} (covered)
                  </strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Breakout BE</div>
                  <strong className="text-sm">
                    ${Math.round(shields[0].breakoutLowerUsd)} / $
                    {Math.round(shields[0].breakoutUpperUsd)}
                  </strong>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
              No matching range contract listed for this asset right now.
            </p>
          )}
        </div>

        <div className="of-surface rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="of-badge of-badge-neutral">
              Cross-Venue Dutch Books &amp; Tail Skews
            </span>
            <span className="text-xs of-num" style={{ color: "var(--text-muted)" }}>
              {dutchBooks.length} books · {tailSignals.length} tails
            </span>
          </div>

          {dutchBooks.slice(0, 2).map((db) => {
            const cost = execMode === "taker" ? db.takerTotalCost : db.makerTotalCost;
            const profit = execMode === "taker" ? db.takerNetProfitPct : db.makerNetProfitPct;
            const apy = execMode === "taker" ? db.takerExcessApyPct : db.makerExcessApyPct;
            return (
              <div
                key={db.id}
                className="of-surface-elevated rounded-xl p-3.5 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <strong>
                    {db.yesVenueName} YES ({(db.yesAsk * 100).toFixed(1)}¢) + {db.noVenueName} NO (
                    {(db.noAsk * 100).toFixed(1)}¢)
                  </strong>
                  <span
                    className={`of-badge ${profit > 0 ? "of-badge-profit" : "of-badge-loss"}`}
                  >
                    {profit > 0 ? "↗ " : "↘ "}
                    {formatSignedPct(profit, 2)} · APY {formatSignedPct(apy, 0)}
                  </span>
                </div>
                <div style={{ color: "var(--text-secondary)" }}>
                  Total ({execMode}): {(cost * 100).toFixed(2)}¢ · Match{" "}
                  {db.compatibility.score}% · {db.leggingOrder}
                </div>
              </div>
            );
          })}

          {tailSignals.slice(0, 2).map((sig) => (
            <div
              key={sig.id}
              className="of-surface-elevated rounded-xl p-3.5 text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="of-badge of-badge-warn">{sig.tag}</span>
                <span className="of-num font-semibold">
                  Quarter-Kelly: {sig.kelly.quarterKellyPct.toFixed(1)}% (
                  {formatUsd(sig.kelly.recommendedStakeUsd, 0)})
                </span>
              </div>
              <div style={{ color: "var(--text-primary)" }}>
                <strong>{sig.pmVenueName}:</strong> binary trades at{" "}
                <span className="of-num">{sig.pmYesPricePct.toFixed(1)}%</span> vs options{" "}
                <span className="of-num">{sig.fairOptionProbPct.toFixed(1)}%</span> (
                {sig.overpricingRatio.toFixed(1)}× markup).
              </div>
            </div>
          ))}

          {monotonicity.slice(0, 1).map((m) => (
            <div
              key={m.id}
              className="rounded-xl p-3 text-xs"
              style={{
                background: "var(--signal-profit-soft)",
                color: "var(--signal-profit)",
              }}
            >
              <strong>Monotonicity break (+{m.edgeCents.toFixed(1)}¢):</strong> {m.description}
            </div>
          ))}
        </div>
      </div>

      {/* Combined Multi-Leg Payoff Modal */}
      {inspectedLock ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Combined lock payoff zones"
        >
          <button
            type="button"
            aria-label="Close payoff breakdown"
            onClick={() => setInspectedLock(null)}
            className="fixed inset-0 border-0 rounded-none cursor-pointer"
            style={{ background: "oklch(0.05 0.01 255 / 0.65)", borderRadius: 0 }}
          />
          <div
            className="of-modal-panel relative z-10 w-full max-w-xl of-surface rounded-2xl p-6 space-y-4"
            style={{ boxShadow: "var(--shadow-soft)" }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="of-badge of-badge-profit mb-1.5">
                  Combined Leg Payoff · {execMode.toUpperCase()}
                </span>
                <h3 className="text-lg font-semibold m-0">{inspectedLock.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedLock(null)}
                className="of-btn px-3"
                aria-label="Close modal"
              >
                Close
              </button>
            </div>

            <div className="space-y-2 text-sm of-num">
              <div className="of-surface-elevated rounded-xl p-3 flex justify-between">
                <span>Spot ≤ ${inspectedLock.lowerStrike} (option spread pays $1)</span>
                <strong style={{ color: "var(--signal-profit)" }}>
                  ↗{" "}
                  {formatSignedPct(
                    (execMode === "taker"
                      ? inspectedLock.economics.taker
                      : inspectedLock.economics.maker
                    ).guaranteedMinProfitPct,
                    2,
                  )}
                </strong>
              </div>
              <div
                className="rounded-xl p-3 flex justify-between"
                style={{
                  background: "var(--signal-warn-soft)",
                  border: "1px solid var(--signal-warn)",
                }}
              >
                <span>
                  Middle zone (${inspectedLock.lowerStrike} &lt; S &lt; ${inspectedLock.upperStrike}) — both legs pay
                </span>
                <strong style={{ color: "var(--signal-warn)" }}>
                  ↗ up to{" "}
                  {formatSignedPct(
                    (execMode === "taker"
                      ? inspectedLock.economics.taker
                      : inspectedLock.economics.maker
                    ).goldenMiddleJackpotRoiPct,
                    1,
                  )}
                </strong>
              </div>
              <div className="of-surface-elevated rounded-xl p-3 flex justify-between">
                <span>Spot ≥ ${inspectedLock.upperStrike} (prediction market NO pays $1)</span>
                <strong style={{ color: "var(--signal-profit)" }}>
                  ↗{" "}
                  {formatSignedPct(
                    (execMode === "taker"
                      ? inspectedLock.economics.taker
                      : inspectedLock.economics.maker
                    ).guaranteedMinProfitPct,
                    2,
                  )}
                </strong>
              </div>
            </div>

            <p className="text-xs m-0" style={{ color: "var(--text-secondary)" }}>
              {inspectedLock.leggingOrder}
            </p>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInspectedLock(null)}
                className="of-btn text-xs"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosen = inspectedLock;
                  setInspectedLock(null);
                  onInspectLockInAgent(chosen);
                }}
                className="of-btn of-btn-primary text-xs"
              >
                Open in Paper Sandbox
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
