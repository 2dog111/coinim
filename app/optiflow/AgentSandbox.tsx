"use client";

import { useState } from "react";
import type {
  AgentSessionPolicy,
  PaperOrderFill,
  RiskCheckResult,
} from "@/lib/execution/types";
import { evaluateRiskEngineGate } from "@/lib/execution/risk-engine";
import { TOP_10_VENUES } from "@/lib/venues/registry";
import type { VenueId } from "@/packages/quant-engine";
import { formatUsd } from "./format";

interface AgentSandboxProps {
  policy: AgentSessionPolicy;
  fills: PaperOrderFill[];
  onPolicyChange: (next: AgentSessionPolicy) => void;
}

export function AgentSandbox({ policy, fills, onPolicyChange }: AgentSandboxProps) {
  const [shortTestResult, setShortTestResult] = useState<RiskCheckResult | null>(null);

  const toggleVenue = (id: VenueId) => {
    const exists = policy.venueWhitelist.includes(id);
    const nextList = exists
      ? policy.venueWhitelist.filter((v) => v !== id)
      : [...policy.venueWhitelist, id];
    onPolicyChange({ ...policy, venueWhitelist: nextList });
  };

  const runUncoveredShortTest = () => {
    const check = evaluateRiskEngineGate(
      {
        venueId: "deribit",
        venueName: "Deribit (Coinbase)",
        venueType: "CEX",
        symbol: "ETH-26MAR27-1100-P",
        asset: "ETH",
        optionType: "put",
        side: "sell_uncovered",
        strike: 1100,
        expiryDate: "2027-03-26",
        spendUsd: 250,
        estimatedContracts: 3,
        allInPriceUsd: 70,
        estimatedFeeUsd: 1.5,
        slippagePct: 0.4,
        manuallyApproved: true,
      },
      policy,
    );
    setShortTestResult(check);
  };

  const dailyPct = Math.min(
    100,
    Math.round((policy.dailySpentUsd / Math.max(1, policy.dailyCapUsd)) * 100),
  );

  return (
    <section id="agent" className="scroll-mt-24 space-y-5" aria-labelledby="zone3-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider m-0" style={{ color: "var(--accent-primary)" }}>
            Зона 3 · Фаза 2 (Контур безопасного AI-агента · Paper Trading)
          </p>
          <h2 id="zone3-heading" className="text-2xl md:text-3xl font-semibold m-0 mt-1">
            AI-Агент автопокупки: песочница и политики безопасности
          </h2>
          <p className="text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
            Фаза 1 работает строго в режиме симуляции: реальные API-ключи не запрашиваются, кошельки не подписываются, средства не тратятся. Все лимиты проверяет детерминированный серверный шлюз <code className="of-mono text-xs">RiskEngineGate</code> (принцип наименьших привилегий POLA).
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            onPolicyChange({ ...policy, killSwitchActive: !policy.killSwitchActive })
          }
          className={`of-btn ${
            policy.killSwitchActive ? "of-btn-danger-active" : "of-btn-danger"
          }`}
          aria-pressed={policy.killSwitchActive}
        >
          {policy.killSwitchActive
            ? "■ KILL-SWITCH АКТИВЕН (Снять блокировку)"
            : "■ Экстренная остановка (Kill-Switch)"}
        </button>
      </div>

      {/* Tara + Robinhood Agents Capital Isolation Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="of-surface rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="of-badge of-badge-neutral mb-2">🔒 Вне доступа агента</span>
              <h3 className="text-lg font-semibold m-0">Основной портфель</h3>
              <p className="text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
                Холодный кошелек и основной счет биржи полностью изолированы. Агент никогда не получает корневой приватный ключ или права на вывод средств (<code className="of-mono text-xs">Withdrawals: OFF</code>).
              </p>
            </div>
            <div className="text-right of-num shrink-0">
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                Демо-баланс
              </div>
              <div className="text-xl font-semibold">$25,000</div>
            </div>
          </div>

          <div
            className="rounded-xl p-3 text-xs space-y-1.5"
            style={{
              background: "var(--bg-surface-elevated)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <div>
              <strong>CEX-контур (Фаза 2):</strong> {policy.cexScope.subAccountLabel} · ключ{" "}
              <span className="of-mono">{policy.cexScope.keyAlgorithm}</span> Trade-Only ·
              IP-Allowlist сервера · вывод отключен.
            </div>
            <div>
              <strong>DeFi-контур (Фаза 2):</strong> {policy.defiScope.standard} Session Keys ·{" "}
              <span className="of-mono">allowedTargets</span> /{" "}
              <span className="of-mono">allowedSelectors</span> · обязательная пре-симуляция ·
              запрет бессрочных делегирований.
            </div>
          </div>
        </div>

        <div
          className="of-surface rounded-2xl p-5 flex flex-col justify-between gap-4"
          style={{
            borderColor: policy.killSwitchActive
              ? "var(--signal-loss)"
              : "var(--accent-primary)",
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <span
                className={`of-badge mb-2 ${
                  policy.killSwitchActive ? "of-badge-loss" : "of-badge-profit"
                }`}
              >
                {policy.killSwitchActive
                  ? "⊘ Сейф заморожен (Kill-Switch)"
                  : "● Изолированный сейф агента (Paper)"}
              </span>
              <h3 className="text-lg font-semibold m-0">
                Sub-Account / Smart Session
              </h3>
              <p className="text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
                Отдельный лимитированный бюджет на сделки. Срок действия сессии до{" "}
                <strong className="of-mono">{policy.validUntil.slice(0, 10)}</strong>.
              </p>
            </div>
            <div className="text-right of-num shrink-0">
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                Дневной лимит
              </div>
              <div className="text-xl font-semibold">{formatUsd(policy.dailyCapUsd, 0)}</div>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5 of-num">
              <span style={{ color: "var(--text-secondary)" }}>
                Использовано сегодня (Paper)
              </span>
              <span>
                {formatUsd(policy.dailySpentUsd, 2)} / {formatUsd(policy.dailyCapUsd, 0)} (
                {dailyPct}%)
              </span>
            </div>
            <div
              className="w-full h-2.5 rounded-full overflow-hidden"
              style={{ background: "var(--bg-surface-elevated)" }}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${dailyPct}%`,
                  background:
                    dailyPct > 85 ? "var(--signal-warn)" : "var(--accent-primary)",
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Policy Guardrails Constructor */}
      <div className="of-surface rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base md:text-lg font-semibold m-0">
            Конструктор жестких правил (Policy Guardrails · POLA)
          </h3>
          <span className="of-badge of-badge-profit">
            ✓ Только покупка Put/Call (запрет непокрытых продаж)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="of-surface-elevated rounded-xl p-3.5">
            <label
              htmlFor="of-policy-max-trade"
              className="flex justify-between text-xs font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              <span>Макс. сумма на 1 сделку</span>
              <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                {formatUsd(policy.maxTradeUsd, 0)}
              </strong>
            </label>
            <input
              id="of-policy-max-trade"
              type="range"
              min={100}
              max={5000}
              step={50}
              value={policy.maxTradeUsd}
              onChange={(e) =>
                onPolicyChange({ ...policy, maxTradeUsd: Number(e.target.value) })
              }
              className="of-range"
            />
          </div>

          <div className="of-surface-elevated rounded-xl p-3.5">
            <label
              htmlFor="of-policy-slippage"
              className="flex justify-between text-xs font-medium mb-1"
              style={{ color: "var(--text-secondary)" }}
            >
              <span>Макс. проскальзывание L2</span>
              <strong className="of-num" style={{ color: "var(--text-primary)" }}>
                {policy.maxSlippagePct.toFixed(1)}%
              </strong>
            </label>
            <input
              id="of-policy-slippage"
              type="range"
              min={0.5}
              max={10}
              step={0.5}
              value={policy.maxSlippagePct}
              onChange={(e) =>
                onPolicyChange({ ...policy, maxSlippagePct: Number(e.target.value) })
              }
              className="of-range"
            />
          </div>

          <div className="of-surface-elevated rounded-xl p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">
                Подтверждать каждую сделку вручную
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={policy.requireManualApproval}
                onClick={() =>
                  onPolicyChange({
                    ...policy,
                    requireManualApproval: !policy.requireManualApproval,
                  })
                }
                className="of-touch px-3 rounded-xl text-xs font-semibold cursor-pointer"
                style={{
                  background: policy.requireManualApproval
                    ? "var(--signal-profit-soft)"
                    : "var(--signal-warn-soft)",
                  color: policy.requireManualApproval
                    ? "var(--signal-profit)"
                    : "var(--signal-warn)",
                  border: `1px solid ${
                    policy.requireManualApproval
                      ? "var(--signal-profit)"
                      : "var(--signal-warn)"
                  }`,
                }}
              >
                {policy.requireManualApproval ? "ВКЛ (Реком.)" : "ВЫКЛ (Авто)"}
              </button>
            </div>
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              ВКЛ по умолчанию: агент готовит чек-лист ордера, человек подтверждает 1 кликом.
            </span>
          </div>
        </div>

        {/* Whitelist checkboxes */}
        <div>
          <span className="block text-xs font-medium mb-2" style={{ color: "var(--text-muted)" }}>
            Разрешенные площадки (Whitelist):
          </span>
          <div className="flex flex-wrap gap-2">
            {TOP_10_VENUES.map((v) => {
              const checked = policy.venueWhitelist.includes(v.id);
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => toggleVenue(v.id)}
                  aria-pressed={checked}
                  className="of-touch px-3 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{
                    background: checked ? "var(--accent-soft)" : "var(--bg-surface-elevated)",
                    color: checked ? "var(--accent-primary)" : "var(--text-muted)",
                    border: `1px solid ${
                      checked ? "var(--accent-primary)" : "var(--border-subtle)"
                    }`,
                  }}
                >
                  {checked ? "✓ " : ""}
                  {v.shortName}
                </button>
              );
            })}
          </div>
        </div>

        {/* Deterministic POLA Verification Demo */}
        <div
          className="pt-4 flex flex-wrap items-center justify-between gap-3"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="text-xs" style={{ color: "var(--text-secondary)" }}>
            Проверить, что <code className="of-mono">RiskEngineGate</code> детерминированно блокирует опасные стратегии (продажу непокрытого опциона):
          </div>
          <button
            type="button"
            onClick={runUncoveredShortTest}
            className="of-btn text-xs"
          >
            Протестировать блокировку непокрытого шорта
          </button>
        </div>

        {shortTestResult ? (
          <div
            className="rounded-xl p-3.5 text-xs space-y-1"
            style={{
              background: "var(--signal-loss-soft)",
              border: "1px solid var(--signal-loss)",
              color: "var(--signal-loss)",
            }}
          >
            <strong>▲ Заблокировано шлюзом RiskEngineGate (status: {shortTestResult.status})</strong>
            {shortTestResult.blockReasons.map((reason) => (
              <div key={reason}>{reason}</div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Paper Portfolio Log */}
      <div className="of-surface rounded-2xl p-5">
        <h3 className="text-base font-semibold m-0 mb-3">
          Журнал исполненных сделок в песочнице ({fills.length})
        </h3>
        {fills.length === 0 ? (
          <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
            Пока нет симулированных ордеров. Нажмите «Подготовить сделку» на любой карточке Топ-3 или в таблице Топ-10, чтобы открыть шторку ордера и выполнить безопасный Paper Trade.
          </p>
        ) : (
          <div className="space-y-2.5">
            {fills.map((fill) => (
              <div
                key={fill.fillId}
                className="of-surface-elevated rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="of-badge of-badge-profit">✓ Paper Fill</span>
                    <strong className="of-mono text-xs">{fill.ticket.symbol}</strong>
                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                      {fill.ticket.venueName}
                    </span>
                  </div>
                  <div className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
                    {fill.simulationNote}
                  </div>
                </div>
                <div className="text-right of-num">
                  <div className="font-semibold">
                    {formatUsd(fill.ticket.spendUsd, 2)} ({fill.ticket.estimatedContracts.toFixed(3)}{" "}
                    {fill.ticket.asset})
                  </div>
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                    Макс. убыток = {formatUsd(fill.maxPossibleLossUsd, 2)} · ID {fill.fillId}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
