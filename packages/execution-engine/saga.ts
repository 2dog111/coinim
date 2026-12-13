import { randomUUID } from "node:crypto";
import { DEFAULT_DRY_RUN } from "./v2-protocols";
import type { OutageVenueHealth } from "./survival";

export type SagaState =
  | "IDLE"
  | "PRE_TRADE_GATE"
  | "HITL_PENDING"
  | "LEG1_SUBMITTED"
  | "LEG1_FILLED"
  | "LEG2_SUBMITTED"
  | "HEDGED"
  | "RECOVERY_UNWIND"
  | "RECOVERY_PERP_HEDGE"
  | "ABORTED";

export interface SagaAuditEvent {
  at: string;
  from: SagaState;
  to: SagaState;
  note: string;
  clientOrderId?: string;
}

export interface SagaLegSpec {
  venueId: string;
  venueName: string;
  symbol: string;
  side: "buy" | "sell";
  price: number;
  size: number;
  isMaker: boolean;
  isDirectSelfHosted: boolean; // False = third-party middleware (BANNED!)
}

export interface CrossMarketSagaProposal {
  proposalId: string;
  dryRun: boolean;
  leg1Thin: SagaLegSpec; // Always thinner/slower leg first (e.g. Prediction Market)
  leg2Deep: SagaLegSpec; // Deep options RFQ/Combo leg second
  bufferToBreakevenCents: number;
  maxUnwindLossUsd: number;
  dmsArmedForMaker: boolean;
  outageHealth: OutageVenueHealth;
  killSwitchActive: boolean;
  hitlApproved: boolean;
}

export interface SagaExecutionOutcome {
  sagaId: string;
  dryRun: boolean;
  finalState: SagaState;
  leg1ClientOrderId: string;
  leg2ClientOrderId: string;
  auditLog: SagaAuditEvent[];
  recoveryAction: string | null;
  alertOperator: boolean;
}

/**
 * Two-Phase Anti-Legging Cross-Market Execution Saga.
 * Guarantees deterministic state transitions with zero orphaned/stuck states.
 */
export function runTwoPhaseExecutionSaga(
  proposal: CrossMarketSagaProposal,
  sim: {
    leg1Fills: boolean;
    leg2Fills: boolean;
    leg2SlippageCents?: number;
    estimatedUnwindLossUsd?: number;
  },
  nowMs = Date.now(),
): SagaExecutionOutcome {
  const sagaId = `saga-${randomUUID().slice(0, 8)}`;
  const leg1ClientOrderId = `${sagaId}-L1-${proposal.leg1Thin.venueId}`;
  const leg2ClientOrderId = `${sagaId}-L2-${proposal.leg2Deep.venueId}`;
  const auditLog: SagaAuditEvent[] = [];
  let state: SagaState = "IDLE";

  const step = (to: SagaState, note: string, clientOrderId?: string) => {
    auditLog.push({
      at: new Date(nowMs + auditLog.length * 120).toISOString(),
      from: state,
      to,
      note,
      clientOrderId,
    });
    state = to;
  };

  step("PRE_TRADE_GATE", `Запуск Pre-Trade Gate (DRY_RUN=${proposal.dryRun ?? DEFAULT_DRY_RUN})`);

  // Hard Pre-Trade Safety Checks
  if (proposal.killSwitchActive) {
    step("ABORTED", "Kill-Switch активен — исполнение отменено до отправки ордеров.");
    return {
      sagaId,
      dryRun: proposal.dryRun ?? DEFAULT_DRY_RUN,
      finalState: state,
      leg1ClientOrderId,
      leg2ClientOrderId,
      auditLog,
      recoveryAction: null,
      alertOperator: false,
    };
  }
  if (!proposal.leg1Thin.isDirectSelfHosted || !proposal.leg2Deep.isDirectSelfHosted) {
    step(
      "ABORTED",
      "Заблокировано: запрещены сторонние middleware-брокеры (только прямые self-hosted ключи).",
    );
    return {
      sagaId,
      dryRun: proposal.dryRun ?? DEFAULT_DRY_RUN,
      finalState: state,
      leg1ClientOrderId,
      leg2ClientOrderId,
      auditLog,
      recoveryAction: null,
      alertOperator: true,
    };
  }
  if ((proposal.leg1Thin.isMaker || proposal.leg2Deep.isMaker) && !proposal.dmsArmedForMaker) {
    step("ABORTED", "Заблокировано: для Maker-ордеров обязателен активный Dead Man's Switch.");
    return {
      sagaId,
      dryRun: proposal.dryRun ?? DEFAULT_DRY_RUN,
      finalState: state,
      leg1ClientOrderId,
      leg2ClientOrderId,
      auditLog,
      recoveryAction: null,
      alertOperator: true,
    };
  }
  if (proposal.outageHealth.status === "OUTAGE_BLOCKED") {
    step("ABORTED", proposal.outageHealth.reason);
    return {
      sagaId,
      dryRun: proposal.dryRun ?? DEFAULT_DRY_RUN,
      finalState: state,
      leg1ClientOrderId,
      leg2ClientOrderId,
      auditLog,
      recoveryAction: null,
      alertOperator: true,
    };
  }

  // HITL Gate (MCP Elicitation / Manual Approval)
  step("HITL_PENDING", "Ожидание подтверждения оператора (MCP Elicitation / HITL).");
  if (!proposal.hitlApproved) {
    step("ABORTED", "Оператор отклонил сделку или истек таймаут HITL.");
    return {
      sagaId,
      dryRun: proposal.dryRun ?? DEFAULT_DRY_RUN,
      finalState: state,
      leg1ClientOrderId,
      leg2ClientOrderId,
      auditLog,
      recoveryAction: null,
      alertOperator: false,
    };
  }

  // Phase 1: Submit thinner/slower Leg 1 first (FOK/IOC)
  step(
    "LEG1_SUBMITTED",
    `Отправлена тонкая Нога 1: ${proposal.leg1Thin.venueName} ${proposal.leg1Thin.symbol} @ ${proposal.leg1Thin.price}`,
    leg1ClientOrderId,
  );
  if (!sim.leg1Fills) {
    step("ABORTED", "Нога 1 не исполнилась (FOK/IOC отмена) — нулевой риск, Нога 2 не отправлена.");
    return {
      sagaId,
      dryRun: proposal.dryRun ?? DEFAULT_DRY_RUN,
      finalState: state,
      leg1ClientOrderId,
      leg2ClientOrderId,
      auditLog,
      recoveryAction: null,
      alertOperator: false,
    };
  }
  step("LEG1_FILLED", "Нога 1 подтверждена — немедленная отправка глубокой Ноги 2.", leg1ClientOrderId);

  // Phase 2: Submit deep Leg 2 (Option RFQ / Combo)
  step(
    "LEG2_SUBMITTED",
    `Отправлена Нога 2: ${proposal.leg2Deep.venueName} ${proposal.leg2Deep.symbol} @ ${proposal.leg2Deep.price}`,
    leg2ClientOrderId,
  );

  const slipCents = sim.leg2SlippageCents ?? 0;
  const leg2ExceededBuffer = slipCents > proposal.bufferToBreakevenCents;

  if (sim.leg2Fills && !leg2ExceededBuffer) {
    step("HEDGED", "Обе ноги исполнены в пределах Buffer to Breakeven — позиция полностью захеджирована.", leg2ClientOrderId);
    return {
      sagaId,
      dryRun: proposal.dryRun ?? DEFAULT_DRY_RUN,
      finalState: state,
      leg1ClientOrderId,
      leg2ClientOrderId,
      auditLog,
      recoveryAction: null,
      alertOperator: false,
    };
  }

  // Automatic Recovery (Anti-Legging): never leave an orphaned leg!
  const unwindLoss = sim.estimatedUnwindLossUsd ?? 12;
  if (unwindLoss <= proposal.maxUnwindLossUsd) {
    const recoveryAction = `Авто-выход из Ноги 1 (${proposal.leg1Thin.symbol}): оценочные потери $${unwindLoss.toFixed(2)} ≤ лимита $${proposal.maxUnwindLossUsd.toFixed(2)}.`;
    step("RECOVERY_UNWIND", `Нога 2 отклонена/проскользнула (${slipCents.toFixed(1)}¢). ${recoveryAction}`);
    return {
      sagaId,
      dryRun: proposal.dryRun ?? DEFAULT_DRY_RUN,
      finalState: state,
      leg1ClientOrderId,
      leg2ClientOrderId,
      auditLog,
      recoveryAction,
      alertOperator: true,
    };
  }

  const recoveryAction = `Экстренный Perp Delta-Hedge на объем дельты Ноги 1 (выход в стакан слишком дорог: $${unwindLoss.toFixed(2)} > $${proposal.maxUnwindLossUsd.toFixed(2)}).`;
  step("RECOVERY_PERP_HEDGE", `Нога 2 не прошла. ${recoveryAction}`);
  return {
    sagaId,
    dryRun: proposal.dryRun ?? DEFAULT_DRY_RUN,
    finalState: state,
    leg1ClientOrderId,
    leg2ClientOrderId,
    auditLog,
    recoveryAction,
    alertOperator: true,
  };
}
