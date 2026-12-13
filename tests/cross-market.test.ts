import test from "node:test";
import assert from "node:assert/strict";
import {
  assessResolutionCompatibility,
  calculateKellySizing,
  calculatePmFee,
  calculateVolatilityShield,
  computeSuperReplicationEconomics,
  evaluateMultiOutcomeSetArbitrage,
  extractProbabilityBenchmark,
  scanSuperReplicationLocks,
  type NormalizedPredictionContract,
} from "../packages/quant-engine";
import {
  encodeHyperliquidHip4Outcome,
  extractPolymarketTokenIds,
  invertLimitlessYesBook,
  parseCryptoQuestionTerms,
  parseKalshiOrderbookFp,
} from "../lib/prediction-markets/parsers";
import { buildAnchoredDemoContractsForVenue } from "../lib/venues/demo-snapshot";

test("Breeden-Litzenberger vs One-Touch Reflection Principle (ETH $1,465, K=$900, 75d & 103d): ratio is 2.0x-2.5x", () => {
  const b75 = extractProbabilityBenchmark({
    spot: 1465,
    strike: 900,
    daysToExpiry: 75,
    atmIv: 0.705,
    direction: "below",
  });
  const b103 = extractProbabilityBenchmark({
    spot: 1465,
    strike: 900,
    daysToExpiry: 103,
    atmIv: 0.705,
    direction: "below",
  });

  assert.ok(b75.europeanProb > 0.05 && b75.europeanProb < 0.16);
  assert.ok(b75.oneTouchProb > b75.europeanProb * 2);
  assert.ok(
    b75.oneTouchToEuropeanRatio >= 2.0 && b75.oneTouchToEuropeanRatio <= 2.5,
    `Expected 75d OneTouch/European ratio in [2.0, 2.5], got ${b75.oneTouchToEuropeanRatio.toFixed(3)}`,
  );

  assert.ok(b103.europeanProb > b75.europeanProb);
  assert.ok(
    b103.oneTouchToEuropeanRatio >= 2.0 && b103.oneTouchToEuropeanRatio <= 2.5,
    `Expected 103d OneTouch/European ratio in [2.0, 2.5], got ${b103.oneTouchToEuropeanRatio.toFixed(3)}`,
  );
});

test("Super-Replication Golden Middle Jackpot (Put Spread $1000/$900 $0.1844 + PM NO $0.7618): +5.68% min (~21.6% APY) and +111.4% middle jackpot", () => {
  const econ = computeSuperReplicationEconomics({
    spreadPerDollarTaker: 0.1844,
    spreadPerDollarMaker: 0.175,
    pmNoAsk: 0.76,
    pmNoMakerPrice: 0.755,
    pmTakerFeePerDollar: 0.0018,
    pmMakerFeePerDollar: 0,
    daysToExpiry: 103,
    spreadWidthUsd: 100,
    riskFreeApyPct: 4,
  });

  assert.equal(Number(econ.taker.lockCost.toFixed(4)), 0.9462);
  assert.equal(econ.taker.isProfitable, true);
  assert.ok(
    Math.abs(econ.taker.guaranteedMinProfitPct - 5.6859) < 0.02,
    `Expected ~5.68% guaranteed min profit, got ${econ.taker.guaranteedMinProfitPct}`,
  );
  assert.ok(
    Math.abs(econ.taker.grossApyPct - 21.6) < 0.3,
    `Expected ~21.6% gross APY, got ${econ.taker.grossApyPct}`,
  );
  assert.ok(
    Math.abs(econ.taker.goldenMiddleJackpotRoiPct - 111.36) < 0.15,
    `Expected ~111.4% golden middle jackpot ROI, got ${econ.taker.goldenMiddleJackpotRoiPct}`,
  );
  // Maker mode must be even more profitable than Taker
  assert.ok(econ.maker.guaranteedMinProfitPct > econ.taker.guaranteedMinProfitPct);
});

test("Kalshi fee kill proof (30c + 33c + 33c = 96c on 100 contracts): Taker = -$0.57, Maker = +$4.00", () => {
  const taker = evaluateMultiOutcomeSetArbitrage([0.3, 0.33, 0.33], 100, "kalshi", "taker");
  const maker = evaluateMultiOutcomeSetArbitrage([0.3, 0.33, 0.33], 100, "kalshi", "maker");

  assert.equal(Number(taker.totalFeeUsd.toFixed(2)), 4.57);
  assert.equal(Number(taker.netProfitUsd.toFixed(2)), -0.57);

  assert.equal(maker.totalFeeUsd, 0);
  assert.equal(Number(maker.netProfitUsd.toFixed(2)), 4.0);
});

test("Opinion $0.25 taker fee floor triggers on $10 trade at 50c (2.5% effective rate)", () => {
  // $10 notional at 50c = 20 shares
  const fee = calculatePmFee({
    takerFeeModel: "opinion",
    mode: "taker",
    price: 0.5,
    shares: 20,
    takerCategoryRate: 0.01,
    minFeeUsd: 0.25,
  });

  assert.equal(fee.floorTriggered, true);
  assert.equal(fee.feeUsd, 0.25);
  assert.equal(Number(fee.effectiveRatePct.toFixed(1)), 2.5);

  // Maker mode on Opinion is 0% (plus 50% rebate)
  const makerFee = calculatePmFee({
    takerFeeModel: "opinion",
    mode: "maker",
    price: 0.5,
    shares: 20,
    minFeeUsd: 0.25,
  });
  assert.equal(makerFee.feeUsd, 0);
});

test("Kalshi bid-only orderbook_fp parser, Hyperliquid HIP-4 encoding, Limitless inversion, and Polymarket v1/v2 tokens", () => {
  // Kalshi bid-only: best YES ask = 1 - best NO bid
  const kalshi = parseKalshiOrderbookFp({
    yes_dollars: [
      ["0.21", "150"],
      ["0.20", "400"],
    ],
    no_dollars: [
      ["0.76", "200"],
      ["0.74", "500"],
    ],
  });
  assert.equal(kalshi.yesBids[0].price, 0.21);
  assert.equal(kalshi.yesAsks[0].price, 0.24); // 1 - 0.76
  assert.equal(kalshi.noAsks[0].price, 0.79); // 1 - 0.21

  // Hyperliquid HIP-4 encoding = 10 * outcome + side
  const hlYes = encodeHyperliquidHip4Outcome(1, "yes");
  const hlNo = encodeHyperliquidHip4Outcome(1, "no");
  assert.equal(hlYes.encoding, 10);
  assert.equal(hlYes.bookCoin, "#10");
  assert.equal(hlYes.balanceCoin, "+10");
  assert.equal(hlNo.encoding, 11);
  assert.equal(hlNo.bookCoin, "#11");

  // Limitless YES-only inversion
  const lim = invertLimitlessYesBook(
    [{ price: 0.18, sizeShares: 300 }],
    [{ price: 0.2, sizeShares: 250 }],
  );
  assert.equal(lim.noAsks[0].price, 0.82); // 1 - 0.18
  assert.equal(lim.noBids[0].price, 0.8); // 1 - 0.20

  // Polymarket v1 & v2 token extraction
  const v1 = extractPolymarketTokenIds({ clobTokenIds: '["tokYes1","tokNo1"]' });
  assert.equal(v1?.protocolVersion, "v1");
  assert.equal(v1?.yesTokenId, "tokYes1");
  const v2 = extractPolymarketTokenIds({ positionIds: ["posYes2", "posNo2"] });
  assert.equal(v2?.protocolVersion, "v2");
  assert.equal(v2?.noTokenId, "posNo2");
});

test("Resolution Compatibility Guard blocks European Option + One-Touch PM (INCOMPATIBLE_PAYOFF) and flags >1h Pin Risk", () => {
  const expMs = Date.parse("2027-03-26T08:00:00Z");
  const incompatible = assessResolutionCompatibility({
    legAPayoffType: "european_close",
    legBPayoffType: "one_touch_hit",
    legAExpiryMs: expMs,
    legBExpiryMs: expMs,
    legAOracle: "Deribit 08:00 UTC TWAP",
    legBOracle: "Binance 1m Low",
  });
  assert.equal(incompatible.status, "INCOMPATIBLE_PAYOFF");
  assert.equal(incompatible.score, 0);
  assert.equal(incompatible.isArbitrageAllowed, false);

  // Confirm scanSuperReplicationLocks strictly excludes One-Touch contracts even if massively overpriced
  const fixedNow = Date.parse("2026-12-13T08:00:00Z");
  const options = buildAnchoredDemoContractsForVenue("bybit", "ETH", 1465, fixedNow);
  const oneTouchPm: NormalizedPredictionContract = {
    id: "pm:touch:test",
    venueId: "polymarket",
    venueName: "Polymarket Int",
    marketId: "touch-900",
    question: "Will ETH touch $900 before 2027-03-26?",
    asset: "ETH",
    strikePrice: 900,
    direction: "below",
    expiryUtc: "2027-03-26T08:00:00Z",
    expiryDate: "2027-03-26",
    payoffType: "one_touch_hit",
    oracleSource: "Binance 1m",
    resolutionRuleSummary: "One-Touch",
    yesBids: [{ price: 0.48, sizeShares: 1000 }],
    yesAsks: [{ price: 0.5, sizeShares: 1000 }],
    noBids: [{ price: 0.5, sizeShares: 1000 }],
    noAsks: [{ price: 0.52, sizeShares: 1000 }],
    makerFeeRate: 0,
    takerFeeModel: "polymarket",
    takerCategoryRate: 0.01,
    minOrderUsd: 1,
    minFeeUsd: 0,
    dataStatus: "demo_snapshot",
    fetchedAt: fixedNow,
  };
  const locks = scanSuperReplicationLocks({
    options,
    pmContracts: [oneTouchPm],
    spotUsd: 1465,
    budgetUsd: 500,
    nowMs: fixedNow,
  });
  assert.equal(locks.length, 0);

  // 4-hour expiry gap triggers QUASI_ARBITRAGE Pin Risk warning
  const pinRisk = assessResolutionCompatibility({
    legAPayoffType: "european_close",
    legBPayoffType: "european_close",
    legAExpiryMs: expMs,
    legBExpiryMs: expMs + 4 * 3_600_000,
    legAOracle: "Deribit 08:00 UTC TWAP",
    legBOracle: "Chainlink 12:00 UTC",
  });
  assert.equal(pinRisk.status, "QUASI_ARBITRAGE");
  assert.ok(pinRisk.score > 0 && pinRisk.score < 85);
});

test("Quarter-Kelly sizing (p=0.25, cost=0.16) yields ~10.7% Full Kelly and ~2.7% Quarter Kelly", () => {
  const kelly = calculateKellySizing({
    fairProb: 0.25,
    marketCost: 0.16,
    bankrollUsd: 1000,
  });

  assert.equal(kelly.isPositiveEv, true);
  assert.ok(Math.abs(kelly.evPct - 56.25) < 0.1);
  assert.ok(Math.abs(kelly.fullKellyPct - 10.71) < 0.05);
  assert.ok(Math.abs(kelly.quarterKellyPct - 2.68) < 0.05);
});

test("Three-Leg Volatility Shield (Call $1800 + Put $1150 + PM Range @ 52c) eliminates flat loss ($0)", () => {
  const expMs = Date.parse("2027-02-26T08:00:00Z");
  const shield = calculateVolatilityShield({
    asset: "ETH",
    spotUsd: 1465,
    expiryDate: "2027-02-26",
    daysToExpiry: 75,
    optionVenueName: "Bybit",
    pmVenueName: "Polymarket Int",
    putStrike: 1150,
    callStrike: 1800,
    putAllInUsd: 60.73,
    callAllInUsd: 77.98, // total strangle = $138.71
    pmRangePrice: 0.52,
    atmIv: 0.705,
    optionExpiryMs: expMs,
    pmExpiryMs: expMs,
    pmOracle: "UMA / Binance 08:00 UTC",
  });

  assert.equal(Number(shield.strangleCostUsd.toFixed(2)), 138.71);
  assert.equal(Math.round(shield.rangeSharesN), 289);
  assert.equal(Number(shield.rangeCostUsd.toFixed(2)), 150.27);
  assert.equal(shield.flatNetProfitUsd, 0);
  assert.equal(Math.round(shield.breakoutLowerUsd), 861);
  assert.equal(Math.round(shield.breakoutUpperUsd), 2089);
});

test("parseCryptoQuestionTerms handles <= / >= symbols, One-Touch with dates, and Decimal complements", () => {
  const euroBelow = parseCryptoQuestionTerms("Will ETH close <= $900 on 2027-03-26?");
  assert.equal(euroBelow?.asset, "ETH");
  assert.equal(euroBelow?.direction, "below");
  assert.equal(euroBelow?.payoffType, "european_close");
  assert.equal(euroBelow?.strikePrice, 900);

  const touchWithDate = parseCryptoQuestionTerms("Will BTC hit $35,000 before Jan 29?");
  assert.equal(touchWithDate?.asset, "BTC");
  assert.equal(touchWithDate?.payoffType, "one_touch_hit");
  assert.equal(touchWithDate?.strikePrice, 35000);

  const avaxAbove = parseCryptoQuestionTerms("AVAX >= $40 on Mar 26?");
  assert.equal(avaxAbove?.asset, "AVAX");
  assert.equal(avaxAbove?.direction, "above");

  // Exact Decimal complement (1 - 0.14 = 0.86, 1 - 0.29 = 0.71) without float noise
  const book = parseKalshiOrderbookFp({
    yes_dollars: [["0.14", "100"]],
    no_dollars: [["0.29", "100"]],
  });
  assert.equal(book.noAsks[0].price, 0.86);
  assert.equal(book.yesAsks[0].price, 0.71);
});
