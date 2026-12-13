import type {
  AgentSessionPolicy,
  RiskCheckResult,
  RiskRuleEvaluation,
  TradeTicketRequest,
} from "./types";

/**
 * Deterministic server-side POLA Risk Engine Gate.
 * Never delegates policy checks to an LLM prompt.
 */
export function evaluateRiskEngineGate(
  ticket: TradeTicketRequest,
  policy: AgentSessionPolicy,
  nowMs = Date.now(),
): RiskCheckResult {
  const checks: RiskRuleEvaluation[] = [];
  const blockReasons: string[] = [];

  // 1. Kill-Switch
  const killOk = !policy.killSwitchActive;
  checks.push({
    rule: "Kill-Switch",
    passed: killOk,
    detail: killOk
      ? "Агент активен (экстренная остановка снята)"
      : "Экстренная остановка (Kill-Switch) АКТИВНА — все сделки заблокированы",
  });
  if (!killOk) blockReasons.push("Активирован Kill-Switch: исполнение заморожено.");

  // 2. Long-Only Option Side (Hard Ban on Uncovered Shorts)
  const sideOk = ticket.side === "buy";
  checks.push({
    rule: "Только покупка Put/Call (ограниченный риск)",
    passed: sideOk,
    detail: sideOk
      ? `Покупка ${ticket.optionType.toUpperCase()}: макс. убыток строго ограничен суммой входа ($${ticket.spendUsd.toFixed(2)})`
      : "ЗАБЛОКИРОВАНО: продажа непокрытых опционов несет неограниченный убыток и запрещена политикой POLA",
  });
  if (!sideOk) {
    blockReasons.push("Запрещена продажа непокрытых опционов (разрешена только покупка Put/Call).");
  }

  // 3. Venue Whitelist
  const venueOk = policy.venueWhitelist.includes(ticket.venueId);
  checks.push({
    rule: "Белый список площадок (Whitelist)",
    passed: venueOk,
    detail: venueOk
      ? `Площадка ${ticket.venueName} разрешена политикой`
      : `Площадка ${ticket.venueName} отсутствует в белом списке`,
  });
  if (!venueOk) blockReasons.push(`Площадка ${ticket.venueName} не входит в Whitelist.`);

  // 4. Max single trade limit
  const maxTradeOk = ticket.spendUsd > 0 && ticket.spendUsd <= policy.maxTradeUsd;
  checks.push({
    rule: "Лимит на 1 сделку",
    passed: maxTradeOk,
    detail: maxTradeOk
      ? `$${ticket.spendUsd.toFixed(2)} ≤ лимита $${policy.maxTradeUsd.toFixed(2)}`
      : `Сумма $${ticket.spendUsd.toFixed(2)} превышает лимит $${policy.maxTradeUsd.toFixed(2)}`,
  });
  if (!maxTradeOk) {
    blockReasons.push(
      `Сумма сделки ($${ticket.spendUsd.toFixed(2)}) выше лимита ($${policy.maxTradeUsd.toFixed(2)}).`,
    );
  }

  // 5. Daily cap
  const projectedDaily = policy.dailySpentUsd + ticket.spendUsd;
  const dailyOk = projectedDaily <= policy.dailyCapUsd;
  checks.push({
    rule: "Дневной лимит (Daily Cap)",
    passed: dailyOk,
    detail: dailyOk
      ? `Использовано за день $${projectedDaily.toFixed(2)} из $${policy.dailyCapUsd.toFixed(2)}`
      : `Превышен дневной лимит: $${projectedDaily.toFixed(2)} > $${policy.dailyCapUsd.toFixed(2)}`,
  });
  if (!dailyOk) {
    blockReasons.push(
      `Превышен дневной лимит ($${projectedDaily.toFixed(2)} > $${policy.dailyCapUsd.toFixed(2)}).`,
    );
  }

  // 6. Max slippage
  const slippageOk = ticket.slippagePct <= policy.maxSlippagePct;
  checks.push({
    rule: "Лимит проскальзывания (L2 Slippage)",
    passed: slippageOk,
    detail: slippageOk
      ? `${ticket.slippagePct.toFixed(2)}% ≤ макс. ${policy.maxSlippagePct.toFixed(2)}%`
      : `Проскальзывание ${ticket.slippagePct.toFixed(2)}% превышает порог ${policy.maxSlippagePct.toFixed(2)}%`,
  });
  if (!slippageOk) {
    blockReasons.push(
      `Проскальзывание ${ticket.slippagePct.toFixed(2)}% превышает допустимый порог ${policy.maxSlippagePct.toFixed(2)}%.`,
    );
  }

  // 7. Session Expiration (No Perpetual Delegations)
  const validUntilMs = Date.parse(policy.validUntil);
  const sessionOk = Number.isFinite(validUntilMs) && nowMs <= validUntilMs;
  checks.push({
    rule: "Срок действия сессии (validUntil)",
    passed: sessionOk,
    detail: sessionOk
      ? `Сессия действует до ${policy.validUntil.slice(0, 16).replace("T", " ")} UTC`
      : "Срок сессии истек — требуется перевыпуск ключа (бессрочные делегирования запрещены)",
  });
  if (!sessionOk) blockReasons.push("Срок действия сессии (validUntil) истек.");

  if (blockReasons.length > 0) {
    return {
      allowed: false,
      status: "blocked",
      checks,
      blockReasons,
    };
  }

  // 8. Human-in-the-loop manual approval gate
  const approvalOk = !policy.requireManualApproval || ticket.manuallyApproved;
  checks.push({
    rule: "Ручное подтверждение сделки",
    passed: approvalOk,
    detail: approvalOk
      ? policy.requireManualApproval
        ? "Подтверждено пользователем вручную"
        : "Авто-режим песочницы"
      : "Ожидается ручное подтверждение пользователя (включено по умолчанию)",
  });

  if (!approvalOk) {
    return {
      allowed: false,
      status: "requires_manual_approval",
      checks,
      blockReasons: ["Требуется ручное подтверждение перед отправкой ордера."],
    };
  }

  return {
    allowed: true,
    status: "approved",
    checks,
    blockReasons: [],
  };
}
