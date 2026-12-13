"use client";

import { useEffect, useMemo, useState } from "react";
import type { ContractValuation } from "@/packages/quant-engine";
import { evaluateRiskEngineGate } from "@/lib/execution/risk-engine";
import type {
  AgentSessionPolicy,
  PaperOrderFill,
  TradeTicketRequest,
} from "@/lib/execution/types";
import { formatDateEn, formatSignedPct, formatUsd } from "./format";

interface TradeTicketDrawerProps {
  valuation: ContractValuation | null;
  policy: AgentSessionPolicy;
  feedStale?: boolean;
  onClose: () => void;
  onPaperFill: (fill: PaperOrderFill) => void;
}

export function TradeTicketDrawer({
  valuation,
  policy,
  feedStale = false,
  onClose,
  onPaperFill,
}: TradeTicketDrawerProps) {
  const [manuallyApproved, setManuallyApproved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneFill, setDoneFill] = useState<PaperOrderFill | null>(null);

  useEffect(() => {
    if (!valuation) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [valuation, onClose]);

  const ticket: TradeTicketRequest | null = useMemo(() => {
    if (!valuation) return null;
    return {
      venueId: valuation.contract.venueId,
      venueName: valuation.contract.venueName,
      venueType: valuation.contract.venueType,
      symbol: valuation.contract.symbol,
      asset: valuation.contract.asset,
      optionType: valuation.contract.optionType,
      side: "buy",
      strike: valuation.contract.strike,
      expiryDate: valuation.contract.expiryDate,
      spendUsd: Number(valuation.execution.totalSpentUsd.toFixed(2)),
      estimatedContracts: Number(valuation.execution.filledContracts.toFixed(4)),
      allInPriceUsd: Number(valuation.execution.allInPricePerContractUsd.toFixed(4)),
      estimatedFeeUsd: Number(valuation.execution.totalFeeUsd.toFixed(4)),
      slippagePct: Number(valuation.execution.slippagePct.toFixed(3)),
      manuallyApproved,
    };
  }, [valuation, manuallyApproved]);

  const liveRisk = useMemo(() => {
    if (!ticket) return null;
    return evaluateRiskEngineGate(ticket, policy);
  }, [ticket, policy]);

  if (!valuation || !ticket || !liveRisk) return null;

  const handleSubmit = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/sandbox/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticket,
          policy: {
            killSwitchActive: policy.killSwitchActive,
            requireManualApproval: policy.requireManualApproval,
            maxTradeUsd: policy.maxTradeUsd,
            dailyCapUsd: policy.dailyCapUsd,
            dailySpentUsd: policy.dailySpentUsd,
            maxSlippagePct: policy.maxSlippagePct,
            venueWhitelist: policy.venueWhitelist,
            validUntil: policy.validUntil,
          },
        }),
      });
      const data = (await res.json()) as {
        risk?: { blockReasons?: string[] };
        fill?: PaperOrderFill | null;
        error?: string;
      };
      if (!res.ok || !data.fill) {
        setErrorMsg(
          data.risk?.blockReasons?.join(" ") || data.error || "Order rejected by risk policy.",
        );
      } else {
        setDoneFill(data.fill);
        onPaperFill(data.fill);
      }
    } catch {
      setErrorMsg("Network error while simulating order. Retry in a moment.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trade-ticket-title"
    >
      <button
        type="button"
        aria-label="Close order ticket drawer"
        onClick={onClose}
        className="fixed inset-0 border-0 rounded-none cursor-pointer"
        style={{ background: "oklch(0.05 0.01 255 / 0.62)", borderRadius: 0 }}
      />

      <aside
        className="of-modal-panel relative z-10 w-full max-w-lg h-full overflow-y-auto p-5 md:p-6 flex flex-col justify-between gap-5"
        style={{
          background: "var(--bg-surface)",
          borderLeft: "1px solid var(--border-strong)",
          boxShadow: "var(--shadow-drawer)",
        }}
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="of-badge of-badge-neutral mb-2">
                Trade Ticket · Paper Sandbox (Phase 1)
              </span>
              <h2 id="trade-ticket-title" className="text-xl font-semibold m-0">
                Order Preview
              </h2>
              <p className="text-xs m-0 mt-1 of-mono" style={{ color: "var(--text-muted)" }}>
                {valuation.contract.symbol} · {valuation.contract.venueName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="of-btn px-3"
              aria-label="Close"
            >
              Close
            </button>
          </div>

          <div
            className="rounded-2xl p-4 space-y-2.5 text-sm of-num"
            style={{
              background: "var(--bg-surface-elevated)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div className="flex justify-between">
              <span style={{ color: "var(--text-secondary)" }}>Contract</span>
              <strong>
                {valuation.contract.optionType === "put" ? "Put" : "Call"}{" "}
                {formatUsd(valuation.contract.strike, 0)} ·{" "}
                {formatDateEn(valuation.contract.expiryDate)}
              </strong>
            </div>
            <div className="flex justify-between">
              <span style={{ color: "var(--text-secondary)" }}>Settlement</span>
              <strong>
                {valuation.contract.settlementCurrency} (
                {valuation.contract.settlementType === "inverse" ? "Inverse" : "Linear"})
              </strong>
            </div>
            <div className="flex justify-between">
              <span style={{ color: "var(--text-secondary)" }}>L2 Fill Size</span>
              <strong>
                {valuation.execution.filledContracts.toFixed(4)} {valuation.contract.asset}
              </strong>
            </div>
            <div className="flex justify-between">
              <span style={{ color: "var(--text-secondary)" }}>All-In / 1 Option</span>
              <strong>{formatUsd(valuation.execution.allInPricePerContractUsd, 2)}</strong>
            </div>
            <div className="flex justify-between">
              <span style={{ color: "var(--text-secondary)" }}>Fee + Slippage</span>
              <strong>
                {formatUsd(valuation.execution.totalFeeUsd, 2)} ·{" "}
                {valuation.execution.slippagePct.toFixed(2)}%
              </strong>
            </div>
            <div
              className="flex justify-between pt-2.5"
              style={{ borderTop: "1px solid var(--border-subtle)" }}
            >
              <span className="font-semibold">Max Loss</span>
              <strong style={{ color: "var(--signal-loss)" }}>
                {formatUsd(valuation.execution.totalSpentUsd, 2)} (capped at entry)
              </strong>
            </div>
            <div className="flex justify-between">
              <span style={{ color: "var(--text-secondary)" }}>Payout at Target</span>
              <strong
                style={{
                  color:
                    valuation.settlement.usdNetProfit >= 0
                      ? "var(--signal-profit)"
                      : "var(--signal-loss)",
                }}
              >
                {formatUsd(valuation.settlement.usdNetPayout, 0)} (
                {formatSignedPct(valuation.settlement.usdRoiPct, 1)})
              </strong>
            </div>
          </div>

          {valuation.settlement.inverseWarning ? (
            <div
              className="rounded-xl p-3 text-xs"
              style={{
                background: "var(--signal-warn-soft)",
                border: "1px solid var(--signal-warn)",
                color: "var(--signal-warn)",
              }}
            >
              {valuation.settlement.inverseWarning}
            </div>
          ) : null}

          <div className="space-y-2">
            <h3 className="text-sm font-semibold m-0">
              Policy Checklist (RiskEngineGate)
            </h3>
            <ul className="list-none p-0 m-0 space-y-1.5">
              {liveRisk.checks.map((chk) => (
                <li
                  key={chk.rule}
                  className="rounded-xl p-2.5 text-xs flex items-start gap-2"
                  style={{
                    background: "var(--bg-surface-elevated)",
                    border: `1px solid ${
                      chk.passed ? "var(--border-subtle)" : "var(--signal-loss)"
                    }`,
                  }}
                >
                  <span
                    style={{
                      color: chk.passed ? "var(--signal-profit)" : "var(--signal-loss)",
                      fontWeight: 700,
                    }}
                  >
                    {chk.passed ? "PASS" : "FAIL"}
                  </span>
                  <div>
                    <strong className="block">{chk.rule}</strong>
                    <span style={{ color: "var(--text-secondary)" }}>{chk.detail}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {policy.requireManualApproval && !doneFill ? (
            <label
              className="flex items-start gap-3 p-3.5 rounded-xl cursor-pointer text-xs"
              style={{
                background: "var(--accent-soft)",
                border: "1px solid var(--accent-primary)",
              }}
            >
              <input
                type="checkbox"
                checked={manuallyApproved}
                onChange={(e) => setManuallyApproved(e.target.checked)}
                className="mt-0.5 w-4 h-4 shrink-0"
              />
              <span>
                <strong>Manual confirmation:</strong> confirm simulating a paper buy of{" "}
                {valuation.contract.symbol} for{" "}
                {formatUsd(valuation.execution.totalSpentUsd, 2)} (no live funds spent).
              </span>
            </label>
          ) : null}

          {errorMsg ? (
            <div
              role="alert"
              className="rounded-xl p-3 text-xs"
              style={{
                background: "var(--signal-loss-soft)",
                border: "1px solid var(--signal-loss)",
                color: "var(--signal-loss)",
              }}
            >
              {errorMsg}
            </div>
          ) : null}

          {doneFill ? (
            <div
              role="status"
              className="rounded-xl p-3.5 text-xs space-y-1"
              style={{
                background: "var(--signal-profit-soft)",
                border: "1px solid var(--signal-profit)",
                color: "var(--signal-profit)",
              }}
            >
              <strong>Simulation completed (ID: {doneFill.fillId})</strong>
              <div>{doneFill.simulationNote}</div>
            </div>
          ) : null}
        </div>

        <div
          className="pt-4 flex flex-col gap-2"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          {!doneFill ? (
            <button
              type="button"
              data-testid="order-submit-btn"
              onClick={handleSubmit}
              disabled={submitting || !liveRisk.allowed || feedStale}
              className="of-btn of-btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {feedStale
                ? "Locked: Stale WS Orderbook (>2s)"
                : submitting
                  ? "Simulating…"
                  : liveRisk.allowed
                    ? "Execute Paper Trade"
                    : liveRisk.status === "requires_manual_approval"
                      ? "Check Manual Confirmation Above"
                      : "Blocked by Risk Policy"}
            </button>
          ) : (
            <button type="button" onClick={onClose} className="of-btn of-btn-primary w-full">
              Done · Back to Overview
            </button>
          )}
          {valuation.contract.venueUrl ? (
            <a
              href={valuation.contract.venueUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="of-btn w-full text-xs"
            >
              Open {valuation.contract.venueName} Directly ↗
            </a>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
