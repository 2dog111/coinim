import Decimal from "decimal.js";

export const DEFAULT_DRY_RUN = process.env.OPTIFLOW_LIVE_EXECUTION !== "1";

/* ============================================================================
 * 1. Polymarket CLOB V2 (Auth v1 vs Exchange v2, POLY_1271, s vs ms trap)
 * ========================================================================== */

export type PolymarketSignatureType = 0 | 1 | 2 | 3; // 0=EOA, 1=Proxy, 2=Safe, 3=POLY_1271 Deposit Wallet

export interface PolymarketV2OrderDraft {
  dryRun: boolean;
  authDomain: { name: "ClobAuthDomain"; version: "1"; chainId: 137 };
  exchangeDomain: { name: "Polymarket CTF Exchange"; version: "2"; chainId: 137 };
  headers: {
    POLY_TIMESTAMP: string; // STRICTLY Unix SECONDS
    POLY_ADDRESS: string;
  };
  order: {
    maker: string;
    signer: string;
    tokenId: string;
    side: "BUY" | "SELL";
    price: string;
    size: string;
    signatureType: PolymarketSignatureType;
    timeInForce: "FOK" | "FAK" | "GTC" | "GTD";
    timestamp: number; // STRICTLY Unix MILLISECONDS
  };
  lifecycleStates: readonly ["MATCHED", "MINED", "CONFIRMED", "FAILED"];
}

export function buildPolymarketV2OrderDraft(input: {
  makerAddress: string;
  signerAddress: string;
  tokenId: string;
  side: "BUY" | "SELL";
  price: number;
  size: number;
  signatureType?: PolymarketSignatureType;
  timeInForce?: "FOK" | "FAK" | "GTC" | "GTD";
  nowMs?: number;
  dryRun?: boolean;
}): PolymarketV2OrderDraft {
  const nowMs = input.nowMs ?? Date.now();
  const sigType = input.signatureType ?? 3; // Default POLY_1271 Deposit Wallet (May 2026+)
  if (![0, 1, 2, 3].includes(sigType)) {
    throw new Error(`Invalid Polymarket signatureType: ${sigType}`);
  }
  if (input.price <= 0 || input.price >= 1) {
    throw new Error(`Polymarket price must be in (0, 1), got ${input.price}`);
  }

  return {
    dryRun: input.dryRun ?? DEFAULT_DRY_RUN,
    authDomain: { name: "ClobAuthDomain", version: "1", chainId: 137 },
    exchangeDomain: { name: "Polymarket CTF Exchange", version: "2", chainId: 137 },
    headers: {
      POLY_TIMESTAMP: String(Math.floor(nowMs / 1000)),
      POLY_ADDRESS: input.signerAddress.toLowerCase(),
    },
    order: {
      maker: input.makerAddress.toLowerCase(),
      signer: input.signerAddress.toLowerCase(),
      tokenId: input.tokenId,
      side: input.side,
      price: new Decimal(input.price).toFixed(4),
      size: new Decimal(input.size).toFixed(4),
      signatureType: sigType,
      timeInForce: input.timeInForce ?? "FOK",
      timestamp: nowMs,
    },
    lifecycleStates: ["MATCHED", "MINED", "CONFIRMED", "FAILED"] as const,
  };
}

/* ============================================================================
 * 2. Kalshi Trade API V2 (Ed25519 / RSA-PSS no-query sig, /portfolio/events/orders, IOC only)
 * ========================================================================== */

export interface KalshiV2OrderDraft {
  dryRun: boolean;
  endpoint: "/trade-api/v2/portfolio/events/orders";
  method: "POST";
  authAlgorithm: "Ed25519" | "RSA-PSS-SHA256";
  signaturePreimage: string; // timestamp_ms + METHOD + /trade-api/v2/path (NO query string!)
  headers: {
    "KALSHI-ACCESS-TIMESTAMP": string;
    "KALSHI-ACCESS-KEY": string;
  };
  body: {
    ticker: string;
    client_order_id: string;
    action: "buy" | "sell";
    side: "yes" | "no";
    type: "limit"; // Market orders removed Feb 2026 -> strictly marketable limit IOC
    time_in_force: "immediate_or_cancel" | "good_till_canceled";
    count: number;
    yes_price_dollars?: string;
    no_price_dollars?: string;
  };
}

export function buildKalshiSignaturePreimage(input: {
  timestampMs: number;
  method: "GET" | "POST" | "DELETE";
  pathWithOptionalQuery: string;
}): string {
  // CRITICAL: strip query parameters before signing Kalshi V2 requests
  const cleanPath = input.pathWithOptionalQuery.split("?")[0];
  return `${input.timestampMs}${input.method.toUpperCase()}${cleanPath}`;
}

export function buildKalshiV2OrderDraft(input: {
  apiKeyId: string;
  ticker: string;
  clientOrderId: string;
  action: "buy" | "sell";
  side: "yes" | "no";
  count: number;
  limitPriceDollars: number;
  timeInForce?: "immediate_or_cancel" | "good_till_canceled";
  authAlgorithm?: "Ed25519" | "RSA-PSS-SHA256";
  nowMs?: number;
  dryRun?: boolean;
}): KalshiV2OrderDraft {
  const nowMs = input.nowMs ?? Date.now();
  const endpoint = "/trade-api/v2/portfolio/events/orders" as const;
  if (input.limitPriceDollars <= 0 || input.limitPriceDollars >= 1) {
    throw new Error("Kalshi limitPriceDollars must be strictly inside (0, 1)");
  }
  const priceStr = new Decimal(input.limitPriceDollars).toFixed(4);

  return {
    dryRun: input.dryRun ?? DEFAULT_DRY_RUN,
    endpoint,
    method: "POST",
    authAlgorithm: input.authAlgorithm ?? "Ed25519",
    signaturePreimage: buildKalshiSignaturePreimage({
      timestampMs: nowMs,
      method: "POST",
      pathWithOptionalQuery: endpoint,
    }),
    headers: {
      "KALSHI-ACCESS-TIMESTAMP": String(nowMs),
      "KALSHI-ACCESS-KEY": input.apiKeyId,
    },
    body: {
      ticker: input.ticker,
      client_order_id: input.clientOrderId,
      action: input.action,
      side: input.side,
      type: "limit",
      time_in_force: input.timeInForce ?? "immediate_or_cancel",
      count: Math.max(1, Math.floor(input.count)),
      ...(input.side === "yes"
        ? { yes_price_dollars: priceStr }
        : { no_price_dollars: priceStr }),
    },
  };
}

export function buildKalshiV2CancelDraft(input: {
  orderId: string;
  marketTicker: string;
  timestampMs?: number;
}) {
  const ts = input.timestampMs ?? Date.now();
  const endpoint = `/trade-api/v2/portfolio/orders/${input.orderId}`;
  return {
    endpoint,
    method: "DELETE" as const,
    market_ticker: input.marketTicker, // Required for shard routing
    signaturePreimage: buildKalshiSignaturePreimage({
      timestampMs: ts,
      method: "DELETE",
      pathWithOptionalQuery: `${endpoint}?market_ticker=${input.marketTicker}`,
    }),
  };
}

/* ============================================================================
 * 3. Hyperliquid (Perps + HIP-4 Outcomes: asset index, zero-trim, lowercase, Ioc)
 * ========================================================================== */

export type HyperliquidAssetKind = "perp" | "spot" | "hip3" | "hip4_outcome";

export function resolveHyperliquidAssetIndex(input: {
  kind: HyperliquidAssetKind;
  index: number;
  dexIndex?: number;
  hip4Side?: "yes" | "no";
}): number {
  switch (input.kind) {
    case "perp":
      return input.index;
    case "spot":
      return 10_000 + input.index;
    case "hip3":
      return 100_000 + 10_000 * (input.dexIndex ?? 0) + input.index;
    case "hip4_outcome":
      return 100_000_000 + 10 * input.index + (input.hip4Side === "no" ? 1 : 0);
  }
}

/**
 * Hyperliquid EIP-712 / msgpack signing requires stripping trailing decimal zeros ("1100", NOT "1100.0").
 */
export function formatHyperliquidDecimal(value: number | string): string {
  return new Decimal(value).toFixed().replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
}

export interface HyperliquidOrderDraft {
  dryRun: boolean;
  accountAddressForInfo: string; // Always main account, NEVER agent address
  agentSignerAddress: string;
  assetIndex: number;
  action: {
    type: "order";
    orders: Array<{
      a: number;
      b: boolean;
      p: string;
      s: string;
      r: boolean;
      t: { limit: { tif: "Ioc" | "Gtc" | "Alo" } };
    }>;
    grouping: "na";
  };
  nonce: number;
  expiresAfter: number;
}

export function buildHyperliquidOrderDraft(input: {
  accountAddress: string;
  agentSignerAddress: string;
  assetKind: HyperliquidAssetKind;
  index: number;
  dexIndex?: number;
  hip4Side?: "yes" | "no";
  isBuy: boolean;
  price: number;
  size: number;
  reduceOnly?: boolean;
  tif?: "Ioc" | "Gtc" | "Alo";
  nowMs?: number;
  dryRun?: boolean;
}): HyperliquidOrderDraft {
  const nowMs = input.nowMs ?? Date.now();
  const notionalUsd = input.price * input.size;
  if (notionalUsd < 10) {
    throw new Error(`Hyperliquid minimum order notional is $10, got $${notionalUsd.toFixed(2)}`);
  }

  const assetIndex = resolveHyperliquidAssetIndex({
    kind: input.assetKind,
    index: input.index,
    dexIndex: input.dexIndex,
    hip4Side: input.hip4Side,
  });

  return {
    dryRun: input.dryRun ?? DEFAULT_DRY_RUN,
    accountAddressForInfo: input.accountAddress.toLowerCase(),
    agentSignerAddress: input.agentSignerAddress.toLowerCase(),
    assetIndex,
    action: {
      type: "order",
      orders: [
        {
          a: assetIndex,
          b: input.isBuy,
          p: formatHyperliquidDecimal(input.price),
          s: formatHyperliquidDecimal(input.size),
          r: Boolean(input.reduceOnly),
          t: { limit: { tif: input.tif ?? "Ioc" } }, // No market orders -> strictly marketable limit Ioc
        },
      ],
      grouping: "na",
    },
    nonce: nowMs,
    expiresAfter: nowMs + 15_000,
  };
}

/* ============================================================================
 * 4. Atomic Option Execution (Deribit Combo/Block RFQ, Derive V3 20-RFQ quota, OKX RFQ)
 * ========================================================================== */

export class DeriveRfqQuotaTracker {
  static readonly DAILY_LIMIT = 20; // Introduced Nov 10, 2026: 20 RFQs / wallet / UTC day
  private counts = new Map<string, number>();

  private key(wallet: string, nowMs: number): string {
    return `${wallet.toLowerCase()}:${new Date(nowMs).toISOString().slice(0, 10)}`;
  }

  remaining(wallet: string, nowMs = Date.now()): number {
    const used = this.counts.get(this.key(wallet, nowMs)) ?? 0;
    return Math.max(0, DeriveRfqQuotaTracker.DAILY_LIMIT - used);
  }

  consume(wallet: string, scopes: string[], nowMs = Date.now()): { ok: boolean; remaining: number; reason?: string } {
    const hasBlock = scopes.includes("block_trade");
    const hasRfq = scopes.some((s) => s === "trade:rfq:*" || s.startsWith("trade:rfq:"));
    if (!hasBlock || !hasRfq) {
      return {
        ok: false,
        remaining: this.remaining(wallet, nowMs),
        reason: "Derive V3 session key missing required scopes (block_trade + trade:rfq:*)",
      };
    }
    const rem = this.remaining(wallet, nowMs);
    if (rem <= 0) {
      return {
        ok: false,
        remaining: 0,
        reason: "Derive V3 daily quota reached (20 RFQs per wallet per UTC day)",
      };
    }
    const k = this.key(wallet, nowMs);
    this.counts.set(k, (this.counts.get(k) ?? 0) + 1);
    return { ok: true, remaining: rem - 1 };
  }
}
