import test from "node:test";
import assert from "node:assert/strict";
import {
  VENUE_FEE_SCHEDULES,
  buildPayoffCurve,
  buildPayoffMatrix,
  calculatePerContractTakerFee,
  calculateTradeTakerFee,
  evaluateContractForIntent,
  normalizeSettlement,
  optimizeContractsForIntent,
  parseForecastDeterministic,
  sweepOrderbookForBudget,
  type NormalizedOptionContract,
} from "../packages/quant-engine";
import { buildAnchoredDemoContractsForVenue } from "../lib/venues/demo-snapshot";

test("ETH $1,465 -> $900 / 80d / $500: Put $900 (75d) triggers -100% trap and optimizer picks $1,100-$1,300 with BS early exit", () => {
  const fixedNowMs = Date.parse("2026-12-13T08:00:00Z");
  const intent = parseForecastDeterministic(
    "Эфириум через 80 дней будет стоить 900 долларов, бюджет 500$",
    { ETH: 1465 },
    fixedNowMs,
  );

  assert.equal(intent.asset, "ETH");
  assert.equal(intent.currentSpot, 1465);
  assert.equal(intent.targetPrice, 900);
  assert.equal(intent.horizonDays, 80);
  assert.equal(intent.budgetUsd, 500);
  assert.equal(intent.direction, "bearish");

  // Build deterministic venue chain anchored to ETH = $1,465 (includes 75d & 103d expiries and strikes $900..$1,300)
  const contracts: NormalizedOptionContract[] = [
    ...buildAnchoredDemoContractsForVenue("deribit", "ETH", 1465, fixedNowMs),
    ...buildAnchoredDemoContractsForVenue("bybit", "ETH", 1465, fixedNowMs),
    ...buildAnchoredDemoContractsForVenue("okx", "ETH", 1465, fixedNowMs),
    ...buildAnchoredDemoContractsForVenue("paradex", "ETH", 1465, fixedNowMs),
  ];

  // Check Put $900 expiring in 75d (2027-02-26) -> Strike == Target trap => -100% ROI
  const put900At75d = contracts.find(
    (c) =>
      c.venueId === "bybit" &&
      c.optionType === "put" &&
      c.strike === 900 &&
      c.expiryDate === "2027-02-26",
  );
  assert.ok(put900At75d, "Expected ETH Put $900 on 2027-02-26 (75d)");

  const trapEval = evaluateContractForIntent(put900At75d, intent, { nowMs: fixedNowMs });
  assert.equal(trapEval.isStrikeTargetTrap, true);
  assert.equal(trapEval.valuationMode, "expiry_intrinsic");
  assert.equal(trapEval.exitOptionPriceUsd, 0);
  assert.equal(Math.round(trapEval.settlement.usdRoiPct), -100);

  // Run full optimizer
  const opt = optimizeContractsForIntent(contracts, intent, { nowMs: fixedNowMs });
  assert.equal(opt.trapAdvisory.triggered, true);
  assert.equal(opt.cards.length, 3);

  // Every recommended card must avoid the Strike=Target trap and produce positive Net ROI
  for (const card of opt.cards) {
    assert.equal(card.valuation.isStrikeTargetTrap, false);
    assert.ok(
      card.valuation.contract.strike > 900,
      `Expected strike > $900, got $${card.valuation.contract.strike}`,
    );
    assert.ok(
      card.valuation.settlement.usdRoiPct > 0,
      `Expected positive Net ROI for ${card.tier}, got ${card.valuation.settlement.usdRoiPct}%`,
    );
  }

  // Check Black-Scholes early exit on 103d expiry (2027-03-26 > 80d target)
  const put1100At103d = contracts.find(
    (c) =>
      c.venueId === "bybit" &&
      c.optionType === "put" &&
      c.strike === 1100 &&
      c.expiryDate === "2027-03-26",
  );
  assert.ok(put1100At103d, "Expected ETH Put $1,100 on 2027-03-26 (103d)");
  const earlyExitEval = evaluateContractForIntent(put1100At103d, intent, { nowMs: fixedNowMs });
  assert.equal(earlyExitEval.valuationMode, "bs_early_exit");
  assert.ok(earlyExitEval.remainingDaysAfterTarget > 20);
  assert.ok(
    earlyExitEval.exitOptionPriceUsd > 200,
    "Early exit BS value must exceed intrinsic $200 due to remaining 23 days of time value",
  );
  assert.ok(earlyExitEval.settlement.usdRoiPct > 100);

  // Verify Payoff Curve & Matrix generators
  const curve = buildPayoffCurve(earlyExitEval, intent, 80, { nowMs: fixedNowMs });
  assert.ok(curve.length >= 40);
  const matrix = buildPayoffMatrix(earlyExitEval, intent, { nowMs: fixedNowMs });
  assert.ok(matrix.prices.length >= 5);
  assert.ok(matrix.dates.length >= 4);
});

test("Venue fee caps match December 2026 rules for all venues", () => {
  const btcSpot = 47750;
  const cheapOption = 50; // Deep OTM where every cap triggers
  const expensiveOption = 500; // ITM/ATM where notional rate applies

  // Paradex retail: 0%
  const paradex = calculatePerContractTakerFee(btcSpot, cheapOption, VENUE_FEE_SCHEDULES.paradex);
  assert.equal(paradex.feePerContractUsd, 0);

  // Delta India: 0.01% notional ($4.775), cap 3.5% ($1.75 on $50)
  const deltaCheap = calculatePerContractTakerFee(btcSpot, cheapOption, VENUE_FEE_SCHEDULES.delta);
  assert.equal(deltaCheap.capTriggered, true);
  assert.equal(Number(deltaCheap.feePerContractUsd.toFixed(2)), 1.75);
  const deltaExp = calculatePerContractTakerFee(btcSpot, expensiveOption, VENUE_FEE_SCHEDULES.delta);
  assert.equal(deltaExp.capTriggered, false);
  assert.equal(Number(deltaExp.feePerContractUsd.toFixed(2)), 4.78);

  // OKX & Bybit: 0.03% ($14.325), cap 7% ($3.50 on $50)
  for (const venueId of ["okx", "bybit"] as const) {
    const cheap = calculatePerContractTakerFee(btcSpot, cheapOption, VENUE_FEE_SCHEDULES[venueId]);
    assert.equal(cheap.capTriggered, true);
    assert.equal(Number(cheap.feePerContractUsd.toFixed(2)), 3.5);
    const exp = calculatePerContractTakerFee(btcSpot, expensiveOption, VENUE_FEE_SCHEDULES[venueId]);
    assert.equal(exp.capTriggered, false);
    assert.equal(exp.feePerContractUsd, 14.325);
  }

  // Binance: 0.024% promo ($11.46), cap 10% ($5.00 on $50)
  const binanceCheap = calculatePerContractTakerFee(btcSpot, cheapOption, VENUE_FEE_SCHEDULES.binance);
  assert.equal(binanceCheap.capTriggered, true);
  assert.equal(Number(binanceCheap.feePerContractUsd.toFixed(2)), 5.0);

  // Deribit, Aevo, Coincall: cap 12.5% ($6.25 on $50)
  for (const venueId of ["deribit", "aevo", "coincall"] as const) {
    const cheap = calculatePerContractTakerFee(btcSpot, cheapOption, VENUE_FEE_SCHEDULES[venueId]);
    assert.equal(cheap.capTriggered, true);
    assert.equal(Number(cheap.feePerContractUsd.toFixed(2)), 6.25);
  }

  // Derive V3 retail: cap 12.5% + $0.50 flat per trade
  const deriveTrade = calculateTradeTakerFee(btcSpot, cheapOption, 2, VENUE_FEE_SCHEDULES.derive);
  assert.equal(deriveTrade.capTriggered, true);
  assert.equal(deriveTrade.flatFeeUsd, 0.5);
  assert.equal(Number(deriveTrade.totalFeeUsd.toFixed(2)), 13.0); // 2 * $6.25 + $0.50
});

test("L2 VWAP sweep proves thin cheaper Best Ask loses All-In to deeper higher Best Ask", () => {
  const ethSpot = 1465;
  const budgetUsd = 500;

  // Venue A: Cheaper Best Ask ($96.00) but thin book (1.5 @ $96, 2.0 @ $99.50, 3.0 @ $104)
  const thin = sweepOrderbookForBudget({
    asks: [
      { priceUsd: 96.0, priceNative: 96.0, sizeContracts: 1.5 },
      { priceUsd: 99.5, priceNative: 99.5, sizeContracts: 2.0 },
      { priceUsd: 104.0, priceNative: 104.0, sizeContracts: 3.0 },
    ],
    bestBidUsd: 94.0,
    budgetUsd,
    spotIndexUsd: ethSpot,
    feeSchedule: VENUE_FEE_SCHEDULES.deribit,
    asset: "ETH",
  });

  // Venue B: Higher Best Ask ($97.50) but deep level 1 (15 ETH @ $97.50)
  const deep = sweepOrderbookForBudget({
    asks: [{ priceUsd: 97.5, priceNative: 97.5, sizeContracts: 15.0 }],
    bestBidUsd: 96.2,
    budgetUsd,
    spotIndexUsd: ethSpot,
    feeSchedule: VENUE_FEE_SCHEDULES.bybit,
    asset: "ETH",
  });

  assert.equal(Number(thin.vwapOptionPriceUsd.toFixed(2)), 99.79);
  assert.equal(Number(thin.allInPricePerContractUsd.toFixed(2)), 100.23);
  assert.equal(Number(thin.filledContracts.toFixed(3)), 4.989);
  assert.ok(thin.slippagePct > 3.9);

  assert.equal(Number(deep.vwapOptionPriceUsd.toFixed(2)), 97.5);
  assert.equal(Number(deep.allInPricePerContractUsd.toFixed(2)), 97.94);
  assert.equal(Number(deep.filledContracts.toFixed(3)), 5.105);
  assert.equal(deep.slippagePct, 0);

  // Proof: deep venue with higher Best Ask wins on All-In price and delivers more contracts
  assert.ok(deep.allInPricePerContractUsd < thin.allInPricePerContractUsd);
  assert.ok(deep.filledContracts > thin.filledContracts);

  // Wide spread (> 5%) triggers lowLiquidity warning
  const wideSpread = sweepOrderbookForBudget({
    asks: [{ priceUsd: 100, priceNative: 100, sizeContracts: 10 }],
    bestBidUsd: 90, // 10% spread
    budgetUsd: 500,
    spotIndexUsd: ethSpot,
    feeSchedule: VENUE_FEE_SCHEDULES.coincall,
    asset: "ETH",
  });
  assert.equal(wideSpread.lowLiquidity, true);
});

test("Inverse vs Linear settlement normalization preserves USD parity and surfaces coin ROI + warning", () => {
  // Put $1,200 bought for $97.91 at ETH $1,465; ETH drops to $900 -> $300 intrinsic payout
  const linear = normalizeSettlement({
    settlementType: "linear",
    settlementCurrency: "USDT",
    spotEntryUsd: 1465,
    spotExitUsd: 900,
    usdCost: 97.91,
    usdGrossPayout: 300,
    usdExitFee: 0,
  });

  const inverse = normalizeSettlement({
    settlementType: "inverse",
    settlementCurrency: "ETH",
    spotEntryUsd: 1465,
    spotExitUsd: 900,
    usdCost: 97.91,
    usdGrossPayout: 300,
    usdExitFee: 0,
  });

  assert.equal(Number(linear.usdRoiPct.toFixed(1)), 206.4);
  assert.equal(Number(inverse.usdRoiPct.toFixed(1)), 206.4);
  assert.equal(linear.coinRoiPct, null);
  assert.equal(linear.inverseWarning, null);

  assert.ok(inverse.coinRoiPct !== null);
  assert.equal(Number(inverse.coinRoiPct!.toFixed(1)), 398.8);
  assert.equal(Number(inverse.collateralUsdChangePct!.toFixed(1)), -38.6);
  assert.ok(inverse.inverseWarning && inverse.inverseWarning.includes("залог в этой монете"));
});

test("Cyrillic intent parser detects биткоин / 36 000 / 70 дней as bearish BTC", () => {
  const intent = parseForecastDeterministic(
    "идея уверен что биткоин будет стоить 36 000 или меньше через 70 дней - как мне оптимально поступить?",
    { BTC: 48300 },
  );
  assert.equal(intent.asset, "BTC");
  assert.equal(intent.targetPrice, 36000);
  assert.equal(intent.horizonDays, 70);
  assert.equal(intent.direction, "bearish");
});
