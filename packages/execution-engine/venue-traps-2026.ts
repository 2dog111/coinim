import Decimal from "decimal.js";
import { createPrivateKey } from "node:crypto";

// ============================================================================
// 1. IEEE-754 SAFE JSON PARSER (Preserves > 2^53 integers & 256-bit IDs as strings)
// ============================================================================

const LARGE_INT_IN_JSON = /([:\[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g;

/**
 * Safely parses JSON without IEEE-754 silent truncation of 64-bit order IDs (> 2^53 - 1)
 * or 256-bit ERC-1155 tokenIds/positionIds by quoting 16+ digit integers before JSON.parse.
 */
export function parseJsonPreservingBigInts<T = unknown>(rawJson: string): T {
  const safe = rawJson.replace(LARGE_INT_IN_JSON, '$1"$2"');
  return JSON.parse(safe) as T;
}

// ============================================================================
// 2. POLYMARKET V2 TRAPS (Dec 14, 2026 breaking changes, tick_size, Phantom Fill)
// ============================================================================

export const POLYMARKET_BOOKS_CONSERVATIVE_CHUNK = 50;

/**
 * Dec 14, 2026 breaking change: GET /data/orders?asset_id=... WITHOUT market returns HTTP 400.
 * Field associate_trades is removed.
 */
export function buildPolymarketDataOrdersUrl(params: {
  assetId?: string;
  market?: string;
  baseUrl?: string;
}): string {
  const base = (params.baseUrl ?? "https://clob.polymarket.com").replace(/\/+$/, "");
  if (params.assetId && !params.market) {
    throw new Error(
      'Polymarket Dec 14, 2026 guard: HTTP 400 "asset_id requires market" — market conditionId is mandatory when filtering by asset_id.',
    );
  }
  const qs = new URLSearchParams();
  if (params.market) qs.set("market", params.market);
  if (params.assetId) qs.set("asset_id", params.assetId);
  const query = qs.toString();
  return `${base}/data/orders${query ? `?${query}` : ""}`;
}

export function chunkPolymarketBookTokens(tokenIds: string[]): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < tokenIds.length; i += POLYMARKET_BOOKS_CONSERVATIVE_CHUNK) {
    chunks.push(tokenIds.slice(i, i + POLYMARKET_BOOKS_CONSERVATIVE_CHUNK));
  }
  return chunks;
}

/**
 * Dynamic tick_size_change: 0.01 normally, switches to 0.001 when price > 0.96 or < 0.04.
 */
export function resolvePolymarketTickSize(priceDecimal: string): "0.01" | "0.001" {
  const p = new Decimal(priceDecimal);
  return p.gt("0.96") || p.lt("0.04") ? "0.001" : "0.01";
}

export function extractPolymarketTradeIds(orderResponse: Record<string, unknown>): string[] {
  // Since July 24, 2026 POST /order returns tradeIDs (NOT transactionHashes)
  if (Array.isArray(orderResponse.tradeIDs)) {
    return orderResponse.tradeIDs.map(String);
  }
  return [];
}

export type PolymarketFillState =
  | "intent"
  | "submitted"
  | "live"
  | "delayed"
  | "matched"
  | "settlement_pending"
  | "confirmed"
  | "failed";

/**
 * State machine protecting against Polymarket Phantom/Ghost Fills & Polygon PoS reorgs:
 * Inventory is NOT sellable until ERC-1155 TransferSingle is observed and finalized.
 */
export class PolymarketSettlementGuard {
  public state: PolymarketFillState = "intent";
  public sellInventoryUnlocked = false;
  public reorgRollbackCount = 0;

  onSubmitted(): void {
    this.state = "submitted";
  }

  onClobStatus(status: "live" | "delayed" | "matched"): void {
    this.state = status === "matched" ? "settlement_pending" : status;
    // CRITICAL: matched != on-chain settled! Keep sell inventory locked!
    this.sellInventoryUnlocked = false;
  }

  onTransferSingleFinalized(confirmations: number, minConfirmations = 2): void {
    if (this.state !== "settlement_pending" && this.state !== "matched") return;
    if (confirmations >= minConfirmations) {
      this.state = "confirmed";
      this.sellInventoryUnlocked = true;
    }
  }

  onPolygonReorgOrRevert(): void {
    this.reorgRollbackCount += 1;
    this.state = "failed";
    this.sellInventoryUnlocked = false;
  }

  canSubmitSell(erc1155Approved: boolean, pUsdAllowanceOk: boolean): {
    allowed: boolean;
    reason?: string;
  } {
    if (!this.sellInventoryUnlocked) {
      return {
        allowed: false,
        reason: "Phantom Fill Guard: ожидание ончейн-события TransferSingle перед продажей ERC-1155.",
      };
    }
    // Critical trap: selling requires ERC-1155 allowance, NOT pUSD allowance!
    if (!erc1155Approved) {
      return {
        allowed: false,
        reason: `not enough balance / allowance: отсутствует ERC-1155 allowance на продажу (pUSD allowance=${pUsdAllowanceOk} для продажи не используется).`,
      };
    }
    return { allowed: true };
  }
}

// ============================================================================
// 3. KALSHI V2 TRAPS (PEM Ed25519 vs RSA, Decimal 1-NO_bid, clock: 0, RFQ cap)
// ============================================================================

export function kalshiYesAskFromNoBidDecimal(bestNoBidDollars: string): string {
  const noBid = new Decimal(bestNoBidDollars);
  if (noBid.lt(0) || noBid.gt(1)) {
    throw new Error(`Invalid Kalshi NO bid price: ${bestNoBidDollars}`);
  }
  return new Decimal(1).minus(noBid).toFixed(4);
}

/**
 * Both PKCS#8 RSA and Ed25519 keys share the identical `-----BEGIN PRIVATE KEY-----` PEM header.
 * Always branch on the parsed cryptographic key type, NEVER on PEM header text.
 */
export function detectKalshiKeyTypeFromPem(pem: string): "ed25519" | "rsa" | "unsupported" {
  try {
    const keyObj = createPrivateKey(pem);
    if (keyObj.asymmetricKeyType === "ed25519") return "ed25519";
    if (keyObj.asymmetricKeyType === "rsa" || keyObj.asymmetricKeyType === "rsa-pss") {
      return "rsa";
    }
    return "unsupported";
  } catch {
    return "unsupported";
  }
}

export function normalizeKalshiOrderbookSnapshot(raw: {
  market_ticker?: string;
  market_id?: string;
  clock?: number;
  yes_dollars?: Array<[string, string]>;
  no_dollars?: Array<[string, string]>;
}): {
  marketTicker: string;
  emptySnapshot: boolean;
  bestYesBid: string | null;
  bestYesAsk: string | null;
  bestNoBid: string | null;
  bestNoAsk: string | null;
} {
  const ticker = raw.market_ticker || raw.market_id || "";
  const yes = raw.yes_dollars ?? [];
  const no = raw.no_dollars ?? [];
  const emptySnapshot = (raw.clock === 0 || !raw.market_id) && yes.length === 0 && no.length === 0;
  if (emptySnapshot) {
    return {
      marketTicker: ticker,
      emptySnapshot: true,
      bestYesBid: null,
      bestYesAsk: null,
      bestNoBid: null,
      bestNoAsk: null,
    };
  }
  const bestYesBid = yes.length > 0 ? new Decimal(yes[yes.length - 1][0]).toFixed(4) : null;
  const bestNoBid = no.length > 0 ? new Decimal(no[no.length - 1][0]).toFixed(4) : null;
  return {
    marketTicker: ticker,
    emptySnapshot: false,
    bestYesBid,
    bestYesAsk: bestNoBid ? kalshiYesAskFromNoBidDecimal(bestNoBid) : null,
    bestNoBid,
    bestNoAsk: bestYesBid ? kalshiYesAskFromNoBidDecimal(bestYesBid) : null,
  };
}

export function shouldRetryKalshiError(status: number, errorCode?: string): {
  retry: boolean;
  reason: string;
} {
  if (errorCode === "open_rfq_limit_exceeded") {
    return { retry: false, reason: "open_rfq_limit_exceeded is a quota cap, NOT a transient 429 rate limit." };
  }
  if (status === 410) {
    return { retry: false, reason: "410 Gone: retired legacy /portfolio/orders endpoint." };
  }
  if (status === 429) {
    return { retry: true, reason: "429 too_many_requests: wait until X-RateLimit-Reset (no Retry-After header)." };
  }
  return { retry: status >= 500, reason: `HTTP ${status}` };
}

// ============================================================================
// 4. HYPERLIQUID HIP-4 BIJECTION (#book vs +balance, integer shares, fee scale)
// ============================================================================

export function encodeHip4BookId(outcomeId: number, side: 0 | 1): string {
  if (!Number.isInteger(outcomeId) || outcomeId < 0) {
    throw new Error(`Invalid HIP-4 outcomeId: ${outcomeId}`);
  }
  return `#${10 * outcomeId + side}`;
}

export function encodeHip4BalanceId(outcomeId: number, side: 0 | 1): string {
  if (!Number.isInteger(outcomeId) || outcomeId < 0) {
    throw new Error(`Invalid HIP-4 outcomeId: ${outcomeId}`);
  }
  return `+${10 * outcomeId + side}`;
}

export function decodeHip4Id(encoded: string): {
  kind: "book_or_order" | "spot_balance";
  outcomeId: number;
  side: 0 | 1;
} {
  const prefix = encoded[0];
  if (prefix !== "#" && prefix !== "+") {
    throw new Error(`Invalid HIP-4 prefix in "${encoded}": expected "#" or "+"`);
  }
  const num = Number.parseInt(encoded.slice(1), 10);
  if (!Number.isInteger(num) || num < 0) {
    throw new Error(`Invalid HIP-4 numeric encoding in "${encoded}"`);
  }
  const side = (num % 10) as 0 | 1;
  if (side !== 0 && side !== 1) {
    throw new Error(`Invalid HIP-4 side digit ${num % 10} in "${encoded}"`);
  }
  return {
    kind: prefix === "#" ? "book_or_order" : "spot_balance",
    outcomeId: Math.floor(num / 10),
    side,
  };
}

export function validateHip4OrderParams(params: {
  priceDecimal: string;
  sharesDecimal: string;
  deployerFeeScale?: number;
}): { valid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const p = new Decimal(params.priceDecimal);
  const s = new Decimal(params.sharesDecimal);

  if (p.lte(0) || p.gte(1)) {
    errors.push("HIP-4 probability price must be strictly between 0 and 1.");
  }
  if (p.decimalPlaces() > 5) {
    errors.push("HIP-4 mainnet price supports at most 5 decimal places.");
  }
  if (!s.isInteger() || s.lte(0)) {
    errors.push("HIP-4 shares quantity must be a strictly positive integer.");
  }
  if ((params.deployerFeeScale ?? 0) > 2) {
    warnings.push(
      `Permissionless HIP-4 deployerFeeScale=${params.deployerFeeScale} (${(params.deployerFeeScale ?? 1) * 2}x base closing fee).`,
    );
  }
  return { valid: errors.length === 0, errors, warnings };
}

// ============================================================================
// 5. OKX V5 SBE v3.0 (Dec 16, 2026) & PARADEX SBE BINARY DECODERS (Fail-Closed)
// ============================================================================

export function assertNoRetiredOkxPort8443(wsUrl: string): void {
  if (wsUrl.includes(":8443")) {
    throw new Error("OKX WebSocket port 8443 was retired in Oct/Nov 2026 — forbidden in config.");
  }
}

export function okxContractsToBaseAmount(contracts: string, asset: "BTC" | "ETH"): string {
  const ctVal = asset === "BTC" ? new Decimal("0.01") : new Decimal("0.1");
  return new Decimal(contracts).mul(ctVal).toFixed(6);
}

export interface OkxSbeOrderResponseV3 {
  blockLength: number;
  templateId: number;
  schemaId: number;
  version: number;
  inTimeNs: bigint;
  outTimeNs: bigint;
  tag: string;
  orderId: string;
  statusCode: number;
}

/**
 * Encodes a valid OKX SBE v3.0 (okx_sbe_trade_order_entry_standard_3_0.xml, Dec 16, 2026)
 * little-endian binary frame for contract tests.
 * Header (8 bytes): blockLength(u16), templateId(u16), schemaId(u16)=3, version(u16)=0.
 * Root block: inTimeNs(u64), outTimeNs(u64), tag(char16 NUL-padded), orderId(u64), statusCode(u16).
 */
export function encodeOkxSbeOrderResponseV3(params: {
  templateId?: number;
  schemaId?: number;
  version?: number;
  extraPaddingBytes?: number;
  inTimeNs: bigint;
  outTimeNs: bigint;
  tag: string;
  orderId: bigint;
  statusCode: number;
}): Uint8Array {
  const baseBlockLength = 8 + 8 + 16 + 8 + 2; // 42 bytes
  const blockLength = baseBlockLength + (params.extraPaddingBytes ?? 0);
  const buf = new ArrayBuffer(8 + blockLength);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  view.setUint16(0, blockLength, true);
  view.setUint16(2, params.templateId ?? 101, true);
  view.setUint16(4, params.schemaId ?? 3, true);
  view.setUint16(6, params.version ?? 0, true);

  view.setBigUint64(8, params.inTimeNs, true);
  view.setBigUint64(16, params.outTimeNs, true);

  // char16 ASCII NUL-padded (0x00)
  const tagBytes = Buffer.from(params.tag.slice(0, 16), "ascii");
  bytes.set(tagBytes, 24);
  view.setBigUint64(40, params.orderId, true);
  view.setUint16(48, params.statusCode, true);

  return bytes;
}

/**
 * Fail-closed OKX SBE v3.0 decoder:
 * - Verifies (schemaId === 3, version === 0)
 * - Uses header blockLength (never hardcoded message end) so backward-compatible extensions decode safely
 * - Strips 0x00 NUL padding from char16 tag and preserves 64-bit orderId as exact string
 */
export function decodeOkxSbeOrderResponseV3(bytes: Uint8Array): OkxSbeOrderResponseV3 {
  if (bytes.byteLength < 8) {
    throw new Error("SBE frame truncated: missing 8-byte header.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const blockLength = view.getUint16(0, true);
  const templateId = view.getUint16(2, true);
  const schemaId = view.getUint16(4, true);
  const version = view.getUint16(6, true);

  if (schemaId !== 3 || version !== 0) {
    throw new Error(
      `OKX SBE fail-closed header mismatch: expected schemaId=3,version=0 got schemaId=${schemaId},version=${version}`,
    );
  }
  if (blockLength < 42 || bytes.byteLength < 8 + blockLength) {
    throw new Error(`OKX SBE frame truncated for blockLength=${blockLength}`);
  }

  const inTimeNs = view.getBigUint64(8, true);
  const outTimeNs = view.getBigUint64(16, true);

  // Decode char16 NUL-padded ASCII tag
  const tagSlice = bytes.subarray(24, 40);
  const nulIdx = tagSlice.indexOf(0x00);
  const cleanTagBytes = nulIdx === -1 ? tagSlice : tagSlice.subarray(0, nulIdx);
  const tag = Buffer.from(cleanTagBytes).toString("ascii");

  const orderId = view.getBigUint64(40, true).toString();
  const statusCode = view.getUint16(48, true);

  return {
    blockLength,
    templateId,
    schemaId,
    version,
    inTimeNs,
    outTimeNs,
    tag,
    orderId,
    statusCode,
  };
}

export function encodeParadexSbeBbo(params: {
  schemaId?: number;
  version?: number;
  bidMantissa: bigint;
  askMantissa: bigint;
  exponent: number;
  tsMs: bigint;
}): Uint8Array {
  const blockLength = 8 + 8 + 1 + 8; // 25 bytes
  const buf = new ArrayBuffer(8 + blockLength);
  const view = new DataView(buf);
  view.setUint16(0, blockLength, true);
  view.setUint16(2, 1, true); // BBO template
  view.setUint16(4, params.schemaId ?? 1, true);
  view.setUint16(6, params.version ?? 1, true);
  view.setBigInt64(8, params.bidMantissa, true);
  view.setBigInt64(16, params.askMantissa, true);
  view.setInt8(24, params.exponent);
  view.setBigUint64(25, params.tsMs, true);
  return new Uint8Array(buf);
}

export function decodeParadexSbeBbo(bytes: Uint8Array): {
  bidPrice: string;
  askPrice: string;
  tsMs: string;
} {
  if (bytes.byteLength < 8) throw new Error("Paradex SBE truncated header.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const blockLength = view.getUint16(0, true);
  const schemaId = view.getUint16(4, true);
  const version = view.getUint16(6, true);
  if (schemaId !== 1 || version !== 1) {
    throw new Error(`Paradex SBE fail-closed mismatch: schemaId=${schemaId}, version=${version}`);
  }
  if (blockLength < 25 || bytes.byteLength < 8 + blockLength) {
    throw new Error("Paradex SBE truncated body.");
  }
  const bidM = view.getBigInt64(8, true);
  const askM = view.getBigInt64(16, true);
  const exp = view.getInt8(24);
  const tsMs = view.getBigUint64(25, true).toString();
  const scale = new Decimal(10).pow(exp);
  return {
    bidPrice: new Decimal(bidM.toString()).mul(scale).toFixed(4),
    askPrice: new Decimal(askM.toString()).mul(scale).toFixed(4),
    tsMs,
  };
}

// ============================================================================
// 6. DERIBIT, BYBIT V5 (EU MiCA Dec 14) & DERIVE V3 GUARDS
// ============================================================================

export function validateDeribitGuards(params: {
  requestedSummaryFields?: string[];
  isCoinbaseRoutedSpot?: boolean;
  postOnly?: boolean;
  rejectPostOnly?: boolean;
  availableCredits?: number;
}): { ok: boolean; errors: string[]; reserveMassCancel: boolean } {
  const errors: string[] = [];
  for (const f of params.requestedSummaryFields ?? []) {
    if (f === "estimated_liquidation_ratio" || f === "estimated_liquidation_ratio_map") {
      errors.push(`Deribit Aug 18, 2026 trap: field "${f}" was removed from get_account_summary.`);
    }
  }
  if (params.isCoinbaseRoutedSpot && params.postOnly && !params.rejectPostOnly) {
    errors.push("Deribit Coinbase-routed spot post_only requires reject_post_only: true.");
  }
  const reserveMassCancel = (params.availableCredits ?? 5000) <= 500;
  return { ok: errors.length === 0, errors, reserveMassCancel };
}

export function validateBybitGuards(params: {
  jurisdiction: "GLOBAL" | "EU";
  quoteAsset: string;
  isOptionClosingOrder?: boolean;
  utcHour: number;
  utcMinute: number;
}): { allowed: boolean; reason?: string } {
  if (params.jurisdiction === "EU" && params.quoteAsset.toUpperCase() === "USDT") {
    return {
      allowed: false,
      reason: "Bybit EU winds down USDT services from Dec 14, 2026 under MiCA.",
    };
  }
  if (params.isOptionClosingOrder) {
    const mins = params.utcHour * 60 + params.utcMinute;
    // 07:58 - 08:05 UTC settlement blackout
    if (mins >= 7 * 60 + 58 && mins <= 8 * 60 + 5) {
      return {
        allowed: false,
        reason: "Bybit option closing orders are rejected during the 08:00 UTC settlement window.",
      };
    }
  }
  return { allowed: true };
}

export interface DeriveQuote {
  instrument: string;
  bidPrice: string;
  bidSize: string;
  askPrice: string;
  askSize: string;
  updatedAtMs: number;
}

/**
 * Derive V3 Quote Cache with mandatory flush on zero side (eliminates stale quote trap)
 * + retail $0.50 base fee calculator + 4 Risk Universe cap checker.
 */
export class DeriveQuoteCache {
  private readonly quotes = new Map<string, DeriveQuote>();

  applyTick(tick: DeriveQuote): { flushed: boolean; quote: DeriveQuote | null } {
    const zeroSide =
      new Decimal(tick.bidPrice).lte(0) ||
      new Decimal(tick.bidSize).lte(0) ||
      new Decimal(tick.askPrice).lte(0) ||
      new Decimal(tick.askSize).lte(0);
    if (zeroSide) {
      this.quotes.delete(tick.instrument);
      return { flushed: true, quote: null };
    }
    this.quotes.set(tick.instrument, tick);
    return { flushed: false, quote: tick };
  }

  get(instrument: string): DeriveQuote | null {
    return this.quotes.get(instrument) ?? null;
  }
}

export function computeDeriveRetailFeeUsd(params: {
  notionalUsd: string;
  premiumUsd: string;
  rateBps?: string; // default 0.0003 (3 bps)
  isRetail?: boolean;
}): string {
  const rate = new Decimal(params.rateBps ?? "0.0003");
  const basePctFee = new Decimal(params.notionalUsd).mul(rate);
  const cappedFee = Decimal.min(basePctFee, new Decimal(params.premiumUsd).mul("0.125"));
  const fixedRetailFee = params.isRetail === false ? new Decimal(0) : new Decimal("0.50");
  return cappedFee.plus(fixedRetailFee).toFixed(4);
}
