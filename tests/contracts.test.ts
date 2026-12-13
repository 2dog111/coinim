import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  assertNoRetiredOkxPort8443,
  buildNativeMmpConfig,
  buildPolymarketDataOrdersUrl,
  chunkPolymarketBookTokens,
  computeDeribitNetTransactionDelta,
  computeDeriveRetailFeeUsd,
  decodeOkxSbeOrderResponseV3,
  decodeParadexSbeBbo,
  DeriveQuoteCache,
  detectKalshiKeyTypeFromPem,
  encodeOkxSbeOrderResponseV3,
  encodeParadexSbeBbo,
  evaluateMicrostructureGuard,
  extractPolymarketTradeIds,
  kalshiYesAskFromNoBidDecimal,
  normalizeKalshiOrderbookSnapshot,
  okxContractsToBaseAmount,
  PolymarketSettlementGuard,
  resolvePolymarketTickSize,
  shouldRetryKalshiError,
  validateBybitGuards,
  validateDeribitGuards,
  validateHip4OrderParams,
} from "@/packages/execution-engine";
import {
  auditOracleAndBasis,
  rankAdlImmuneVenues,
  validateWalletAndRewardBoundary,
} from "@/packages/risk-engine";

test("Contract 1: OKX SBE v3.0 (Dec 16, 2026) & Paradex SBE binary decode + port 8443 ban + ctVal", () => {
  assert.throws(() => assertNoRetiredOkxPort8443("wss://ws.okx.com:8443/ws/v5/public"), /8443/);
  assert.equal(okxContractsToBaseAmount("25", "BTC"), "0.250000");
  assert.equal(okxContractsToBaseAmount("25", "ETH"), "2.500000");

  // Valid OKX SBE v3.0 frame with extra backward-compatible extension bytes
  const frame = encodeOkxSbeOrderResponseV3({
    schemaId: 3,
    version: 0,
    extraPaddingBytes: 8,
    inTimeNs: 1_797_141_300_000_000_001n,
    outTimeNs: 1_797_141_300_000_250_002n,
    tag: "OPTIFLOW26",
    orderId: 9_007_199_254_740_997n,
    statusCode: 0,
  });
  const decoded = decodeOkxSbeOrderResponseV3(frame);
  assert.equal(decoded.schemaId, 3);
  assert.equal(decoded.tag, "OPTIFLOW26");
  assert.equal(decoded.orderId, "9007199254740997"); // zero IEEE-754 loss!
  assert.equal(decoded.blockLength, 50);

  // Fail-closed when schemaId is legacy v2 (schemaId=2)
  const legacyFrame = encodeOkxSbeOrderResponseV3({
    schemaId: 2,
    version: 0,
    inTimeNs: 1n,
    outTimeNs: 2n,
    tag: "OLD",
    orderId: 123n,
    statusCode: 0,
  });
  assert.throws(() => decodeOkxSbeOrderResponseV3(legacyFrame), /fail-closed/i);

  // Paradex SBE BBO binary decode
  const pFrame = encodeParadexSbeBbo({
    bidMantissa: 146450n,
    askMantissa: 146525n,
    exponent: -2,
    tsMs: 1_797_141_300_000n,
  });
  const pDec = decodeParadexSbeBbo(pFrame);
  assert.equal(pDec.bidPrice, "1464.5000");
  assert.equal(pDec.askPrice, "1465.2500");
});

test("Contract 2: Polymarket V2 Dec 14 breaking rules, 50-token chunking, tick_size_change & Phantom Fill", () => {
  assert.throws(
    () => buildPolymarketDataOrdersUrl({ assetId: "12345" }),
    /asset_id requires market/,
  );
  const validUrl = buildPolymarketDataOrdersUrl({ assetId: "12345", market: "0xabc" });
  assert.ok(validUrl.includes("market=0xabc") && validUrl.includes("asset_id=12345"));

  assert.equal(resolvePolymarketTickSize("0.50"), "0.01");
  assert.equal(resolvePolymarketTickSize("0.97"), "0.001");
  assert.equal(resolvePolymarketTickSize("0.03"), "0.001");

  const chunks = chunkPolymarketBookTokens(Array.from({ length: 125 }, (_, i) => `tok-${i}`));
  assert.deepEqual(chunks.map((c) => c.length), [50, 50, 25]);
  assert.deepEqual(extractPolymarketTradeIds({ tradeIDs: ["t1", "t2"] }), ["t1", "t2"]);

  const guard = new PolymarketSettlementGuard();
  guard.onSubmitted();
  guard.onClobStatus("matched");
  assert.equal(guard.canSubmitSell(true, true).allowed, false); // locked until TransferSingle!
  guard.onTransferSingleFinalized(2);
  assert.equal(guard.canSubmitSell(false, true).allowed, false); // pUSD ok, ERC-1155 missing -> blocked!
  assert.equal(guard.canSubmitSell(true, false).allowed, true); // ERC-1155 approved -> allowed!
});

test("Contract 3: Kalshi V2 Decimal 1-NO_bid, Ed25519 vs RSA PKCS#8 PEM detection, clock:0 & RFQ cap", () => {
  assert.equal(kalshiYesAskFromNoBidDecimal("0.7615"), "0.2385");

  // Both Ed25519 and RSA PKCS#8 share identical `-----BEGIN PRIVATE KEY-----` PEM header!
  const ed = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  assert.ok(ed.startsWith("-----BEGIN PRIVATE KEY-----") && rsa.startsWith("-----BEGIN PRIVATE KEY-----"));
  assert.equal(detectKalshiKeyTypeFromPem(ed), "ed25519");
  assert.equal(detectKalshiKeyTypeFromPem(rsa), "rsa");

  const emptySnap = normalizeKalshiOrderbookSnapshot({ market_id: "", clock: 0 });
  assert.equal(emptySnap.emptySnapshot, true);
  assert.equal(shouldRetryKalshiError(400, "open_rfq_limit_exceeded").retry, false);
  assert.equal(shouldRetryKalshiError(410).retry, false);
});

test("Contract 4: Hyperliquid HIP-4, Deribit, Bybit EU MiCA (Dec 14), Derive V3 stale flush & MMP 5-venue units", () => {
  const hip4Bad = validateHip4OrderParams({ priceDecimal: "0.123456", sharesDecimal: "1.5", deployerFeeScale: 10 });
  assert.equal(hip4Bad.valid, false);
  assert.ok(hip4Bad.warnings.length > 0);

  const deribitBad = validateDeribitGuards({
    requestedSummaryFields: ["estimated_liquidation_ratio"],
    isCoinbaseRoutedSpot: true,
    postOnly: true,
    rejectPostOnly: false,
    availableCredits: 400,
  });
  assert.equal(deribitBad.ok, false);
  assert.equal(deribitBad.reserveMassCancel, true);
  assert.equal(rankAdlImmuneVenues({ asset: "ETH", isHedgedWithOptionsOrPm: true }).recommendedVenue, "deribit");
  assert.equal(
    validateWalletAndRewardBoundary({ venue: "deribit", asset: "stETH", targetWallet: "deribit_cbbm" }).allowed,
    false,
  );

  // Bybit EU USDT wind-down from Dec 14, 2026 + 08:00 UTC closing blackout
  assert.equal(validateBybitGuards({ jurisdiction: "EU", quoteAsset: "USDT", utcHour: 12, utcMinute: 0 }).allowed, false);
  assert.equal(validateBybitGuards({ jurisdiction: "GLOBAL", quoteAsset: "USDT", isOptionClosingOrder: true, utcHour: 8, utcMinute: 0 }).allowed, false);

  // Derive V3 stale quote flush on zero side + $0.50 retail base fee
  const cache = new DeriveQuoteCache();
  cache.applyTick({ instrument: "ETH-26MAR27-1200-P", bidPrice: "95", bidSize: "10", askPrice: "97", askSize: "10", updatedAtMs: 1 });
  assert.ok(cache.get("ETH-26MAR27-1200-P") !== null);
  const flushed = cache.applyTick({ instrument: "ETH-26MAR27-1200-P", bidPrice: "0", bidSize: "0", askPrice: "97", askSize: "10", updatedAtMs: 2 });
  assert.equal(flushed.flushed, true);
  assert.equal(cache.get("ETH-26MAR27-1200-P"), null);
  assert.equal(computeDeriveRetailFeeUsd({ notionalUsd: "1000", premiumUsd: "50", isRetail: true }), "0.8000");

  // Unified MMP 5-venue time unit conversions + Derive full upsert + Deribit empty mmp_group omission
  const mmpDeribit = buildNativeMmpConfig({ venue: "deribit", currency: "eth", windowSeconds: 10, frozenSeconds: 30, quantityLimit: "50", deltaLimit: "10", mmpGroup: "" });
  assert.equal(mmpDeribit.timeUnit, "seconds");
  assert.equal("mmp_group" in mmpDeribit.payload, false);
  assert.equal(computeDeribitNetTransactionDelta("0.6276", "0.1028"), "0.524800");

  const mmpOkx = buildNativeMmpConfig({ venue: "okx", currency: "eth", windowSeconds: 10, frozenSeconds: 30, quantityLimit: "50", deltaLimit: "10" });
  assert.equal(mmpOkx.timeUnit, "milliseconds");
  assert.equal(mmpOkx.payload.timeInterval, "10000");

  assert.throws(
    () => buildNativeMmpConfig({ venue: "derive_v3", currency: "eth", windowSeconds: 10, frozenSeconds: 30, quantityLimit: "50", deltaLimit: "10" }),
    /subaccountId/,
  );

  // Microstructure VPIN > 0.80 halt + Oracle Tier 3 UMA hard block
  const micro = evaluateMicrostructureGuard({ recentMarkouts: [], vpin: 0.967, sturdyBidVolume: 10, sturdyAskVolume: 100 });
  assert.equal(micro.action, "HALT_MAKER_QUOTES");

  const oracleUma = auditOracleAndBasis({
    pmVenue: "Polymarket",
    optionVenue: "Deribit",
    oracleSource: "uma_subjective_prose",
    pmExpiryUtcIso: "2027-02-26T22:00:00Z",
    optionExpiryUtcIso: "2027-02-26T08:00:00Z",
    pmPayoffType: "european_close",
    optionPayoffType: "european_close",
    pmSettlementCurrency: "LINEAR_STABLE",
    optionSettlementCurrency: "LINEAR_STABLE",
    annualizedIv: 0.705,
  });
  assert.equal(oracleUma.oracleTier, 3);
  assert.equal(oracleUma.autonomousArbAllowed, false);
  assert.equal(oracleUma.status, "BLOCKED");
});
