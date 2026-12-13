import { randomUUID } from "node:crypto";
import { evaluateRiskEngineGate } from "./risk-engine";
import type {
  AgentSessionPolicy,
  ExecutionAdapter,
  PaperOrderFill,
  TradeTicketRequest,
} from "./types";

/**
 * Phase 1 Paper-Trading Execution Adapter.
 * Never accesses real exchange keys, never signs on-chain wallets, never spends real funds.
 */
export class PaperExecutionAdapter implements ExecutionAdapter {
  readonly rail = "paper_sandbox" as const;
  readonly isLiveMoney = false;

  async simulateAndExecute(
    ticket: TradeTicketRequest,
    policy: AgentSessionPolicy,
    nowMs = Date.now(),
  ) {
    const risk = evaluateRiskEngineGate(ticket, policy, nowMs);
    if (!risk.allowed) {
      return { risk, fill: null };
    }

    const fill: PaperOrderFill = {
      fillId: `paper-${randomUUID().slice(0, 8)}`,
      executedAt: new Date(nowMs).toISOString(),
      rail: this.rail,
      ticket,
      maxPossibleLossUsd: ticket.spendUsd,
      policyChecks: risk.checks,
      simulationNote:
        ticket.venueType === "DeFi"
          ? "Фаза 1 (Песочница): пре-симуляция ERC-7715 Session Key пройдена, реальная транзакция не отправлялась."
          : "Фаза 1 (Песочница): проверка CEX Trade-Only Sub-Account пройдена, реальный ордер не выставлялся.",
    };

    return { risk, fill };
  }
}

export const paperExecutionAdapter = new PaperExecutionAdapter();
