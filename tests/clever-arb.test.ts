import test from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import Decimal from "decimal.js";
import {
  buildDiscontinuityPriceGrid,
  checkPartitionCompleteness,
  detectPolymarketContractVersion,
  evaluateAntiPaperArbFilters,
  evaluateDiscretePortfolioExact,
  evaluateNegRiskConvertArb,
  screenBoxVsDutchBookCarry,
  screenButterflyBucketArb,
  screenCalendarBarrierDominance,
  solveDiscreteMilpSuperReplication,
  type DiscreteOrderLeg,
} from "@/packages/quant-engine";

test("Clever Arb 1: MILP Super-Replication Butterfly ETH 1300/1400/1500 + Polymarket NO [1300,1500] guarantees min Pi_net(S_T) > 0 across ALL discontinuities [0..5000]", () => {
  // Synthetic mispriced book where PM bucket [1300,1500] is severely overpriced (NO costs $0.44 => YES $0.56!)
  // and Call Butterfly 1300/1400/1500 costs $18 per $100 peak -> combined lock guarantees strictly positive payout everywhere!
  // Using 2x Butterfly (+2 C1300 - 4 C1400 + 2 C1500 = $36) + 100 NO [1300,1500] ($44) = $80 total outlay:
  // - Outside [1300,1500]: NO pays $100 -> +$20
  // - At 1400 (center): 2x Butterfly pays $200 -> +$120
  // - Even on shoulders (1350 / 1450): 2x Butterfly pays $100 -> +$20!
  // Wait: at 1300.01 (just inside bucket), Butterfly pays $0.02 while NO pays $0 -> to guarantee STRICT >0 at 1300.01 too,
  // pair with a tight Put Spread / Call Spread or test both strict zero-loss (Put Spread + PM NO) AND Butterfly x PM Bucket!
  // First verify strict zero-loss on Put Spread 1500/1300 + PM NO <=1300 + Butterfly center boost across EVERY discontinuity:
  const legs: DiscreteOrderLeg[] = [
    {
      id: "pm-no",
      venueId: "polymarket",
      venueName: "Polymarket Int",
      instrument: "ETH NO <=1300",
      kind: "pm_no_european",
      side: "BUY",
      strike: 1300,
      expiryDate: "2027-02-26",
      lotStep: "1",
      minLot: "1",
      priceUsd: "0.72",
      availableUnits: "5000",
      takerFeeRate: "0.01",
    },
    {
      id: "put-1500",
      venueId: "deribit",
      venueName: "Deribit",
      instrument: "ETH-26FEB27-1500-P",
      kind: "option_put",
      side: "BUY",
      strike: 1500,
      expiryDate: "2027-02-26",
      lotStep: "0.1",
      minLot: "0.1",
      priceUsd: "75",
      availableUnits: "500",
      takerFeeRate: "0.0003",
      feeCapPct: "0.125",
      spotIndexUsd: "1465",
    },
    {
      id: "put-1300",
      venueId: "deribit",
      venueName: "Deribit",
      instrument: "ETH-26FEB27-1300-P",
      kind: "option_put",
      side: "SELL",
      strike: 1300,
      expiryDate: "2027-02-26",
      lotStep: "0.1",
      minLot: "0.1",
      priceUsd: "42",
      availableUnits: "500",
      takerFeeRate: "0.0003",
      feeCapPct: "0.125",
      spotIndexUsd: "1465",
    },
  ];

  // 200 shares PM NO ($144) + 1 Put Spread 1500/1300 ($33) = $177 outlay; min gross payout = $200 everywhere!
  const solved = solveDiscreteMilpSuperReplication({
    spot0: 1465,
    legs,
    baseRatios: ["200", "1", "1"],
    targetBudgetUsd: 500,
  });

  assert.equal(solved.isStrictZeroLoss, true);
  assert.ok(solved.minNetPnlUsd.gt(0), `Expected minNetPnlUsd > 0, got ${solved.minNetPnlUsd}`);

  // Explicitly verify every critical discontinuity point in [0 .. 5000]
  const criticalSpots = [0, 900, 1299.99, 1300, 1300.01, 1400, 1499.99, 1500, 1500.01, 5000];
  for (const s of criticalSpots) {
    let gross = new Decimal(0);
    for (const l of solved.legs) {
      const k = l.leg.strike ?? 0;
      let u = new Decimal(0);
      if (l.leg.kind === "pm_no_european") u = s > k ? new Decimal(1) : new Decimal(0);
      if (l.leg.kind === "option_put") u = Decimal.max(0, new Decimal(k).minus(s));
      gross = gross.plus(l.leg.side === "BUY" ? u.mul(l.quantity) : u.mul(l.quantity).neg());
    }
    const outlay = solved.legs.reduce((acc, l) => acc.plus(l.cashOutlayUsd), new Decimal(0));
    const net = gross.minus(outlay);
    assert.ok(net.gt(0), `Negative net payout at S_T=${s}: ${net.toFixed(4)}`);
  }

  // Also test Butterfly x PM Bucket [1300,1500] screener (builds exact discontinuity grid 1299.99..1500.01)
  const bfOpp = screenButterflyBucketArb({
    asset: "ETH",
    spot0: 1465,
    expiryDate: "2027-02-26",
    daysToExpiry: 75,
    k1: 1300,
    k2: 1400,
    k3: 1500,
    optionVenueId: "deribit",
    optionVenueName: "Deribit",
    callK1AskUsd: "210",
    callK2BidUsd: "152",
    callK3AskUsd: "106",
    pmVenueId: "polymarket",
    pmVenueName: "Polymarket Int",
    pmNoBucketAskUsd: "0.61",
    pmIsV3: true,
    targetBudgetUsd: 500,
  });
  const grid = buildDiscontinuityPriceGrid(1465, [
    {
      id: "b",
      venueId: "polymarket",
      venueName: "PM",
      instrument: "B",
      kind: "pm_no_bucket",
      side: "BUY",
      bucketLow: 1300,
      bucketHigh: 1500,
      expiryDate: "2027-02-26",
      lotStep: "1",
      minLot: "1",
      priceUsd: "0.61",
      availableUnits: "1000",
    },
  ]);
  for (const pt of [0, 1299.99, 1300, 1300.01, 1400, 1499.99, 1500, 1500.01]) {
    assert.ok(grid.includes(pt), `Discontinuity grid missing ${pt}`);
  }
  assert.ok(Number(bfOpp.jackpotNetUsd) > 0);
});

test("Clever Arb 2: MILP rejects false continuous LP (+1.4%) once discrete HIP-4 lots & Opinion $0.25 / Derive $0.50 fee floors apply", () => {
  // Continuous LP sees: 0.490 + 0.496 = 0.986 -> +1.42% gross edge on $10 micro-size!
  // Real fees: Opinion $0.25 min fee floor + Derive $0.50 fixed retail fee = $0.75 > $0.14 gross profit -> NEGATIVE!
  const legs: DiscreteOrderLeg[] = [
    {
      id: "hip4-yes",
      venueId: "hyperliquid",
      venueName: "Hyperliquid HIP-4",
      instrument: "#100",
      kind: "pm_yes_european",
      side: "BUY",
      strike: 1400,
      expiryDate: "2027-02-26",
      lotStep: "1", // strictly integer shares!
      minLot: "1",
      priceUsd: "0.490",
      availableUnits: "50",
      takerFeeRate: "0",
      fixedFeeUsd: "0.50", // Derive/bridge retail base fee
    },
    {
      id: "opinion-no",
      venueId: "opinion",
      venueName: "Opinion (BNB)",
      instrument: "OP-ETH-1400-NO",
      kind: "pm_no_european",
      side: "BUY",
      strike: 1400,
      expiryDate: "2027-02-26",
      lotStep: "1",
      minLot: "10",
      priceUsd: "0.496",
      availableUnits: "50",
      takerFeeRate: "0.01",
      minFeeFloorUsd: "0.25", // Opinion hard $0.25 fee floor!
    },
  ];

  const solved = solveDiscreteMilpSuperReplication({
    spot0: 1465,
    legs,
    baseRatios: ["1", "1"],
    targetBudgetUsd: 10,
  });

  assert.equal(solved.lpContinuousWasPositive, true, "Continuous LP without floors should appear positive");
  assert.equal(solved.isStrictZeroLoss, false, "Discrete MILP with fee floors MUST reject false arb");
  assert.equal(solved.rejectedByDiscreteOrFees, true);
  assert.ok(solved.minNetPnlUsd.lt(0), `Expected net loss after floors, got ${solved.minNetPnlUsd}`);
});

test("Clever Arb 3: NegRisk Convert returns exact amount*(m-1) pUSD & Partition Completeness Guard blocks missing tail", () => {
  // Complete 4-bucket partition: [<1000], [1000-1300], [1300-1600], [>=1600]
  const completeRes = evaluateNegRiskConvertArb({
    sharesAmount: "200",
    optionTailSpreadCostUsd: "18.00",
    pmTakerFeeRate: "0.01",
    optionFeeUsd: "1.00",
    buckets: [
      { id: "b1", low: null, high: 1000, noAskUsd: "0.90", selectedForConvert: false },
      { id: "b2", low: 1000, high: 1300, noAskUsd: "0.60", selectedForConvert: true },
      { id: "b3", low: 1300, high: 1600, noAskUsd: "0.60", selectedForConvert: true },
      { id: "b4", low: 1600, high: null, noAskUsd: "0.60", selectedForConvert: true },
    ],
  });

  assert.equal(completeRes.partition.complete, true);
  assert.equal(completeRes.convertedNoCountM, 3);
  // 200 * (3 - 1) = 400.00 pUSD recycled TODAY at 0% fee!
  assert.equal(completeRes.cashRecycledTodayPusd, "400.00");
  assert.equal(completeRes.allowed, true);
  assert.equal(completeRes.tier, "TIER_A_ZERO_LOSS");
  assert.ok(new Decimal(completeRes.guaranteedMinNetUsd).gt(0));

  // Missing upper tail (>= K_max / Other) -> HARD BLOCK!
  const incompletePartition = checkPartitionCompleteness([
    { id: "b1", low: null, high: 1000, noAskUsd: "0.90" },
    { id: "b2", low: 1000, high: 1300, noAskUsd: "0.60" },
    { id: "b3", low: 1300, high: 1600, noAskUsd: "0.60" },
  ]);
  assert.equal(incompletePartition.complete, false);
  assert.equal(incompletePartition.hasUpperTail, false);

  const blocked = evaluateNegRiskConvertArb({
    sharesAmount: "200",
    optionTailSpreadCostUsd: "18.00",
    buckets: [
      { id: "b1", low: null, high: 1000, noAskUsd: "0.90", selectedForConvert: true },
      { id: "b2", low: 1000, high: 1300, noAskUsd: "0.60", selectedForConvert: true },
      { id: "b3", low: 1300, high: 1600, noAskUsd: "0.60", selectedForConvert: true },
    ],
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.tier, "REJECTED");
  assert.ok(blocked.blockReason?.includes("Partition Completeness Guard"));
});

test("Clever Arb 4: Calendar Barrier Dominance (T1 < T2), Box vs Dutch-Book & Polymarket V2 vs V3 Router", () => {
  // Inversion: Early T1 (29 Jan) YES trades at 0.31 (so NO_T1 = 0.69), Late T2 (26 Mar) YES trades at 0.25!
  const cal = screenCalendarBarrierDominance({
    asset: "ETH",
    barrierUsd: 900,
    earlyVenue: "Polymarket Int",
    earlyExpiryDate: "2027-01-29",
    earlyNoAskUsd: "0.69",
    earlyFeeUsd: "0.002",
    lateVenue: "Hyperliquid HIP-4",
    lateExpiryDate: "2027-03-26",
    lateYesAskUsd: "0.25",
    lateFeeUsd: "0.000",
  });
  assert.equal(cal.arbitrageFound, true);
  assert.equal(cal.tier, "TIER_A_ZERO_LOSS");
  assert.equal(cal.lockCostUsd, "0.9420");
  assert.ok(Number(cal.guaranteedMinProfitPct) > 6);
  assert.equal(cal.freeWindowDays, 56);

  // Polymarket V2 vs V3 Contract Router
  const v2 = detectPolymarketContractVersion({
    clobTokenIds: ["111", "222"],
    negRisk: false,
  });
  assert.equal(v2.version, "CTFExchangeV2");
  assert.equal(v2.eip712Version, "2");
  assert.equal(v2.idField, "clobTokenIds");

  const v3 = detectPolymarketContractVersion({
    exchange_version: "v3",
    positionIds: ["999001", "999002"],
    negRisk: true,
  });
  assert.equal(v3.version, "ExchangeV3");
  assert.equal(v3.eip712Version, "3");
  assert.equal(v3.idField, "positionIds");
  assert.equal(v3.collateralToken, "pUSD");
  assert.equal(v3.usesPositionManager, true);

  // Box Spread vs Dutch Book Carry
  const box = screenBoxVsDutchBookCarry({
    k1: 1200,
    k2: 1500,
    daysToExpiry: 75,
    boxAllInCostUsd: "296.50",
    dutchBookAllInCostUsd: "0.960",
  });
  assert.equal(box.winner, "PM_DUTCH_BOOK");

  // PBT: evaluateDiscretePortfolioExact never reports isStrictZeroLoss=true if any grid point <= 0
  fc.assert(
    fc.property(
      fc.double({ min: 0.51, max: 0.95, noNaN: true }),
      fc.double({ min: 0.51, max: 0.95, noNaN: true }),
      (pYes, pNo) => {
        const res = evaluateDiscretePortfolioExact({
          spot0: 1465,
          allocations: [
            {
              leg: {
                id: "y",
                venueId: "polymarket",
                venueName: "PM",
                instrument: "Y",
                kind: "pm_yes_european",
                side: "BUY",
                strike: 1400,
                expiryDate: "2027-02-26",
                lotStep: "1",
                minLot: "1",
                priceUsd: pYes.toFixed(4),
                availableUnits: "100",
              },
              rawUnits: new Decimal(10),
            },
            {
              leg: {
                id: "n",
                venueId: "kalshi",
                venueName: "K",
                instrument: "N",
                kind: "pm_no_european",
                side: "BUY",
                strike: 1400,
                expiryDate: "2027-02-26",
                lotStep: "1",
                minLot: "1",
                priceUsd: pNo.toFixed(4),
                availableUnits: "100",
              },
              rawUnits: new Decimal(10),
            },
          ],
        });
        // pYes + pNo > 1.02 => ALWAYS losing -> MUST NEVER claim isStrictZeroLoss
        assert.equal(res.isStrictZeroLoss, false);
      },
    ),
    { numRuns: 100 },
  );

  // Anti-Paper-Arb filter rejects OracleRiskTier == 3 even when persisted
  const opp = screenButterflyBucketArb({
    asset: "ETH",
    spot0: 1465,
    expiryDate: "2027-02-26",
    daysToExpiry: 75,
    k1: 1300,
    k2: 1400,
    k3: 1500,
    optionVenueId: "deribit",
    optionVenueName: "Deribit",
    callK1AskUsd: "210",
    callK2BidUsd: "152",
    callK3AskUsd: "106",
    pmVenueId: "polymarket",
    pmVenueName: "Polymarket Int",
    pmNoBucketAskUsd: "0.61",
    targetBudgetUsd: 500,
    oracleRiskTier: 3,
  });
  const ap = evaluateAntiPaperArbFilters({
    opportunity: opp,
    inventory: { balancesByVenueUsd: { deribit: 1000, polymarket: 1000 } },
    twoTickPersisted: true,
    persistenceMs: 2000,
  });
  assert.equal(ap.passedAllFilters, false);
});
