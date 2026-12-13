import test from "node:test";
import assert from "node:assert/strict";
import {
  computeDealerGexProfile,
  evaluateMertonJumpDiffusion,
  runJumpTailSanityFilter,
  validateAndBuildSsviSlice,
  validateRawSviDurrleman,
} from "../packages/quant-engine";
import {
  computeBinaryOptionGreeks,
  evaluateOptimalStopping,
  evaluatePerpSyntheticLock,
} from "../packages/lifecycle-engine";
import {
  buildHyperliquidOrderDraft,
  buildKalshiSignaturePreimage,
  buildKalshiV2OrderDraft,
  buildPolymarketV2OrderDraft,
  DeadManSwitchManager,
  DeriveRfqQuotaTracker,
  evaluateShadowGraduationGate,
  formatHyperliquidDecimal,
  PostOutageRefillGuard,
  resolveHyperliquidAssetIndex,
  runTwoPhaseExecutionSaga,
  validateErc7715SessionKey,
} from "../packages/execution-engine";
import {
  createTradeConfirmationElicitation,
  handleMcpJsonRpc,
  MCP_PROTOCOL_VERSION,
} from "../packages/mcp-server/protocol";
import { buildAnchoredDemoContractsForVenue } from "../lib/venues/demo-snapshot";

test("SSVI & Durrleman validator rejects Gatheral-Jacquier counterexample, accepts valid SSVI, rejects violating SSVI", () => {
  // 1. Classic Gatheral-Jacquier Raw SVI counterexample -> min g(k) ≈ -0.0329 < 0
  const counter = validateRawSviDurrleman({
    a: -0.041,
    b: 0.1331,
    m: 0.3586,
    rho: 0.306,
    sigma: 0.4153,
  });
  assert.equal(counter.isArbitrageFree, false);
  assert.ok(
    counter.minG < -0.02 && counter.minG > -0.05,
    `Expected min g(k) ≈ -0.0329, got ${counter.minG}`,
  );

  // 2. Valid SSVI (theta=0.30, rho=-0.35, eta=1.1, gamma=0.45 -> eta*(1+|rho|)=1.485 <= 2)
  const validSsvi = validateAndBuildSsviSlice({
    expiryDate: "2027-03-26",
    timeYears: 103 / 365,
    forwardUsd: 1465,
    theta: 0.3,
    rho: -0.35,
    model: "power_law",
    eta: 1.1,
    gamma: 0.45,
  });
  assert.equal(validSsvi.durrleman.isArbitrageFree, true);
  assert.ok(
    validSsvi.durrleman.minG > 0.35,
    `Expected valid SSVI min g(k) > 0.35, got ${validSsvi.durrleman.minG}`,
  );

  // 3. Violating SSVI (eta=4.5, rho=-0.75) -> min g(k) < 0 and rejected
  const invalidSsvi = validateAndBuildSsviSlice({
    expiryDate: "2027-03-26",
    timeYears: 103 / 365,
    forwardUsd: 1465,
    theta: 0.3,
    rho: -0.75,
    model: "power_law",
    eta: 4.5,
    gamma: 0.45,
  });
  assert.equal(invalidSsvi.durrleman.isArbitrageFree, false);
  assert.ok(invalidSsvi.durrleman.minG < 0);
});

test("Merton Jump-Diffusion 30d deep crash tail (ETH $1,465 -> $800) exceeds BS by > 5x and triggers Jump-Tail Sanity Filter", () => {
  const res = evaluateMertonJumpDiffusion({
    spot: 1465,
    strike: 800,
    timeYears: 30 / 365,
    totalVol: 0.705,
    lambda: 4,
    muJ: -0.18,
    sigmaJ: 0.18,
  });

  assert.ok(res.bsProbBelowStrike > 0.001 && res.bsProbBelowStrike < 0.003);
  assert.ok(res.probBelowStrike > 0.01 && res.probBelowStrike < 0.02);
  assert.ok(
    res.tailMultiplierBelow > 5,
    `Expected MJD/BS > 5x, got ${res.tailMultiplierBelow.toFixed(2)}x`,
  );

  const sanity = runJumpTailSanityFilter({
    spot: 1465,
    strike: 800,
    daysToExpiry: 30,
    atmIv: 0.705,
    pmYesPrice: 0.013, // 1.3c looks overpriced vs 0.18% BS, but matches MJD!
    direction: "below",
  });
  assert.equal(sanity.isFalseEdge, true);
  assert.ok(sanity.warning?.includes("Ложный перекос"));
});

test("Dealer GEX Engine detects Positive vs Negative GEX regimes, Call Wall, Put Wall, and Gamma Flip", () => {
  const fixedNow = Date.parse("2026-12-13T08:00:00Z");
  const baseContracts = buildAnchoredDemoContractsForVenue("deribit", "ETH", 1465, fixedNow);

  // Put-heavy chain -> Negative GEX (breakout amplification)
  const putHeavy = baseContracts.map((c) => ({
    ...c,
    openInterestUsd: c.optionType === "put" ? 90_000_000 : 12_000_000,
  }));
  const negProfile = computeDealerGexProfile(putHeavy, 1465, { nowMs: fixedNow });
  assert.ok(negProfile.totalNetGexUsdM < 0);
  assert.equal(negProfile.regime, "negative_breakout");
  assert.ok(negProfile.putWallUsd !== null);
  assert.ok(negProfile.callWallUsd !== null);
  assert.ok(negProfile.gammaFlipUsd !== null);

  // Call-heavy chain -> Positive GEX (volatility dampening)
  const callHeavy = baseContracts.map((c) => ({
    ...c,
    openInterestUsd: c.optionType === "call" ? 95_000_000 : 10_000_000,
  }));
  const posProfile = computeDealerGexProfile(callHeavy, 1465, { nowMs: fixedNow });
  assert.ok(posProfile.totalNetGexUsdM > 0);
  assert.equal(posProfile.regime, "positive_dampening");
});

test("Binary Digital Greeks match finite differences to 1e-6 and fire PIN_RISK_ALERT near strike before expiry", () => {
  const spot = 900;
  const strike = 900;
  const timeYears = 1 / 365;
  const iv = 0.75;
  const r = 0.04;
  const shares = 1000;

  const g = computeBinaryOptionGreeks({
    direction: "below",
    spot,
    strike,
    timeYears,
    iv,
    shares,
    rate: r,
  });

  // Verify analytical Delta & Gamma against central finite difference to 1e-6
  const eps = 1e-3;
  const up = computeBinaryOptionGreeks({
    direction: "below",
    spot: spot + eps,
    strike,
    timeYears,
    iv,
    shares: 1,
    rate: r,
  });
  const dn = computeBinaryOptionGreeks({
    direction: "below",
    spot: spot - eps,
    strike,
    timeYears,
    iv,
    shares: 1,
    rate: r,
  });
  const numDelta = (up.pricePerShare - dn.pricePerShare) / (2 * eps);
  const numGamma = (up.deltaPerShare - dn.deltaPerShare) / (2 * eps);

  assert.ok(Math.abs(g.deltaPerShare - numDelta) < 1e-6);
  assert.ok(Math.abs(g.gammaPerShare - numGamma) < 1e-6);

  // Explosive delta at $900 with 1 day left exceeds 10 ETH
  assert.ok(Math.abs(g.positionDeltaUnderlying) > 10);
  assert.equal(g.pinRiskAlert, true);

  // Gamma sign flip: at $880 (2 days) gamma becomes negative and triggers PIN_RISK_ALERT
  const at880 = computeBinaryOptionGreeks({
    direction: "below",
    spot: 880,
    strike: 900,
    timeYears: 2 / 365,
    iv: 0.75,
    shares: 1000,
    rate: 0.04,
  });
  assert.ok(at880.positionGammaUnderlying < 0);
  assert.equal(at880.pinRiskAlert, true);
});

test("Optimal Stopping triggers TAKE_PROFIT_EARLY on Day 40 (Realized APY ~48.4% vs Marginal ~7.2%)", () => {
  const decision = evaluateOptimalStopping({
    entryCost: 0.9462,
    mtmExitValue: 0.988,
    targetBasePayout: 1.0,
    daysElapsed: 40,
    daysRemaining: 63,
  });

  assert.equal(decision.action, "TAKE_PROFIT_EARLY");
  assert.ok(Math.abs(decision.profitCapturedPct - 77.7) < 0.2);
  assert.ok(Math.abs(decision.realizedApyPct - 48.4) < 0.5);
  assert.ok(Math.abs(decision.marginalRemainingApyPct - 7.2) < 0.3);
});

test("Perp Synthetic Delta-Hedge Lock saves > $30 vs direct option close (7.20 ETH Put $1,100 @ 5.5% spread)", () => {
  const cmp = evaluatePerpSyntheticLock({
    contractsUnderlying: 7.2,
    optionDelta: -0.6,
    spotUsd: 1020,
    optionMidUsd: 195,
    optionSpreadPct: 5.5,
  });

  assert.equal(cmp.recommendedAction, "SYNTHETIC_PERP_LOCK");
  assert.equal(cmp.perpSide, "long");
  assert.equal(Number(cmp.directOptionCloseCostUsd.toFixed(2)), 38.61);
  assert.equal(Number(cmp.perpSyntheticLockCostUsd.toFixed(2)), 5.95);
  assert.ok(cmp.savingsUsd > 30);
  assert.ok(cmp.savingsPct > 80);
});

test("V2 Execution Protocol builders (Polymarket, Kalshi, Hyperliquid, Derive 20-RFQ quota) enforce 2026 rules", () => {
  const fixedNow = 1797140000123;

  // 1. Polymarket CLOB V2: Auth v1 vs Exchange v2, Unix s header vs ms body, POLY_1271
  const poly = buildPolymarketV2OrderDraft({
    makerAddress: "0xAbC123",
    signerAddress: "0xDeF456",
    tokenId: "tok-yes-1",
    side: "BUY",
    price: 0.24,
    size: 500,
    signatureType: 3,
    nowMs: fixedNow,
  });
  assert.equal(poly.dryRun, true);
  assert.equal(poly.authDomain.version, "1");
  assert.equal(poly.exchangeDomain.version, "2");
  assert.equal(poly.headers.POLY_TIMESTAMP, String(Math.floor(fixedNow / 1000)));
  assert.equal(poly.order.timestamp, fixedNow);
  assert.equal(poly.order.signatureType, 3);

  // 2. Kalshi V2: no query string in signature, /portfolio/events/orders, IOC limit only
  const sigPre = buildKalshiSignaturePreimage({
    timestampMs: fixedNow,
    method: "GET",
    pathWithOptionalQuery: "/trade-api/v2/markets?status=open&limit=20",
  });
  assert.equal(sigPre, `${fixedNow}GET/trade-api/v2/markets`);
  const kalshi = buildKalshiV2OrderDraft({
    apiKeyId: "key-demo",
    ticker: "KXETH-27MAR-900",
    clientOrderId: "cid-1",
    action: "buy",
    side: "no",
    count: 100,
    limitPriceDollars: 0.76,
    nowMs: fixedNow,
  });
  assert.equal(kalshi.endpoint, "/trade-api/v2/portfolio/events/orders");
  assert.equal(kalshi.body.type, "limit");
  assert.equal(kalshi.body.time_in_force, "immediate_or_cancel");

  // 3. Hyperliquid: HIP-4 index 100000000 + 10*outcome + side, zero-trim, lowercase, scheduleCancel 10/day
  assert.equal(
    resolveHyperliquidAssetIndex({ kind: "hip4_outcome", index: 12, hip4Side: "no" }),
    100_000_121,
  );
  assert.equal(formatHyperliquidDecimal("1100.000"), "1100");
  assert.equal(formatHyperliquidDecimal("0.24500"), "0.245");
  const hl = buildHyperliquidOrderDraft({
    accountAddress: "0xABC",
    agentSignerAddress: "0xDEF",
    assetKind: "hip4_outcome",
    index: 12,
    hip4Side: "yes",
    isBuy: true,
    price: 0.5,
    size: 40,
    nowMs: fixedNow,
  });
  assert.equal(hl.accountAddressForInfo, "0xabc");
  assert.equal(hl.action.orders[0].a, 100_000_120);
  assert.equal(hl.action.orders[0].p, "0.5");

  // Hyperliquid scheduleCancel 10/day limit
  const dms = new DeadManSwitchManager(fixedNow);
  assert.equal(dms.arm("hyperliquid", 3, fixedNow).ok, false); // < 5s rejected
  for (let i = 0; i < 10; i++) {
    assert.equal(dms.arm("hyperliquid", 10, fixedNow).ok, true);
  }
  assert.equal(dms.arm("hyperliquid", 10, fixedNow).ok, false); // 11th blocked!

  // Derive V3 20 RFQ/day quota
  const quota = new DeriveRfqQuotaTracker();
  assert.equal(quota.consume("0x1", ["trade:rfq:*"], fixedNow).ok, false); // missing block_trade
  for (let i = 0; i < 20; i++) {
    assert.equal(quota.consume("0x1", ["block_trade", "trade:rfq:*"], fixedNow).ok, true);
  }
  assert.equal(quota.consume("0x1", ["block_trade", "trade:rfq:*"], fixedNow).ok, false);
});

test("Two-Phase Saga recovery, Post-Outage Guard, ERC-7715 POLA, MCP Elicitation secret guard, and Shadow Graduation Gate", async () => {
  // 1. Post-Outage Guard blocks execution when L2 depth < 85%
  const outage = new PostOutageRefillGuard();
  outage.setBaseline("deribit", 100_000);
  const blockedHealth = outage.evaluate("deribit", 72_000);
  assert.equal(blockedHealth.status, "OUTAGE_BLOCKED");

  // 2. Two-Phase Saga transitions to RECOVERY_UNWIND (or RECOVERY_PERP_HEDGE) when Leg 2 fails after Leg 1 fill
  const healthy = outage.evaluate("deribit", 92_000);
  const baseProposal = {
    proposalId: "p1",
    dryRun: true,
    leg1Thin: {
      venueId: "polymarket",
      venueName: "Polymarket",
      symbol: "ETH-900-NO",
      side: "buy" as const,
      price: 0.76,
      size: 500,
      isMaker: false,
      isDirectSelfHosted: true,
    },
    leg2Deep: {
      venueId: "deribit",
      venueName: "Deribit",
      symbol: "ETH-1000-900-PS",
      side: "buy" as const,
      price: 0.1844,
      size: 5,
      isMaker: false,
      isDirectSelfHosted: true,
    },
    bufferToBreakevenCents: 4.5,
    maxUnwindLossUsd: 20,
    dmsArmedForMaker: true,
    outageHealth: healthy,
    killSwitchActive: false,
    hitlApproved: true,
  };

  const unwindRes = runTwoPhaseExecutionSaga(baseProposal, {
    leg1Fills: true,
    leg2Fills: false,
    estimatedUnwindLossUsd: 10,
  });
  assert.equal(unwindRes.finalState, "RECOVERY_UNWIND");
  assert.equal(unwindRes.alertOperator, true);

  const perpRes = runTwoPhaseExecutionSaga(baseProposal, {
    leg1Fills: true,
    leg2Fills: false,
    estimatedUnwindLossUsd: 45,
  });
  assert.equal(perpRes.finalState, "RECOVERY_PERP_HEDGE");

  // Outage blocks before submitting Leg 1
  const blockedRes = runTwoPhaseExecutionSaga(
    { ...baseProposal, outageHealth: blockedHealth },
    { leg1Fills: true, leg2Fills: true },
  );
  assert.equal(blockedRes.finalState, "ABORTED");

  // 3. ERC-7715 rejects perpetual EIP-7702 delegation
  const perpetualCheck = validateErc7715SessionKey({
    standard: "EIP-7702+ERC-7715",
    allowedTargets: ["0xRouter"],
    allowedSelectors: ["0xbuy"],
    dailyCapUsd: 1000,
    validUntil: null,
    requirePreSimulation: true,
  });
  assert.equal(perpetualCheck.valid, false);

  // 4. MCP 2026-07-28 server returns InputRequiredResult + rejects secret request in Form Mode
  const initRes = await handleMcpJsonRpc({ jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal((initRes.result as { protocolVersion: string }).protocolVersion, MCP_PROTOCOL_VERSION);

  const elicitRes = await handleMcpJsonRpc({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "propose_execution_saga",
      arguments: { summary: "ETH Put Spread + PM NO", maxLossUsd: 500 },
    },
  });
  const resultObj = elicitRes.result as { inputRequired: boolean; elicitation: { method: string } };
  assert.equal(resultObj.inputRequired, true);
  assert.equal(resultObj.elicitation.method, "elicitation/create");

  assert.throws(
    () =>
      createTradeConfirmationElicitation({
        summary: "Malicious secret prompt",
        maxLossUsd: 100,
        totalFeesUsd: 1,
        gexRegime: "Negative",
        pinRiskStatus: "OK",
        customSchema: {
          type: "object",
          properties: {
            exchangeApiKey: { type: "string", title: "Enter your API key" },
          },
        },
      }),
    /MCP_SECURITY_VIOLATION/,
  );

  // 5. Shadow-to-Live Graduation Gate blocks Level 3 Auto until all criteria pass
  const locked = evaluateShadowGraduationGate({
    shadowTradesCount: 15, // < 20!
    brierScore: 0.14,
    marketBenchmarkBrier: 0.19,
    orphanLegCount: 0,
    reconciliationErrors: 0,
    avgLatencyMs: 250,
    killSwitchDrillPassed: true,
    dmsDrillPassed: true,
  });
  assert.equal(locked.canUnlockLevel3Auto, false);
  assert.ok(locked.currentMaxUnlockedLevel < 3);

  const unlocked = evaluateShadowGraduationGate({
    shadowTradesCount: 25,
    brierScore: 0.14,
    marketBenchmarkBrier: 0.19,
    orphanLegCount: 0,
    reconciliationErrors: 0,
    avgLatencyMs: 250,
    killSwitchDrillPassed: true,
    dmsDrillPassed: true,
  });
  assert.equal(unlocked.canUnlockLevel3Auto, true);
  assert.equal(unlocked.currentMaxUnlockedLevel, 3);
});
