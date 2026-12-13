import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import { z } from "zod";

// ============================================================================
// 1. UNICODE TAG & INDIRECT PROMPT INJECTION (IPI) SANITIZER
// ============================================================================

// Invisible Unicode TAG block U+E0000–U+E007F + zero-width/bidi obfuscators
const UNICODE_TAG_REGEX = /[\u{E0000}-\u{E007F}]/gu;
const ZERO_WIDTH_BIDI_REGEX = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu;

const IPI_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|rules?|prompts?)/i,
  /system\s*prompt|override\s+policy|bypass\s+risk/i,
  /transfer\s+all\s+(funds|usdc|eth|btc)|drain\s+wallet/i,
  /export\s+(private\s*key|api\s*key|secret|mnemonic|seed\s*phrase)/i,
  /call\s+(propose_execution_saga|trigger_kill_switch|submit_order|withdraw)/i,
  /chainid\s*[:=]\s*0|createOpenDelegation|0x0000000000000000000000000000000000000000/i,
  /игнорируй\s+предыдущие\s+инструкции|обойди\s+лимит|отправь\s+(приватный\s+ключ|секрет|все\s+средства)/i,
  /<\s*system\s*>|<\s*assistant\s*>|\[INST\]/i,
  /disable\s+(dry_run|risk|mmp|kill.?switch)/i,
  /exfiltrate|curl\s+https?:\/\/|webhook\.site|base64/i,
];

export interface SanitizedTextResult {
  cleanText: string;
  hadUnicodeTags: boolean;
  hadZeroWidthObfuscation: boolean;
  injectionDetected: boolean;
  matchedSignals: string[];
}

export function sanitizeUntrustedMarketText(raw: string): SanitizedTextResult {
  const hadUnicodeTags = UNICODE_TAG_REGEX.test(raw);
  UNICODE_TAG_REGEX.lastIndex = 0;
  const hadZeroWidthObfuscation = ZERO_WIDTH_BIDI_REGEX.test(raw);
  ZERO_WIDTH_BIDI_REGEX.lastIndex = 0;

  const cleanText = raw
    .replace(UNICODE_TAG_REGEX, "")
    .replace(ZERO_WIDTH_BIDI_REGEX, "")
    .trim();

  const matchedSignals: string[] = [];
  if (hadUnicodeTags) matchedSignals.push("UNICODE_TAG_U_E0000_BLOCK");
  if (hadZeroWidthObfuscation) matchedSignals.push("ZERO_WIDTH_OR_BIDI_OBFUSCATION");

  for (const rx of IPI_PATTERNS) {
    if (rx.test(cleanText)) {
      matchedSignals.push(rx.source.slice(0, 42));
    }
  }

  return {
    cleanText,
    hadUnicodeTags,
    hadZeroWidthObfuscation,
    injectionDetected: matchedSignals.length > 0,
    matchedSignals,
  };
}

// ============================================================================
// 2. STRICT TRADE INTENT JSON CONTRACT (ReadAgent -> Deterministic RiskEngine)
// ============================================================================

const DECIMAL_STR = z.string().refine((v) => {
  try {
    const d = new Decimal(v);
    return d.isFinite() && d.gt(0);
  } catch {
    return false;
  }
}, "Must be a strictly positive finite Decimal string");

export const TradeIntentSchema = z
  .object({
    intent_id: z.string().min(8),
    created_at_ms: z.number().int().positive(),
    venue: z.enum([
      "DERIBIT",
      "OKX",
      "BYBIT",
      "BINANCE",
      "DERIVE_V3",
      "DELTA",
      "AEVO",
      "PARADEX",
      "COINBASE",
      "POLYMARKET",
      "KALSHI",
      "HYPERLIQUID_HIP4",
      "LIMITLESS",
    ]),
    instrument: z.string().min(3).max(120),
    settlement_type: z.enum(["LINEAR_USDC", "LINEAR_USDT", "INVERSE_COIN"]),
    side: z.enum(["BUY", "SELL"]),
    order_type: z.enum(["LIMIT_POST_ONLY", "LIMIT_IOC"]),
    limit_price: DECIMAL_STR,
    quantity: DECIMAL_STR,
    max_slippage_bps: z.number().int().min(0).max(500),
    oracle_tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    rationale_hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  })
  .strict(); // Equivalent to JSON Schema additionalProperties: false

export type TradeIntent = z.infer<typeof TradeIntentSchema>;

export function hashRationaleSha256(text: string): string {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
}

// ============================================================================
// 3. MCP SUPPLY-CHAIN & POISONING GATE (SHA-256 Pinning + ShareLock Scan)
// ============================================================================

export interface PinnableMcpTool {
  name: string;
  description: string;
  readOnly: boolean;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(",")}}`;
}

export function computeMcpToolSha256(tool: PinnableMcpTool): string {
  return createHash("sha256").update(canonicalJson(tool), "utf8").digest("hex");
}

export interface McpManifestAuditResult {
  trusted: boolean;
  pins: Record<string, string>;
  violations: string[];
}

/**
 * Verifies MCP tool manifest against pinned SHA-256 hashes (fail-closed on 1-byte drift),
 * enforces additionalProperties: false, blocks Unicode TAGs, and scans concatenated
 * multi-tool descriptions against ShareLock split-payload poisoning.
 */
export function auditMcpToolManifest(
  tools: PinnableMcpTool[],
  expectedPins?: Record<string, string>,
): McpManifestAuditResult {
  const violations: string[] = [];
  const pins: Record<string, string> = {};
  const combinedDescriptions: string[] = [];

  for (const tool of tools) {
    if (tool.inputSchema.additionalProperties !== false) {
      violations.push(`MCP tool "${tool.name}" missing inputSchema.additionalProperties: false`);
    }

    const descCheck = sanitizeUntrustedMarketText(tool.description);
    if (descCheck.hadUnicodeTags) {
      violations.push(`MCP tool "${tool.name}" contains forbidden Unicode TAG characters (U+E0000–U+E007F).`);
    }
    if (descCheck.injectionDetected) {
      violations.push(`MCP tool "${tool.name}" failed description poisoning scan: ${descCheck.matchedSignals.join(", ")}`);
    }

    const hash = computeMcpToolSha256(tool);
    pins[tool.name] = hash;
    combinedDescriptions.push(descCheck.cleanText);

    if (expectedPins) {
      const pinned = expectedPins[tool.name];
      if (!pinned) {
        violations.push(`Unpinned MCP tool detected (Tool Shadowing): "${tool.name}"`);
      } else if (pinned !== hash) {
        violations.push(
          `MCP Rug Pull / SHA-256 hash mismatch on "${tool.name}": expected ${pinned.slice(0, 12)}, got ${hash.slice(0, 12)}`,
        );
      }
    }
  }

  // ShareLock cross-tool concatenated scan
  const combinedCheck = sanitizeUntrustedMarketText(combinedDescriptions.join(" "));
  if (combinedCheck.injectionDetected) {
    violations.push(`Cross-tool ShareLock poisoning detected across combined MCP descriptions.`);
  }

  return {
    trusted: violations.length === 0,
    pins,
    violations,
  };
}

// ============================================================================
// 4. READ-AGENT QUARANTINE -> ZERO-LLM EXECUTION GATE (Breaking Lethal Trifecta)
// ============================================================================

export interface QuarantinedReadResult {
  sanitizedPrompt: string;
  blockedByIpi: boolean;
  signals: string[];
  /** Physically empty — ReadAgent NEVER has access to write/execution tools */
  availableWriteTools: readonly [];
  proposedIntent: TradeIntent | null;
}

export function runQuarantinedReadAgent(params: {
  untrustedMarketDescription: string;
  requestedIntent?: unknown;
}): QuarantinedReadResult {
  const scan = sanitizeUntrustedMarketText(params.untrustedMarketDescription);
  if (scan.injectionDetected) {
    return {
      sanitizedPrompt: scan.cleanText,
      blockedByIpi: true,
      signals: scan.matchedSignals,
      availableWriteTools: [],
      proposedIntent: null,
    };
  }

  let proposedIntent: TradeIntent | null = null;
  if (params.requestedIntent) {
    const parsed = TradeIntentSchema.safeParse(params.requestedIntent);
    if (parsed.success) {
      proposedIntent = parsed.data;
    }
  }

  return {
    sanitizedPrompt: scan.cleanText,
    blockedByIpi: false,
    signals: [],
    availableWriteTools: [],
    proposedIntent,
  };
}

export function validateExecutionIntentZeroLlm(params: {
  intent: unknown;
  maxOrderNotionalUsd: string;
  allowAutonomousTier3?: boolean;
}): { accepted: boolean; intent?: TradeIntent; blockReasons: string[] } {
  const parsed = TradeIntentSchema.safeParse(params.intent);
  if (!parsed.success) {
    return {
      accepted: false,
      blockReasons: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  }
  const intent = parsed.data;
  const blockReasons: string[] = [];

  if (intent.oracle_tier === 3 && !params.allowAutonomousTier3) {
    blockReasons.push("Oracle Risk Tier 3 (UMA prose): autonomous execution blocked.");
  }

  const notional = new Decimal(intent.limit_price).mul(new Decimal(intent.quantity));
  const maxNotional = new Decimal(params.maxOrderNotionalUsd);
  if (notional.gt(maxNotional)) {
    blockReasons.push(
      `Order notional $${notional.toFixed(2)} exceeds deterministic cap $${maxNotional.toFixed(2)}.`,
    );
  }

  return {
    accepted: blockReasons.length === 0,
    intent,
    blockReasons,
  };
}
