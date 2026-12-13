import test from "node:test";
import assert from "node:assert/strict";
import Decimal from "decimal.js";
import {
  blackScholesPrice,
  buildExecutionPlaybook,
  buildMarketImpliedDistribution,
  defaultEarlyExitIvShift,
  optimizeContractsForIntent,
  parseForecastDeterministic,
} from "../packages/quant-engine";
import { buildAnchoredDemoContractsForVenue } from "../lib/venues/demo-snapshot";

test("Market-Implied Distribution (SSVI): monotone CDF, ordered quantiles, One-Touch >= European Close", () => {
  const nowMs = Date.parse("2026-12-13T08:00:00Z");
  const contracts = [
    ...buildAnchoredDemoContractsForVenue("deribit", "ETH", 1465, nowMs),
    ...buildAnchoredDemoContractsForVenue("bybit", "ETH", 1465, nowMs),
    // Include BTC contracts to verify asset filtering does not pollute ETH surface
    ...buildAnchoredDemoContractsForVenue("deribit", "BTC", 55000, nowMs),
  ];

  const intent = parseForecastDeterministic(
    "ETH drops to $900 in 80 days, budget $500",
    { ETH: 1465 },
    nowMs,
  );

  const dist = buildMarketImpliedDistribution({
    contracts,
    intent,
    breakevenUsd: 1030,
    nowMs,
  });

  assert.equal(dist.asset, "ETH");
  assert.equal(dist.surfaceSource, "ssvi");
  assert.equal(dist.points.length, 49);

  // Strict CDF monotonicity
  for (let i = 1; i < dist.points.length; i++) {
    assert.ok(
      dist.points[i].cdfPct >= dist.points[i - 1].cdfPct,
      `CDF must be monotone at idx ${i}: ${dist.points[i - 1].cdfPct} -> ${dist.points[i].cdfPct}`,
    );
  }

  // Ordered quantiles around ETH spot $1,465
  assert.ok(dist.p10Usd < dist.p25Usd);
  assert.ok(dist.p25Usd < dist.p50Usd);
  assert.ok(dist.p50Usd < dist.p75Usd);
  assert.ok(dist.p75Usd < dist.p90Usd);
  assert.ok(dist.p10Usd > 300 && dist.p90Usd < 6000);

  // Reflection principle: touching target before horizon is strictly >= closing beyond target
  assert.ok(
    dist.probTouchTargetPct >= dist.probReachTargetClosePct,
    `Touch (${dist.probTouchTargetPct}%) must be >= close (${dist.probReachTargetClosePct}%)`,
  );
  assert.ok(dist.probReachTargetClosePct > 1 && dist.probReachTargetClosePct < 45);
  assert.ok(dist.expectedMove1SigmaPct > 10 && dist.expectedMove1SigmaPct < 80);
  assert.ok(dist.probBreakevenPct !== null && dist.probBreakevenPct >= dist.probReachTargetClosePct);
});

test("Market-Implied Distribution: falls back cleanly to bs_atm when chain is empty and supports bullish BTC target", () => {
  const nowMs = Date.parse("2026-12-13T08:00:00Z");
  const intent = parseForecastDeterministic(
    "BTC rises to $70000 in 30 days, budget $1000",
    { BTC: 55000 },
    nowMs,
  );

  const dist = buildMarketImpliedDistribution({
    contracts: [],
    intent,
    nowMs,
  });

  assert.equal(dist.surfaceSource, "bs_atm");
  assert.equal(dist.direction, "bullish");
  assert.ok(dist.probTouchTargetPct >= dist.probReachTargetClosePct);
  assert.ok(dist.p10Usd < dist.p50Usd && dist.p50Usd < dist.p90Usd);
});

test("Execution Playbook: Decimal-exact budget split, GEX-adaptive weights, and accurate 2x midpoint spot", () => {
  const nowMs = Date.parse("2026-12-13T08:00:00Z");
  const contracts = [
    ...buildAnchoredDemoContractsForVenue("deribit", "ETH", 1465, nowMs),
    ...buildAnchoredDemoContractsForVenue("bybit", "ETH", 1465, nowMs),
  ];

  const intent = parseForecastDeterministic(
    "ETH drops to $900 in 80 days, budget $333",
    { ETH: 1465 },
    nowMs,
  );

  const opt = optimizeContractsForIntent(contracts, intent, { nowMs });
  const lead = opt.cards[0]?.valuation;
  assert.ok(lead, "Lead recommendation must exist");

  const negBook = buildExecutionPlaybook({
    valuation: lead,
    intent,
    gexRegime: "negative_breakout",
  });
  assert.deepEqual(
    negBook.tranches.map((t) => t.allocationPct),
    [50, 30, 20],
  );

  const posBook = buildExecutionPlaybook({
    valuation: lead,
    intent,
    gexRegime: "positive_dampening",
  });
  assert.deepEqual(
    posBook.tranches.map((t) => t.allocationPct),
    [35, 40, 25],
  );

  // Decimal-exact cent conservation across all 3 tranches
  for (const pb of [negBook, posBook]) {
    const sum = pb.tranches.reduce(
      (acc, t) => acc.plus(new Decimal(t.budgetUsd)),
      new Decimal(0),
    );
    assert.equal(
      sum.toDecimalPlaces(2).toNumber(),
      new Decimal(pb.totalBudgetUsd).toDecimalPlaces(2).toNumber(),
    );
    assert.ok(pb.trancheBlendedAvgPriceUsd <= pb.lumpSumAllInPriceUsd + 0.01);
    assert.ok(pb.positionThetaUsdPerDay <= 0);
    assert.ok(pb.thetaCliffDay >= 1 && pb.thetaCliffDay < Math.round(lead.daysToExpiry));
  }

  // Verify bisection 2x midpoint take-profit spot actually reprices option to ~2x entry price
  if (negBook.doubleUpSpotAtMidpointUsd !== null) {
    const c = lead.contract;
    const spot = c.spotIndexUsd || intent.currentSpot;
    const markIv = c.markIv && c.markIv > 0.05 ? c.markIv : 0.7;
    const earlyExitIv = Math.max(
      0.15,
      markIv + defaultEarlyExitIvShift(spot, intent.targetPrice) * 0.5,
    );
    const remainingAtMid = Math.max(1, Math.round(lead.daysToExpiry) - negBook.midpointDay);
    const repriced = blackScholesPrice({
      spot: negBook.doubleUpSpotAtMidpointUsd,
      strike: c.strike,
      timeYears: remainingAtMid / 365,
      iv: earlyExitIv,
      optionType: c.optionType,
    }).price;
    const target2x = lead.execution.allInPricePerContractUsd * 2;
    const relErr = Math.abs(repriced - target2x) / target2x;
    assert.ok(
      relErr < 0.03,
      `Midpoint 2x spot $${negBook.doubleUpSpotAtMidpointUsd} should reprice near $${target2x.toFixed(2)}, got $${repriced.toFixed(2)} (err ${(relErr * 100).toFixed(2)}%)`,
    );
  }
});
