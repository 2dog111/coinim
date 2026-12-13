"use client";

import { useState } from "react";
import type {
  CrossMarketScanResult,
  PmExecutionMode,
  SuperReplicationLock,
} from "@/packages/quant-engine";
import { formatDateRu, formatSignedPct, formatUsd } from "./format";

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

  const snapshotTime = scan
    ? new Intl.DateTimeFormat("ru-RU", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(new Date(scan.snapshotAtMs))
    : "—";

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
      {/* Header + On-Demand Scan CTA */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p
            className="text-xs font-semibold uppercase tracking-wider m-0"
            style={{ color: "var(--accent-primary)" }}
          >
            Зона 4 · On-Demand Кросс-Рыночный Сканер (10 Опционов × 10 Прогнозов)
          </p>
          <h2 id="zone4-heading" className="text-2xl md:text-3xl font-semibold m-0 mt-1">
            Сканер Вилок и Комбо (Опционы × Рынки предсказаний)
          </h2>
          <p className="text-sm m-0 mt-1" style={{ color: "var(--text-secondary)" }}>
            Запускается строго по запросу (без фоновых WebSocket, кэш 25с). Автоматически отсекает несовместимые пары One-Touch vs European и считает чистый Excess APY в режимах Taker и Maker.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onRunScan(true)}
            disabled={scanning}
            className="of-btn of-btn-primary px-5"
          >
            {scanning ? "Сканирую 20 площадок..." : "↻ Сканировать 20 площадок сейчас"}
          </button>
        </div>
      </div>

      {/* Controls Strip: Snapshot Freshness + Taker/Maker Switch + Compatibility Filter */}
      <div className="of-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="of-badge of-badge-neutral of-mono">
            Срез {snapshotTime}
          </span>
          {scan ? (
            <>
              <span className="of-badge of-badge-profit">
                ● Опционы Live: {scan.optionsLiveCount}/10
              </span>
              <span className="of-badge of-badge-profit">
                ● Прогнозы Live: {scan.pmLiveCount}/10
              </span>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Taker vs Maker Toggle */}
          <div
            className="inline-flex p-0.5 rounded-xl"
            role="group"
            aria-label="Режим комиссий Taker или Maker"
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
              Taker (сейчас)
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
              Maker (лимиткой · 0%)
            </button>
          </div>

          {/* Compatibility Filter */}
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none of-touch px-2">
            <input
              type="checkbox"
              checked={strictCompatOnly}
              onChange={(e) => setStrictCompatOnly(e.target.checked)}
              className="w-4 h-4"
            />
            <span>Только чистые совпадения (≥85%)</span>
          </label>
        </div>
      </div>

      {/* Top-10 Prediction Markets Honest Status Strip */}
      {scan ? (
        <div className="of-surface rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <strong style={{ color: "var(--text-secondary)" }}>
              Статус Топ-10 рынков предсказаний (On-Demand · таймаут 4000мс)
            </strong>
            <span style={{ color: "var(--text-muted)" }}>
              Без смешивания One-Touch и European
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
              const dot =
                v.status === "live_snapshot"
                  ? "● Live"
                  : v.status === "demo_snapshot"
                    ? "⚑ Demo"
                    : v.status === "auth_required"
                      ? "🔒 Auth/BYOK"
                      : "⊘ Off";
              return (
                <span
                  key={v.venueId}
                  title={v.note}
                  className={`of-badge ${badgeClass}`}
                >
                  {v.venueName} · {dot}
                  {v.latencyMs ? ` (${v.latencyMs}ms)` : ""}
                </span>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 1. Super-Replication Locks («Вилка + Джекпот золотой середины») */}
      <div className="space-y-3">
        <h3 className="text-base md:text-lg font-semibold m-0">
          Суперрепликация: «Вилка + Джекпот золотой середины» ({locks.length})
        </h3>
        {locks.length === 0 ? (
          <div className="of-surface rounded-2xl p-5 text-sm" style={{ color: "var(--text-secondary)" }}>
            В текущем срезе чистых вилок выше порога совместимости не найдено. Попробуйте переключить режим на <strong>Maker (лимиткой · 0%)</strong> или ослабить фильтр совместимости.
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
                          ↗ Вилка + Джекпот середины
                        </span>
                        <span className={`of-badge ${compatClass}`}>
                          Совместимость: {lock.compatibility.score}%
                        </span>
                        {lock.isTailReversionWindow ? (
                          <span className="of-badge of-badge-warn">
                            ▲ Окно перекоса ~30 мин
                          </span>
                        ) : null}
                      </div>
                      {lock.pmDataStatus !== "live_snapshot" || lock.optionDataStatus !== "live" ? (
                        <span className="of-badge of-badge-demo">⚑ DEMO SNAPSHOT</span>
                      ) : (
                        <span className="of-badge of-badge-profit">● Live</span>
                      )}
                    </div>

                    <h4 className="text-base font-semibold m-0">{lock.title}</h4>

                    {/* Clear 2-Leg Scheme */}
                    <div className="flex flex-wrap gap-2 text-xs">
                      <span className="of-badge of-badge-neutral of-num whitespace-normal text-left">
                        Нога 1: {lock.optionVenueName}{" "}
                        {lock.kind === "bearish_put_spread_pm_no" ? "Put" : "Call"} Spread $
                        {lock.upperStrike}/${lock.lowerStrike} ·{" "}
                        {(
                          (execMode === "taker"
                            ? lock.spreadAllInPerDollarTaker
                            : lock.spreadAllInPerDollarMaker) * 100
                        ).toFixed(1)}
                        ¢
                      </span>
                      <span className="of-badge of-badge-neutral of-num whitespace-normal text-left">
                        Нога 2: {lock.pmVenueName} NO · {(lock.pmNoPrice * 100).toFixed(1)}¢
                      </span>
                    </div>

                    {/* 4 Large Numbers on First Level */}
                    <div
                      className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl of-num"
                      style={{
                        background: "var(--bg-surface-elevated)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Мин. гарантия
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
                          Джекпот середины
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
                          Капитал / Замок
                        </div>
                        <div className="text-base font-semibold mt-0.5">
                          {formatUsd(lock.requiredCapitalUsd, 0)}
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Цена {(econ.lockCost * 100).toFixed(2)}¢ / $1
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          Запас прочности
                        </div>
                        <div className="text-base font-semibold mt-0.5">
                          {((1 - econ.lockCost) * 100).toFixed(1)}¢
                        </div>
                        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          до {formatDateRu(lock.expiryDate)}
                        </div>
                      </div>
                    </div>

                    {/* Compatibility Warning if Quasi-Arbitrage */}
                    {lock.compatibility.status === "QUASI_ARBITRAGE" ? (
                      <div
                        className="rounded-xl p-2.5 text-xs"
                        style={{
                          background: "var(--signal-warn-soft)",
                          color: "var(--signal-warn)",
                        }}
                      >
                        ▲ {lock.compatibility.headline}
                      </div>
                    ) : null}

                    {/* Expandable Details (Legging Order + Formulas) */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : lock.id)}
                        className="text-xs bg-transparent border-0 p-0 cursor-pointer underline"
                        style={{ color: "var(--accent-primary)" }}
                      >
                        {isExpanded
                          ? "Скрыть порядок ног и расчет"
                          : "Как это посчитано и порядок ног (Legging Risk)"}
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
                            <strong style={{ color: "var(--text-primary)" }}>Порядок входа:</strong>{" "}
                            {lock.leggingOrder}
                          </div>
                          <div>
                            <strong style={{ color: "var(--text-primary)" }}>
                              Сравнение Taker vs Maker:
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
                      Разобрать на графике
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectLockInAgent(lock)}
                      className="of-btn of-btn-primary text-xs"
                    >
                      Подготовить в Агенте
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Three-Leg Volatility Shield («Щит Волатильности») + Dutch Books + Tail Signals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 3-Leg Volatility Shield */}
        <div className="of-surface rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="of-badge of-badge-neutral">◆ Трехногий «Щит Волатильности»</span>
            {shields[0]?.hasPositiveEv ? (
              <span className="of-badge of-badge-profit">↗ +EV перекос коридора</span>
            ) : (
              <span className="of-badge of-badge-neutral">Профиль риска ($0 во флэте)</span>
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
                  <div style={{ color: "var(--text-muted)" }}>Стрэнгл</div>
                  <strong className="text-sm">{formatUsd(shields[0].strangleCostUsd, 2)}</strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Доли Range (N)</div>
                  <strong className="text-sm">{shields[0].rangeSharesN.toFixed(0)} шт</strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Итог во флэте</div>
                  <strong className="text-sm" style={{ color: "var(--signal-profit)" }}>
                    {formatUsd(shields[0].flatNetProfitUsd, 0)} (без убытка)
                  </strong>
                </div>
                <div>
                  <div style={{ color: "var(--text-muted)" }}>Пробой (BE)</div>
                  <strong className="text-sm">
                    ${Math.round(shields[0].breakoutLowerUsd)} / $
                    {Math.round(shields[0].breakoutUpperUsd)}
                  </strong>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm m-0" style={{ color: "var(--text-muted)" }}>
              Нет подходящего диапазонного рынка для текущего актива.
            </p>
          )}
        </div>

        {/* Cross-Venue Dutch Books + 30-Min Tail Signals */}
        <div className="of-surface rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="of-badge of-badge-neutral">
              ⇄ Кросс-площадочный Dutch Book и Перекосы хвостов
            </span>
            <span className="text-xs of-num" style={{ color: "var(--text-muted)" }}>
              {dutchBooks.length} вилок · {tailSignals.length} хвостов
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
                  Сумма ({execMode}): {(cost * 100).toFixed(2)}¢ · Совместимость{" "}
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
                <span className="of-badge of-badge-warn">▲ {sig.tag}</span>
                <span className="of-num font-semibold">
                  Quarter-Kelly: {sig.kelly.quarterKellyPct.toFixed(1)}% (
                  {formatUsd(sig.kelly.recommendedStakeUsd, 0)})
                </span>
              </div>
              <div style={{ color: "var(--text-primary)" }}>
                <strong>{sig.pmVenueName}:</strong> цена толпы{" "}
                <span className="of-num">{sig.pmYesPricePct.toFixed(1)}%</span> при оценке опционов{" "}
                <span className="of-num">{sig.fairOptionProbPct.toFixed(1)}%</span> (перегрев в{" "}
                {sig.overpricingRatio.toFixed(1)}×).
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
              <strong>Нарушение монотонности (+{m.edgeCents.toFixed(1)}¢):</strong> {m.description}
            </div>
          ))}
        </div>
      </div>

      {/* Combined Multi-Leg Payoff Modal for Inspected Lock */}
      {inspectedLock ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Объединенный график выплат вилки"
        >
          <button
            type="button"
            aria-label="Закрыть разбор вилки"
            onClick={() => setInspectedLock(null)}
            className="fixed inset-0 border-0 cursor-pointer"
            style={{ background: "oklch(0.05 0.01 255 / 0.65)" }}
          />
          <div
            className="relative z-10 w-full max-w-xl of-surface rounded-2xl p-6 space-y-4"
            style={{ boxShadow: "var(--shadow-soft)" }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="of-badge of-badge-profit mb-1.5">
                  Объединенный профиль ног · {execMode.toUpperCase()}
                </span>
                <h3 className="text-lg font-semibold m-0">{inspectedLock.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedLock(null)}
                className="of-btn px-3"
                aria-label="Закрыть"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-sm of-num">
              <div className="of-surface-elevated rounded-xl p-3 flex justify-between">
                <span>Цена ≤ ${inspectedLock.lowerStrike} (срабатывает опционный спред)</span>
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
                  ★ Золотая середина (${inspectedLock.lowerStrike} &lt; S &lt; $
                  {inspectedLock.upperStrike}) — ОБЕ ноги платят!
                </span>
                <strong style={{ color: "var(--signal-warn)" }}>
                  ↗ до{" "}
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
                <span>Цена ≥ ${inspectedLock.upperStrike} (срабатывает PM NO)</span>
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
                Закрыть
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
                Открыть в песочнице Агента
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
