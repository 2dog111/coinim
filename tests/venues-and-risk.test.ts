import test from "node:test";
import assert from "node:assert/strict";
import { INSTITUTIONAL_BENCHMARKS, TOP_10_VENUES } from "../lib/venues/registry";
import { buildAnchoredDemoContractsForVenue } from "../lib/venues/demo-snapshot";
import { createDefaultAgentPolicy, type TradeTicketRequest } from "../lib/execution/types";
import { evaluateRiskEngineGate } from "../lib/execution/risk-engine";
import { paperExecutionAdapter } from "../lib/execution/paper-adapter";

test("Top-10 venue registry and 2 institutional benchmarks are complete and honest", () => {
  assert.equal(TOP_10_VENUES.length, 10);
  assert.equal(INSTITUTIONAL_BENCHMARKS.length, 2);

  // Demo snapshot fallback NEVER labels contracts as live
  const demoDeribit = buildAnchoredDemoContractsForVenue("deribit", "ETH", 1465);
  assert.ok(demoDeribit.length > 0);
  for (const c of demoDeribit) {
    assert.equal(c.dataStatus, "demo_snapshot");
    assert.ok(c.statusNote?.includes("DEMO SNAPSHOT"));
  }

  // Kraken Pro is strictly marked RFQ-only and futures_margin
  const krakenRfq = buildAnchoredDemoContractsForVenue("kraken", "ETH", 1465);
  assert.ok(krakenRfq.length > 0);
  for (const c of krakenRfq) {
    assert.equal(c.dataStatus, "rfq_only");
    assert.equal(c.executionMode, "rfq");
    assert.equal(c.marginStyle, "futures_margin");
  }
});

test("RiskEngineGate enforces POLA: blocks uncovered shorts, kill-switch, cap breaches, and requires manual approval by default", async () => {
  const fixedNow = Date.parse("2026-12-13T10:00:00Z");
  const policy = createDefaultAgentPolicy(fixedNow);

  const baseTicket: TradeTicketRequest = {
    venueId: "bybit",
    venueName: "Bybit",
    venueType: "CEX",
    symbol: "ETH-26MAR27-1100-P",
    asset: "ETH",
    optionType: "put",
    side: "buy",
    strike: 1100,
    expiryDate: "2027-03-26",
    spendUsd: 500,
    estimatedContracts: 7.2,
    allInPriceUsd: 69.4,
    estimatedFeeUsd: 3.1,
    slippagePct: 0.6,
    manuallyApproved: false,
  };

  // Default policy requires manual approval
  const unapproved = evaluateRiskEngineGate(baseTicket, policy, fixedNow);
  assert.equal(unapproved.allowed, false);
  assert.equal(unapproved.status, "requires_manual_approval");

  // Uncovered short is hard-blocked even with manual approval
  const shortAttempt = evaluateRiskEngineGate(
    { ...baseTicket, side: "sell_uncovered", manuallyApproved: true },
    policy,
    fixedNow,
  );
  assert.equal(shortAttempt.allowed, false);
  assert.equal(shortAttempt.status, "blocked");

  // Kill-Switch blocks everything
  const killed = evaluateRiskEngineGate(
    { ...baseTicket, manuallyApproved: true },
    { ...policy, killSwitchActive: true },
    fixedNow,
  );
  assert.equal(killed.allowed, false);
  assert.equal(killed.status, "blocked");

  // Exceeding maxTradeUsd blocks
  const tooLarge = evaluateRiskEngineGate(
    { ...baseTicket, spendUsd: 900, manuallyApproved: true },
    policy,
    fixedNow,
  );
  assert.equal(tooLarge.allowed, false);
  assert.equal(tooLarge.status, "blocked");

  // Expired session validUntil blocks (no perpetual delegations)
  const expired = evaluateRiskEngineGate(
    { ...baseTicket, manuallyApproved: true },
    { ...policy, validUntil: "2026-12-12T00:00:00Z" },
    fixedNow,
  );
  assert.equal(expired.allowed, false);
  assert.equal(expired.status, "blocked");

  // Valid manually approved ticket executes in Paper Trading sandbox (never live money)
  assert.equal(paperExecutionAdapter.isLiveMoney, false);
  const { risk, fill } = await paperExecutionAdapter.simulateAndExecute(
    { ...baseTicket, manuallyApproved: true },
    policy,
    fixedNow,
  );
  assert.equal(risk.allowed, true);
  assert.ok(fill !== null);
  assert.equal(fill.maxPossibleLossUsd, 500);
});
