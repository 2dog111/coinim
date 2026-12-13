"use client";

import { useState } from "react";
import type {
  DmsVenueState,
  GraduationGateReport,
  OutageVenueHealth,
  SagaExecutionOutcome,
} from "@/packages/execution-engine";
import type {
  GammaScalpingStatus,
  OptimalStoppingDecision,
  PerpDeltaHedgeComparison,
} from "@/packages/lifecycle-engine";
import { formatSignedPct, formatSignedUsd, formatUsd } from "./format";

export interface LifecyclePositionItem {
  id: string;
  mode: "SHADOW" | "LIVE";
  title: string;
  venueSummary: string;
  mtmPnlUsd: number;
  mtmPnlPct: number;
  optimalStopping: OptimalStoppingDecision | null;
  pinRiskAlert: boolean;
  pinRiskLabel: string;
  pinRiskMessage?: string | null;
  perpLock: PerpDeltaHedgeComparison | null;
}

export interface LifecycleOpsSnapshot {
  dmsStates: DmsVenueState[];
  outageHealth: OutageVenueHealth;
  graduation: GraduationGateReport;
  positions: LifecyclePositionItem[];
  gammaScalp: GammaScalpingStatus;
  sampleSaga: SagaExecutionOutcome;
}

interface LifecycleAgentOpsProps {
  data: LifecycleOpsSnapshot;
  killSwitchActive: boolean;
  onToggleKillSwitch: () => void;
  gexRegimeLabel: string;
}

interface ElicitationModalState {
  title: string;
  summary: string;
  maxLossUsd: number;
  feesUsd: number;
  pinRisk: string;
  decision: "pending" | "accept" | "decline" | "cancel";
}

export function LifecycleAgentOps({
  data,
  killSwitchActive,
  onToggleKillSwitch,
  gexRegimeLabel,
}: LifecycleAgentOpsProps) {
  const [tab, setTab] = useState<"positions" | "audit_mcp">("positions");
  const [dmsArmedMap, setDmsArmedMap] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(data.dmsStates.map((d) => [d.venue, d.armed])),
  );
  const [elicitation, setElicitation] = useState<ElicitationModalState | null>(null);
  const [elicitationLog, setElicitationLog] = useState<
    Array<{ at: string; title: string; action: string }>
  >([]);
  const [agentQuery, setAgentQuery] = useState(
    "Эфириум просядет до 900 за 80 дней, бюджет $500 — как лучше войти и набрать позицию?",
  );
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentAnswerMd, setAgentAnswerMd] = useState<string | null>(null);

  const runAdvisorDemo = async () => {
    setAgentLoading(true);
    try {
      const res = await fetch("/api/agent/advise", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: agentQuery }),
      });
      if (!res.ok) {
        setAgentAnswerMd("Требуется операторский токен OPTIFLOW_OPERATOR_KEY.");
        return;
      }
      const json = (await res.json()) as { markdownSummary?: string };
      setAgentAnswerMd(json.markdownSummary ?? "Готово.");
    } catch {
      setAgentAnswerMd("Ошибка связи с /api/agent/advise.");
    } finally {
      setAgentLoading(false);
    }
  };

  const openElicitation = (pos: LifecyclePositionItem, actionLabel: string) => {
    setElicitation({
      title: actionLabel,
      summary: `${pos.title} (${pos.venueSummary})`,
      maxLossUsd: pos.perpLock ? pos.perpLock.perpSyntheticLockCostUsd : 25,
      feesUsd: pos.perpLock ? pos.perpLock.perpSyntheticLockCostUsd : 4.2,
      pinRisk: pos.pinRiskAlert ? "PIN RISK ALERT" : pos.pinRiskLabel,
      decision: "pending",
    });
  };

  const handleElicitationDecision = (decision: "accept" | "decline" | "cancel") => {
    if (!elicitation) return;
    setElicitation({ ...elicitation, decision });
    setElicitationLog((prev) => [
      {
        at: new Date().toISOString().slice(11, 19),
        title: elicitation.title,
        action: decision,
      },
      ...prev,
    ]);
  };

  return (
    <section id="lifecycle" className="scroll-mt-24 space-y-5" aria-labelledby="zone5-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p
            className="text-xs font-semibold uppercase tracking-wider m-0"
            style={{ color: "var(--accent-primary)" }}
          >
            Зона 5 · Post-Trade Lifecycle, MCP 2026-07-28 &amp; Боевой контур выживания
          </p>
          <h2 id="zone5-heading" className="text-2xl md:text-3xl font-semibold m-0 mt-1">
            Мои позиции и Жизненный цикл (Lifecycle &amp; Agent Ops)
          </h2>
          <p className="text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
            Управление открытыми позициями (Optimal Stopping по APY, Pin Risk, Perp Delta-Hedge), пульт Dead Man&apos;s Switch и закрытый API/MCP-контур для твоих ИИ-агентов (DRY_RUN=true).
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleKillSwitch}
          className={`of-btn ${
            killSwitchActive ? "of-btn-danger-active" : "of-btn-danger"
          }`}
          aria-pressed={killSwitchActive}
        >
          {killSwitchActive
            ? "■ KILL-SWITCH АКТИВЕН (Разморозить)"
            : "■ ЭКСТРЕННАЯ ОСТАНОВКА (KILL-SWITCH)"}
        </button>
      </div>

      {/* Unified Survival Health Dashboard */}
      <div className="of-surface rounded-2xl p-4 md:p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="of-surface-elevated rounded-xl p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <strong style={{ color: "var(--text-secondary)" }}>Dead Man&apos;s Switch</strong>
              <span className="of-badge of-badge-profit">Обязателен для Maker</span>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {data.dmsStates.map((d) => {
                const armed = Boolean(dmsArmedMap[d.venue]);
                return (
                  <button
                    key={d.venue}
                    type="button"
                    title={d.warning ?? d.endpointNote}
                    onClick={() =>
                      setDmsArmedMap((prev) => ({ ...prev, [d.venue]: !prev[d.venue] }))
                    }
                    className={`of-badge cursor-pointer ${
                      armed ? "of-badge-profit" : "of-badge-neutral"
                    }`}
                  >
                    {d.venue}: {armed ? "Armed" : "Off"}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="of-surface-elevated rounded-xl p-3.5 space-y-1">
            <div className="flex items-center justify-between">
              <strong style={{ color: "var(--text-secondary)" }}>Post-Outage Guard</strong>
              <span
                className={`of-badge ${
                  data.outageHealth.status === "HEALTHY"
                    ? "of-badge-profit"
                    : "of-badge-loss"
                }`}
              >
                {data.outageHealth.status === "HEALTHY" ? "● Healthy" : "⊘ Blocked"}
              </span>
            </div>
            <p className="m-0 text-xs" style={{ color: "var(--text-primary)" }}>
              {data.outageHealth.reason}
            </p>
          </div>

          <div className="of-surface-elevated rounded-xl p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <strong style={{ color: "var(--text-secondary)" }}>Shadow-to-Live Gate</strong>
              <span className="of-badge of-badge-warn of-num">
                {data.graduation.progressPct}% до Auto
              </span>
            </div>
            <div className="font-semibold text-xs">{data.graduation.levelLabel}</div>
            <div
              className="w-full h-1.5 rounded-full overflow-hidden"
              style={{ background: "var(--bg-canvas)" }}
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${data.graduation.progressPct}%`,
                  background: "var(--accent-primary)",
                }}
              />
            </div>
          </div>
        </div>

        {/* Sub-Navigation Tabs */}
        <div
          className="inline-flex p-1 rounded-xl"
          role="tablist"
          style={{
            background: "var(--bg-surface-elevated)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "positions"}
            onClick={() => setTab("positions")}
            className="of-touch px-4 py-2 rounded-lg text-xs md:text-sm font-semibold border-0 cursor-pointer"
            style={{
              background: tab === "positions" ? "var(--accent-primary)" : "transparent",
              color: tab === "positions" ? "var(--accent-primary-ink)" : "var(--text-secondary)",
            }}
          >
            Активные позиции ({data.positions.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "audit_mcp"}
            onClick={() => setTab("audit_mcp")}
            className="of-touch px-4 py-2 rounded-lg text-xs md:text-sm font-semibold border-0 cursor-pointer"
            style={{
              background: tab === "audit_mcp" ? "var(--accent-primary)" : "transparent",
              color: tab === "audit_mcp" ? "var(--accent-primary-ink)" : "var(--text-secondary)",
            }}
          >
            Аудит Саги, MCP 2026-07-28 и API Агентов
          </button>
        </div>
      </div>

      {tab === "positions" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {data.positions.map((pos) => (
            <article
              key={pos.id}
              className="of-surface rounded-2xl p-5 flex flex-col justify-between gap-4"
              style={{
                borderColor: pos.pinRiskAlert
                  ? "var(--signal-loss)"
                  : pos.optimalStopping?.action === "TAKE_PROFIT_EARLY"
                    ? "var(--signal-profit)"
                    : "var(--border-subtle)",
              }}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    className={`of-badge ${
                      pos.mode === "LIVE" ? "of-badge-profit" : "of-badge-demo"
                    }`}
                  >
                    {pos.mode === "LIVE" ? "● LIVE ПОЗИЦИЯ" : "⚑ SHADOW MODE"}
                  </span>
                  {pos.pinRiskAlert ? (
                    <span className="of-badge of-badge-loss">▲ PIN RISK ALERT</span>
                  ) : null}
                </div>

                <div>
                  <h3 className="text-base font-semibold m-0">{pos.title}</h3>
                  <p className="text-xs m-0 mt-0.5" style={{ color: "var(--text-muted)" }}>
                    {pos.venueSummary}
                  </p>
                </div>

                {/* 4 Key Metrics */}
                <div
                  className="grid grid-cols-2 gap-2.5 p-3 rounded-xl of-num text-xs"
                  style={{
                    background: "var(--bg-surface-elevated)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <div>
                    <div style={{ color: "var(--text-muted)" }}>Текущий P&amp;L (MTM)</div>
                    <strong
                      className="text-sm block mt-0.5"
                      style={{ color: "var(--signal-profit)" }}
                    >
                      ↗ {formatSignedUsd(pos.mtmPnlUsd, 1)} ({formatSignedPct(pos.mtmPnlPct, 1)})
                    </strong>
                  </div>
                  <div>
                    <div style={{ color: "var(--text-muted)" }}>Захвачено прибыли</div>
                    <strong className="text-sm block mt-0.5">
                      {pos.optimalStopping
                        ? `${pos.optimalStopping.profitCapturedPct.toFixed(1)}%`
                        : "Активна"}
                    </strong>
                  </div>
                  <div>
                    <div style={{ color: "var(--text-muted)" }}>APY сейчас vs ждать</div>
                    <strong className="text-sm block mt-0.5">
                      {pos.optimalStopping
                        ? `${pos.optimalStopping.realizedApyPct.toFixed(1)}% vs ${pos.optimalStopping.marginalRemainingApyPct.toFixed(1)}%`
                        : pos.perpLock
                          ? `Экон. ${pos.perpLock.savingsPct.toFixed(0)}%`
                          : "—"}
                    </strong>
                  </div>
                  <div>
                    <div style={{ color: "var(--text-muted)" }}>Уровень Pin Risk</div>
                    <strong
                      className="text-sm block mt-0.5"
                      style={{
                        color: pos.pinRiskAlert ? "var(--signal-loss)" : "var(--text-primary)",
                      }}
                    >
                      {pos.pinRiskLabel}
                    </strong>
                  </div>
                </div>

                {pos.optimalStopping ? (
                  <p className="text-xs m-0" style={{ color: "var(--text-secondary)" }}>
                    {pos.optimalStopping.explanationRu}
                  </p>
                ) : null}
                {pos.pinRiskMessage ? (
                  <p
                    className="text-xs m-0 p-2.5 rounded-xl"
                    style={{
                      background: "var(--signal-loss-soft)",
                      color: "var(--signal-loss)",
                    }}
                  >
                    {pos.pinRiskMessage}
                  </p>
                ) : null}
                {pos.perpLock ? (
                  <p className="text-xs m-0" style={{ color: "var(--text-secondary)" }}>
                    {pos.perpLock.explanationRu}
                  </p>
                ) : null}
              </div>

              {/* Contextual Smart Action Button -> triggers MCP Elicitation HITL Modal */}
              <button
                type="button"
                onClick={() =>
                  openElicitation(
                    pos,
                    pos.optimalStopping?.action === "TAKE_PROFIT_EARLY"
                      ? `Зафиксировать прибыль сейчас (${pos.optimalStopping.realizedApyPct.toFixed(1)}% APY)`
                      : pos.pinRiskAlert
                        ? "Снять Pin Risk (закрыть или захеджировать)"
                        : pos.perpLock
                          ? `Запереть прибыль через Perp (−${pos.perpLock.savingsPct.toFixed(0)}% к расходам)`
                          : "Проверить позицию",
                  )
                }
                className={`of-btn w-full text-xs ${
                  pos.pinRiskAlert ? "of-btn-danger" : "of-btn-primary"
                }`}
              >
                {pos.optimalStopping?.action === "TAKE_PROFIT_EARLY"
                  ? `Зафиксировать прибыль сейчас (${pos.optimalStopping.realizedApyPct.toFixed(1)}% APY)`
                  : pos.pinRiskAlert
                    ? "Снять Pin Risk сейчас"
                    : pos.perpLock
                      ? `Запереть прибыль через Perp (−${pos.perpLock.savingsPct.toFixed(0)}% к расходам)`
                      : "Управлять позицией"}
              </button>
            </article>
          ))}
        </div>
      ) : (
        /* Audit Saga, Shadow Graduation & Private AI-Agent / MCP Quick-Connect */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Two-Phase Saga Audit Ribbon + Shadow Graduation Gate */}
          <div className="of-surface rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold m-0">
              Лента Two-Phase Execution Saga ({data.sampleSaga.finalState})
            </h3>
            <ol className="list-none p-0 m-0 space-y-2 text-xs">
              {data.sampleSaga.auditLog.map((ev, i) => (
                <li
                  key={`${ev.to}-${i}`}
                  className="of-surface-elevated rounded-xl p-2.5 flex items-start justify-between gap-2"
                >
                  <div>
                    <span className="of-mono font-semibold" style={{ color: "var(--accent-primary)" }}>
                      {ev.from} → {ev.to}
                    </span>
                    <div className="mt-0.5" style={{ color: "var(--text-secondary)" }}>
                      {ev.note}
                    </div>
                  </div>
                  <span className="of-mono shrink-0" style={{ color: "var(--text-muted)" }}>
                    {ev.at.slice(11, 19)}
                  </span>
                </li>
              ))}
            </ol>

            <div className="pt-3 space-y-2" style={{ borderTop: "1px solid var(--border-subtle)" }}>
              <h4 className="text-sm font-semibold m-0">
                Критерии допуска Shadow-to-Live (Уровень 3 Auto)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {data.graduation.criteria.map((c) => (
                  <div
                    key={c.label}
                    className="of-surface-elevated rounded-xl p-2.5 flex items-center justify-between gap-2"
                  >
                    <span>
                      <strong
                        style={{
                          color: c.passed ? "var(--signal-profit)" : "var(--signal-warn)",
                        }}
                      >
                        {c.passed ? "✓ " : "○ "}
                      </strong>
                      {c.label}
                    </span>
                    <span className="of-mono shrink-0" style={{ color: "var(--text-muted)" }}>
                      {c.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Closed Operator API + MCP 2026-07-28 Quick-Connect for Owner's AI Agents */}
          <div className="of-surface rounded-2xl p-5 space-y-4">
            <div>
              <span className="of-badge of-badge-profit mb-1.5">
                Закрытый контур для твоих ИИ-агентов · MCP 2026-07-28
              </span>
              <h3 className="text-base font-semibold m-0">
                API советника и MCP-сервер (Streamable HTTP + stdio)
              </h3>
              <p className="text-xs m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
                Пиши инвест-идеи своему агенту — он дергает <code className="of-mono">POST /api/agent/advise</code> или MCP <code className="of-mono">POST /api/mcp</code> (токен <code className="of-mono">OPTIFLOW_OPERATOR_KEY</code>) и получает готовый план входа, 3 транша набора позиции, режим GEX/SSVI/MJD и правила выхода.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="of-agent-api-input"
                className="block text-xs font-medium"
                style={{ color: "var(--text-muted)" }}
              >
                Проверить ответ API советника прямо сейчас:
              </label>
              <div className="flex gap-2">
                <input
                  id="of-agent-api-input"
                  type="text"
                  value={agentQuery}
                  onChange={(e) => setAgentQuery(e.target.value)}
                  className="of-touch w-full rounded-xl px-3 text-xs"
                  style={{
                    background: "var(--bg-surface-elevated)",
                    border: "1px solid var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => void runAdvisorDemo()}
                  disabled={agentLoading}
                  className="of-btn of-btn-primary text-xs shrink-0"
                >
                  {agentLoading ? "..." : "Спросить API"}
                </button>
              </div>
              {agentAnswerMd ? (
                <pre
                  className="of-mono text-[11px] p-3 rounded-xl whitespace-pre-wrap m-0 overflow-x-auto"
                  style={{
                    background: "var(--bg-canvas)",
                    border: "1px solid var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                >
                  {agentAnswerMd}
                </pre>
              ) : null}
            </div>

            <div
              className="of-mono text-[11px] p-3 rounded-xl space-y-1 overflow-x-auto"
              style={{
                background: "var(--bg-surface-elevated)",
                border: "1px solid var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              <div># Streamable HTTP MCP (2026-07-28): POST /api/mcp</div>
              <div># Local stdio MCP: npx tsx packages/mcp-server/stdio.ts</div>
              <div># Investment Advisor REST: POST /api/agent/advise</div>
            </div>

            {elicitationLog.length > 0 ? (
              <div className="text-xs space-y-1">
                <strong>Журнал MCP Elicitation ({elicitationLog.length}):</strong>
                {elicitationLog.map((e, idx) => (
                  <div key={idx} style={{ color: "var(--text-secondary)" }}>
                    [{e.at}] {e.title} → <strong>{e.action}</strong>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* MCP 2026-07-28 Elicitation HITL Modal (Form Mode, zero secrets!) */}
      {elicitation ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mcp-elicit-title"
        >
          <button
            type="button"
            aria-label="Закрыть MCP Elicitation"
            onClick={() => setElicitation(null)}
            className="fixed inset-0 border-0 rounded-none cursor-pointer"
            style={{ background: "oklch(0.05 0.01 255 / 0.68)", borderRadius: 0 }}
          />
          <div
            className="relative z-10 w-full max-w-lg of-surface rounded-2xl p-6 space-y-4"
            style={{ boxShadow: "var(--shadow-soft)" }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="of-badge of-badge-warn mb-1.5">
                  MCP 2026-07-28 · elicitation/create (Form Mode · DRY_RUN)
                </span>
                <h3 id="mcp-elicit-title" className="text-lg font-semibold m-0">
                  {elicitation.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setElicitation(null)}
                className="of-btn px-3"
                aria-label="Закрыть"
              >
                ✕
              </button>
            </div>

            <div
              className="of-surface-elevated rounded-xl p-3.5 text-xs space-y-1.5 of-num"
              style={{ color: "var(--text-secondary)" }}
            >
              <div>
                <strong style={{ color: "var(--text-primary)" }}>Сделка:</strong>{" "}
                {elicitation.summary}
              </div>
              <div>
                <strong style={{ color: "var(--text-primary)" }}>Макс. издержки / риск:</strong>{" "}
                {formatUsd(elicitation.maxLossUsd, 2)} (комиссии {formatUsd(elicitation.feesUsd, 2)})
              </div>
              <div>
                <strong style={{ color: "var(--text-primary)" }}>Режим GEX:</strong> {gexRegimeLabel}
              </div>
              <div>
                <strong style={{ color: "var(--text-primary)" }}>Pin Risk:</strong>{" "}
                {elicitation.pinRisk}
              </div>
              <div style={{ color: "var(--text-muted)" }}>
                Политика безопасности: Form Mode никогда не запрашивает API-ключи, пароли или приватные ключи.
              </div>
            </div>

            {elicitation.decision === "pending" ? (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleElicitationDecision("accept")}
                  className="of-btn of-btn-primary text-xs"
                >
                  Accept (DRY_RUN)
                </button>
                <button
                  type="button"
                  onClick={() => handleElicitationDecision("decline")}
                  className="of-btn of-btn-danger text-xs"
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={() => handleElicitationDecision("cancel")}
                  className="of-btn text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div
                  className="rounded-xl p-3 text-xs font-semibold"
                  style={{
                    background:
                      elicitation.decision === "accept"
                        ? "var(--signal-profit-soft)"
                        : "var(--signal-warn-soft)",
                    color:
                      elicitation.decision === "accept"
                        ? "var(--signal-profit)"
                        : "var(--signal-warn)",
                  }}
                >
                  Результат MCP Elicitation: action = &quot;{elicitation.decision}&quot; (зафиксировано в журнале аудита, DRY_RUN=true).
                </div>
                <button
                  type="button"
                  onClick={() => setElicitation(null)}
                  className="of-btn of-btn-primary w-full text-xs"
                >
                  Закрыть
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
