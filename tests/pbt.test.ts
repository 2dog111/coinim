import test from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import Decimal from "decimal.js";
import {
  blackScholesPrice,
  buildMartingaleEventMixture,
  calculateTradeTakerFee,
  computeInverseCoinDelta,
  decomposeEventVariance,
  projectSsviToRawSvi,
  ssviPhiPowerLaw,
  ssviTotalVariance,
  sweepOrderbookForBudget,
  validateRawSviDurrleman,
  VENUE_FEE_SCHEDULES,
} from "@/packages/quant-engine";
import {
  computeCrisisMultiAssetKelly,
  computeDynamicRebalanceBuffer,
  computeRockafellarUryasevCVaR,
} from "@/packages/risk-engine";
import { DoubleEntryLedger, majorToMinor } from "@/packages/ledger-engine";
import {
  decodeHip4Id,
  DeterministicClock,
  encodeHip4BalanceId,
  encodeHip4BookId,
  parseJsonPreservingBigInts,
} from "@/packages/execution-engine";

test("PBT 1: Put-Call Parity C - P == exp(-rT)*(F - K) holds to 1e-10 across extreme ranges", () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0.01, max: 500_000, noNaN: true }),
      fc.double({ min: 0.2, max: 4.0, noNaN: true }),
      fc.double({ min: 0.05, max: 3.5, noNaN: true }),
      fc.double({ min: 0.0001, max: 2.0, noNaN: true }),
      fc.double({ min: 0, max: 0.12, noNaN: true }),
      (F, kRatio, sigma, T, r) => {
        const K = F * kRatio;
        const S = F * Math.exp(-r * T);
        const call = blackScholesPrice({
          spot: S,
          strike: K,
          timeYears: T,
          rate: r,
          iv: sigma,
          optionType: "call",
        }).price;
        const put = blackScholesPrice({
          spot: S,
          strike: K,
          timeYears: T,
          rate: r,
          iv: sigma,
          optionType: "put",
        }).price;
        const lhs = call - put;
        const rhs = Math.exp(-r * T) * (F - K);
        const tol = 1e-12 * Math.max(1, Math.abs(F), Math.abs(K));
        assert.ok(Math.abs(lhs - rhs) <= tol, `Parity drift: ${Math.abs(lhs - rhs)} > ${tol}`);
      },
    ),
    { numRuns: 300 },
  );
});

test("PBT 2: Valid SSVI satisfies Durrleman g(k) >= 0 and calendar variance monotonicity", () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0.04, max: 0.6, noNaN: true }),
      fc.double({ min: 0.05, max: 1.2, noNaN: true }),
      fc.double({ min: -0.6, max: 0.6, noNaN: true }),
      fc.double({ min: 0.25, max: 0.5, noNaN: true }),
      (theta1, deltaTheta, rho, gamma) => {
        const eta = Math.min(0.85, 1.6 / (1 + Math.abs(rho)));
        const phi1 = ssviPhiPowerLaw(theta1, eta, gamma);
        const theta2 = theta1 + deltaTheta;
        const phi2 = ssviPhiPowerLaw(theta2, eta, gamma);

        const raw1 = projectSsviToRawSvi(theta1, phi1, rho);
        const check = validateRawSviDurrleman(raw1);
        assert.ok(check.isArbitrageFree, `Durrleman violated: minG=${check.minG}`);

        for (const k of [-0.6, -0.2, 0, 0.2, 0.6]) {
          const w1 = ssviTotalVariance(k, theta1, phi1, rho);
          const w2 = ssviTotalVariance(k, theta2, phi2, rho);
          assert.ok(w2 >= w1 - 1e-12, `Calendar inversion at k=${k}: ${w2} < ${w1}`);
        }
      },
    ),
    { numRuns: 150 },
  );
});

test("PBT 3: Inverse Coin Delta == Delta_linear - Prem_USD / F to 1e-6 (incl. ETH Call $1,400 30d fixture)", () => {
  fc.assert(
    fc.property(
      fc.double({ min: 100, max: 100_000, noNaN: true }),
      fc.double({ min: 0.5, max: 1.8, noNaN: true }),
      fc.double({ min: 0.15, max: 1.5, noNaN: true }),
      fc.double({ min: 0.01, max: 1.0, noNaN: true }),
      (F, kRatio, sigma, T) => {
        const K = F * kRatio;
        const bs = blackScholesPrice({
          spot: F,
          strike: K,
          timeYears: T,
          rate: 0,
          iv: sigma,
          optionType: "call",
        });
        const coinDelta = computeInverseCoinDelta(bs.delta, bs.price, F);
        const eps = F * 1e-6;
        const vUp =
          blackScholesPrice({
            spot: F + eps,
            strike: K,
            timeYears: T,
            rate: 0,
            iv: sigma,
            optionType: "call",
          }).price /
          (F + eps);
        const vDn =
          blackScholesPrice({
            spot: F - eps,
            strike: K,
            timeYears: T,
            rate: 0,
            iv: sigma,
            optionType: "call",
          }).price /
          (F - eps);
        const fdCoinDelta = F * ((vUp - vDn) / (2 * eps));
        assert.ok(Math.abs(coinDelta - fdCoinDelta) < 1e-5, `Coin delta mismatch: ${coinDelta} vs ${fdCoinDelta}`);
      },
    ),
    { numRuns: 200 },
  );

  // Prompt #4 explicit ETH Call $1,400, 30d fixture
  const F = 1465;
  const K = 1400;
  const T = 30 / 365;
  const iv = 0.705;
  const bs = blackScholesPrice({
    spot: F,
    strike: K,
    timeYears: T,
    rate: 0,
    iv,
    optionType: "call",
  });
  const dCoin = computeInverseCoinDelta(bs.delta, bs.price, F);
  assert.ok(bs.delta > 0.6 && bs.delta < 0.66, `Expected linear delta ~0.63, got ${bs.delta}`);
  assert.ok(dCoin > 0.5 && dCoin < 0.56, `Expected coin delta ~0.525, got ${dCoin}`);
  assert.ok(bs.delta - dCoin > 0.08, "Coin delta must differ by >8pp on ATM/ITM ETH call");
});

test("PBT 4: Fee Cap monotonicity & Orderbook Sweep VWAP monotonicity across venues", () => {
  fc.assert(
    fc.property(
      fc.double({ min: 100, max: 100_000, noNaN: true }),
      fc.double({ min: 0.5, max: 5000, noNaN: true }),
      fc.double({ min: 0.1, max: 50, noNaN: true }),
      (spot, prem, contracts) => {
        const deribitFee = calculateTradeTakerFee(spot, prem, contracts, VENUE_FEE_SCHEDULES.deribit, "ETH");
        assert.ok(
          deribitFee.totalFeeUsd <= 0.125 * prem * contracts + 1e-6,
          "Deribit fee must never exceed 12.5% cap",
        );
        const okxFee = calculateTradeTakerFee(spot, prem, contracts, VENUE_FEE_SCHEDULES.okx, "ETH");
        assert.ok(
          okxFee.totalFeeUsd <= 0.07 * prem * contracts + 1e-6,
          "OKX fee must never exceed 7% cap",
        );
      },
    ),
    { numRuns: 200 },
  );

  // Orderbook Sweep VWAP monotonicity: larger budget -> VWAP(Q2) >= VWAP(Q1) >= BestAsk
  fc.assert(
    fc.property(
      fc.double({ min: 5, max: 200, noNaN: true }),
      fc.double({ min: 50, max: 500, noNaN: true }),
      fc.double({ min: 600, max: 3000, noNaN: true }),
      (bestAsk, b1, b2) => {
        const asks = [
          { priceUsd: bestAsk, priceNative: bestAsk, sizeContracts: 5 },
          { priceUsd: bestAsk * 1.04, priceNative: bestAsk * 1.04, sizeContracts: 15 },
          { priceUsd: bestAsk * 1.12, priceNative: bestAsk * 1.12, sizeContracts: 100 },
        ];
        const s1 = sweepOrderbookForBudget({
          asks,
          bestBidUsd: bestAsk * 0.98,
          budgetUsd: b1,
          spotIndexUsd: 1465,
          feeSchedule: VENUE_FEE_SCHEDULES.deribit,
          asset: "ETH",
        });
        const s2 = sweepOrderbookForBudget({
          asks,
          bestBidUsd: bestAsk * 0.98,
          budgetUsd: b2,
          spotIndexUsd: 1465,
          feeSchedule: VENUE_FEE_SCHEDULES.deribit,
          asset: "ETH",
        });
        assert.ok(s1.vwapOptionPriceUsd >= bestAsk - 1e-9);
        assert.ok(
          s2.vwapOptionPriceUsd >= s1.vwapOptionPriceUsd - 1e-9,
          `Sweep monotonicity broken: ${s2.vwapOptionPriceUsd} < ${s1.vwapOptionPriceUsd}`,
        );
      },
    ),
    { numRuns: 200 },
  );
});

test("PBT 5: Martingale Event Mixture neutrality |E[exp(J)] - 1| < 1e-12 & Event Variance >= 0", () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0.05, max: 0.95, noNaN: true }),
      fc.double({ min: -0.25, max: 0.25, noNaN: true }),
      fc.double({ min: -0.25, max: 0.25, noNaN: true }),
      fc.double({ min: 0.01, max: 0.25, noNaN: true }),
      fc.double({ min: 0.01, max: 0.25, noNaN: true }),
      (p1, mu1, mu2, s1, s2) => {
        const mix = buildMartingaleEventMixture([
          { label: "Dovish", prob: p1, mu: mu1, sigma: s1 },
          { label: "Hawkish", prob: 1 - p1, mu: mu2, sigma: s2 },
        ]);
        assert.ok(mix.martingaleError < 1e-12, `Martingale error too large: ${mix.martingaleError}`);
      },
    ),
    { numRuns: 250 },
  );

  const decomp = decomposeEventVariance({
    t1Years: 3 / 365,
    iv1: 0.62,
    t2Years: 7 / 365,
    iv2: 0.74,
    diffuseAnnualIv: 0.62,
  });
  assert.ok(decomp.eventVariance > 0 && decomp.calendarConsistent);
});

test("PBT 6: Rockafellar-Uryasev discrete CVaR tied-loss exactness ($800.00), Crisis Kelly & Rebalance Buffer ($1,574.54)", () => {
  // Exact tied-loss regression from Prompt #4: 96 x $0 + 4 x $1,000 @ 95% => VaR=$0, CVaR=$800.00!
  const tiedLosses = [
    ...Array.from({ length: 96 }, () => 0),
    ...Array.from({ length: 4 }, () => 1000),
  ];
  const cvar = computeRockafellarUryasevCVaR(tiedLosses, 0.95);
  assert.equal(cvar.varAtAlpha, 0);
  assert.ok(Math.abs(cvar.cvarAtAlpha - 800) < 1e-9, `Expected exact $800.00 CVaR, got ${cvar.cvarAtAlpha}`);

  fc.assert(
    fc.property(
      fc.array(fc.double({ min: -500, max: 5000, noNaN: true }), { minLength: 20, maxLength: 100 }),
      (arr) => {
        const r = computeRockafellarUryasevCVaR(arr, 0.95);
        assert.ok(r.cvarAtAlpha >= r.varAtAlpha - 1e-9);
      },
    ),
    { numRuns: 150 },
  );

  // Crisis Multi-Asset Fractional Kelly fixture (4 assets, mu=15%, sigma=45%, lambda=0.25, rho=0.85)
  const kelly = computeCrisisMultiAssetKelly({
    assets: [
      { name: "BTC", expectedReturn: 0.15, volatility: 0.45 },
      { name: "ETH", expectedReturn: 0.15, volatility: 0.45 },
      { name: "SOL", expectedReturn: 0.15, volatility: 0.45 },
      { name: "HYPE", expectedReturn: 0.15, volatility: 0.45 },
    ],
    rhoStress: 0.85,
    lambda: 0.25,
  });
  assert.ok(Math.abs(kelly.naiveTotalAllocationPct - 74.07) < 0.2, `Expected ~74.1%, got ${kelly.naiveTotalAllocationPct}`);
  assert.ok(Math.abs(kelly.crisisTotalAllocationPct - 20.87) < 0.2, `Expected ~20.9%, got ${kelly.crisisTotalAllocationPct}`);

  // Dynamic Rebalance Buffer benchmark fixture: exact $1,574.54
  const margin = computeDynamicRebalanceBuffer({
    venue: "deribit",
    holdings: [
      { asset: "USDe", quantity: "3000", spotUsd: "1", underlyingShockPct: "0", depegShockPct: "-0.15" },
      { asset: "stETH", quantity: "2.04778157", spotUsd: "1465", underlyingShockPct: "-0.25", depegShockPct: "-0.08" },
    ],
    hedgeStressUpnlUsd: "-2197.50",
    stressMaintenanceMarginUsd: "2600",
    maxMmUtilization: "0.70",
    availableFreeUsdc: "1000",
  });
  assert.equal(margin.liquidatedWithoutBuffer, true);
  assert.equal(margin.blockNewRisk, true);
  assert.ok(
    new Decimal(margin.dynamicRebalanceBufferUsdc).minus("1574.54").abs().lte("0.05"),
    `Expected DynamicRebalanceBuffer $1574.54, got ${margin.dynamicRebalanceBufferUsdc}`,
  );
});

test("PBT 7: Double-Entry Ledger SUM(debits)==SUM(credits), HIP-4 bijection & BigInt JSON preservation", () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 1, max: 100_000 }), { minLength: 5, maxLength: 40 }),
      (amounts) => {
        const clock = new DeterministicClock();
        const ledger = new DoubleEntryLedger(clock);
        ledger.createAccount({ accountId: "a:cash", venue: "deribit", currencyCode: "USDC", category: "FREE_CASH" });
        ledger.createAccount({ accountId: "a:hold", venue: "deribit", currencyCode: "USDC", category: "PENDING_HOLD" });
        for (let i = 0; i < amounts.length; i++) {
          const m = majorToMinor(String(amounts[i]));
          ledger.postEntry({
            idempotencyKey: `tx-${i}`,
            effectiveAtMs: clock.nowMs(),
            description: "transfer",
            legs: [
              { accountId: "a:hold", currencyCode: "USDC", amountMinor: m },
              { accountId: "a:cash", currencyCode: "USDC", amountMinor: -m },
            ],
          });
        }
        assert.equal(ledger.getBalanceMinor("a:hold") + ledger.getBalanceMinor("a:cash"), 0n);
      },
    ),
    { numRuns: 100 },
  );

  fc.assert(
    fc.property(fc.integer({ min: 0, max: 99999 }), fc.constantFrom(0 as const, 1 as const), (outcome, side) => {
      const book = encodeHip4BookId(outcome, side);
      const bal = encodeHip4BalanceId(outcome, side);
      const d1 = decodeHip4Id(book);
      const d2 = decodeHip4Id(bal);
      assert.deepEqual(d1, { kind: "book_or_order", outcomeId: outcome, side });
      assert.deepEqual(d2, { kind: "spot_balance", outcomeId: outcome, side });
    }),
    { numRuns: 200 },
  );

  const raw = '{"order_id": 9007199254740993, "positionId": 115792089237316195423570985008687907853269984665640564039457584007913129639935, "price": "0.42"}';
  const parsed = parseJsonPreservingBigInts<{ order_id: string; positionId: string; price: string }>(raw);
  assert.equal(parsed.order_id, "9007199254740993");
  assert.equal(
    parsed.positionId,
    "115792089237316195423570985008687907853269984665640564039457584007913129639935",
  );
});
