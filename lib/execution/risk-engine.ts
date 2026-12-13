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
      ? "Agent armed (emergency stop is off)"
      : "Kill-Switch is ACTIVE — all executions halted",
  });
  if (!killOk) blockReasons.push("Kill-Switch is active: execution frozen.");

  // 2. Long-Only Option Side (Hard Ban on Uncovered Shorts)
  const sideOk = ticket.side === "buy";
  checks.push({
    rule: "Long-Only Put/Call (defined downside)",
    passed: sideOk,
    detail: sideOk
      ? `Buy ${ticket.optionType.toUpperCase()}: max loss strictly capped at entry premium ($${ticket.spendUsd.toFixed(2)})`
      : "BLOCKED: uncovered short options carry unlimited risk and violate POLA policy",
  });
  if (!sideOk) {
    blockReasons.push("Uncovered short options are banned (long Put/Call only).");
  }

  // 3. Venue Whitelist
  const venueOk = policy.venueWhitelist.includes(ticket.venueId);
  checks.push({
    rule: "Venue Whitelist",
    passed: venueOk,
    detail: venueOk
      ? `${ticket.venueName} is allowed by policy`
      : `${ticket.venueName} is not in the venue whitelist`,
  });
  if (!venueOk) blockReasons.push(`${ticket.venueName} is not whitelisted.`);

  // 4. Max single trade limit
  const maxTradeOk = ticket.spendUsd > 0 && ticket.spendUsd <= policy.maxTradeUsd;
  checks.push({
    rule: "Single-Trade Cap",
    passed: maxTradeOk,
    detail: maxTradeOk
      ? `$${ticket.spendUsd.toFixed(2)} ≤ cap $${policy.maxTradeUsd.toFixed(2)}`
      : `$${ticket.spendUsd.toFixed(2)} exceeds cap $${policy.maxTradeUsd.toFixed(2)}`,
  });
  if (!maxTradeOk) {
    blockReasons.push(
      `Ticket size ($${ticket.spendUsd.toFixed(2)}) exceeds single-trade cap ($${policy.maxTradeUsd.toFixed(2)}).`,
    );
  }

  // 5. Daily cap
  const projectedDaily = policy.dailySpentUsd + ticket.spendUsd;
  const dailyOk = projectedDaily <= policy.dailyCapUsd;
  checks.push({
    rule: "Daily Cap",
    passed: dailyOk,
    detail: dailyOk
      ? `Daily spend $${projectedDaily.toFixed(2)} of $${policy.dailyCapUsd.toFixed(2)}`
      : `Daily cap exceeded: $${projectedDaily.toFixed(2)} > $${policy.dailyCapUsd.toFixed(2)}`,
  });
  if (!dailyOk) {
    blockReasons.push(
      `Daily cap exceeded ($${projectedDaily.toFixed(2)} > $${policy.dailyCapUsd.toFixed(2)}).`,
    );
  }

  // 6. Max slippage
  const slippageOk = ticket.slippagePct <= policy.maxSlippagePct;
  checks.push({
    rule: "L2 Slippage Limit",
    passed: slippageOk,
    detail: slippageOk
      ? `${ticket.slippagePct.toFixed(2)}% ≤ max ${policy.maxSlippagePct.toFixed(2)}%`
      : `Slippage ${ticket.slippagePct.toFixed(2)}% exceeds limit ${policy.maxSlippagePct.toFixed(2)}%`,
  });
  if (!slippageOk) {
    blockReasons.push(
      `Slippage ${ticket.slippagePct.toFixed(2)}% exceeds ${policy.maxSlippagePct.toFixed(2)}% threshold.`,
    );
  }

  // 7. Session Expiration (No Perpetual Delegations)
  const validUntilMs = Date.parse(policy.validUntil);
  const sessionOk = Number.isFinite(validUntilMs) && nowMs <= validUntilMs;
  checks.push({
    rule: "Session Expiry (validUntil)",
    passed: sessionOk,
    detail: sessionOk
      ? `Session valid until ${policy.validUntil.slice(0, 16).replace("T", " ")} UTC`
      : "Session expired — renew session key (perpetual delegations are banned)",
  });
  if (!sessionOk) blockReasons.push("Session validUntil has expired.");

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
    rule: "Manual Confirmation (HITL)",
    passed: approvalOk,
    detail: approvalOk
      ? policy.requireManualApproval
        ? "Confirmed manually by operator"
        : "Sandbox auto mode"
      : "Awaiting manual operator confirmation (enabled by default)",
  });

  if (!approvalOk) {
    return {
      allowed: false,
      status: "requires_manual_approval",
      checks,
      blockReasons: ["Manual confirmation required before routing order."],
    };
  }

  return {
    allowed: true,
    status: "approved",
    checks,
    blockReasons: [],
  };
}
