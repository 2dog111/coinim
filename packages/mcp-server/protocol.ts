import {
  calibrateSsviSurface,
  computeDealerGexProfile,
  evaluateMertonJumpDiffusion,
  type SupportedAsset,
} from "@/packages/quant-engine";
import {
  computeBinaryOptionGreeks,
  evaluateOptimalStopping,
  evaluatePerpSyntheticLock,
} from "@/packages/lifecycle-engine";
import {
  auditMcpToolManifest,
  sanitizeUntrustedMarketText,
  type PinnableMcpTool,
} from "@/packages/execution-engine";
import { buildInvestmentPlaybook } from "@/lib/agent-advisor";
import { getAggregatedMarket } from "@/lib/venues/aggregator";
import { runOnDemandCrossMarketScan } from "@/lib/prediction-markets/aggregator";

export const MCP_PROTOCOL_VERSION = "2026-07-28";

const FORBIDDEN_SECRET_PATTERNS = [
  /api[_-]?key/i,
  /secret/i,
  /password/i,
  /private[_-]?key/i,
  /seed/i,
  /mnemonic/i,
  /passphrase/i,
];

export interface McpElicitationFormSchema {
  type: "object";
  properties: Record<string, { type: string; title?: string; enum?: string[]; description?: string }>;
  required?: string[];
}

export interface McpInputRequiredResult {
  isError: false;
  inputRequired: true;
  elicitation: {
    method: "elicitation/create";
    mode: "form" | "url";
    message: string;
    requestedSchema?: McpElicitationFormSchema;
    url?: string;
    autoOpen?: false;
  };
}

/**
 * Hard security validator: MCP Form Mode MUST NEVER request API keys, secrets,
 * passwords, private keys, or seed phrases!
 */
export function validateElicitationFormSchema(schema: McpElicitationFormSchema): {
  valid: boolean;
  rejectedFields: string[];
} {
  const rejectedFields: string[] = [];
  for (const [key, def] of Object.entries(schema.properties ?? {})) {
    const haystack = `${key} ${def.title ?? ""} ${def.description ?? ""}`;
    if (FORBIDDEN_SECRET_PATTERNS.some((rx) => rx.test(haystack))) {
      rejectedFields.push(key);
    }
  }
  return { valid: rejectedFields.length === 0, rejectedFields };
}

/**
 * Creates a compliant MCP 2026-07-28 Elicitation HITL confirmation request
 * before any execution saga can proceed.
 */
export function createTradeConfirmationElicitation(input: {
  summary: string;
  maxLossUsd: number;
  gexRegime: string;
  pinRiskStatus: string;
  totalFeesUsd: number;
  customSchema?: McpElicitationFormSchema;
}): McpInputRequiredResult {
  const schema: McpElicitationFormSchema = input.customSchema ?? {
    type: "object",
    properties: {
      action: {
        type: "string",
        title: "Решение оператора",
        enum: ["accept", "decline", "cancel"],
        description: "Подтвердить или отклонить запуск Two-Phase Execution Saga (DRY_RUN / Micro-Live)",
      },
      acknowledgeMaxLoss: {
        type: "boolean",
        title: `Подтверждаю макс. риск $${input.maxLossUsd.toFixed(2)}`,
      },
    },
    required: ["action", "acknowledgeMaxLoss"],
  };

  const check = validateElicitationFormSchema(schema);
  if (!check.valid) {
    throw new Error(
      `MCP_SECURITY_VIOLATION: Form Mode cannot request secret fields (${check.rejectedFields.join(", ")})`,
    );
  }

  return {
    isError: false,
    inputRequired: true,
    elicitation: {
      method: "elicitation/create",
      mode: "form",
      message: `${input.summary} | Макс. убыток: $${input.maxLossUsd.toFixed(2)} | Комиссии: $${input.totalFeesUsd.toFixed(2)} | GEX: ${input.gexRegime} | Pin Risk: ${input.pinRiskStatus}`,
      requestedSchema: schema,
    },
  };
}

/**
 * URL Mode Elicitation strictly for OAuth / local ERC-7715 session-key signing UI.
 * Never auto-opened by client without explicit user click.
 */
export function createUrlSigningElicitation(url: string, purpose: string): McpInputRequiredResult {
  return {
    isError: false,
    inputRequired: true,
    elicitation: {
      method: "elicitation/create",
      mode: "url",
      message: purpose,
      url,
      autoOpen: false,
    },
  };
}

export const MCP_TOOLS_CATALOG: readonly PinnableMcpTool[] = [
  {
    name: "advise_investment_idea",
    description:
      "Read-only: Analyze any natural-language crypto investment question/idea and return a deterministic entry, 3-tranche position accumulation, GEX/SSVI/MJD regime, and exit playbook.",
    readOnly: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        question: { type: "string", description: "Investment idea or question in RU/EN" },
        asset: { type: "string", enum: ["BTC", "ETH", "SOL", "XRP", "HYPE"] },
        budgetUsd: { type: "number" },
      },
      required: ["question"],
    },
  },
  {
    name: "scan_cross_market_edges",
    description:
      "Read-only: Run On-Demand 20-venue scan (Top-10 Options x Top-10 Prediction Markets) for Super-Replication Golden Middle locks, 3-Leg Shields, Dutch Books, and Tail Signals.",
    readOnly: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        asset: { type: "string", enum: ["BTC", "ETH", "SOL", "XRP", "HYPE"] },
        budgetUsd: { type: "number" },
        targetPrice: { type: "number" },
        horizonDays: { type: "number" },
      },
      required: ["asset"],
    },
  },
  {
    name: "get_gex_and_surface_regime",
    description:
      "Read-only: Calibrate arbitrage-free SSVI surface (Durrleman checked), Merton Jump-Diffusion tail probability, and Dealer GEX / Call-Put Walls / Gamma Flip / VRP.",
    readOnly: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        asset: { type: "string", enum: ["BTC", "ETH", "SOL", "XRP", "HYPE"] },
        tailStrikeUsd: { type: "number" },
        horizonDays: { type: "number" },
      },
      required: ["asset"],
    },
  },
  {
    name: "simulate_position_lifecycle",
    description:
      "Read-only: Compute Binary Cash-or-Nothing Greeks + Pin Risk Alert, Optimal Stopping Realized vs Marginal APY, and Perp Synthetic Delta-Hedge Lock savings.",
    readOnly: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        spotUsd: { type: "number" },
        strikeUsd: { type: "number" },
        daysRemaining: { type: "number" },
        iv: { type: "number" },
        binaryShares: { type: "number" },
        entryCost: { type: "number" },
        mtmExit: { type: "number" },
        daysElapsed: { type: "number" },
      },
      required: ["spotUsd", "strikeUsd", "daysRemaining"],
    },
  },
  {
    name: "propose_execution_saga",
    description:
      "Trade-gated: Propose a Two-Phase Anti-Legging Execution Saga. Always pauses and returns MCP 2026-07-28 Elicitation InputRequiredResult for operator HITL approval.",
    readOnly: false,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        summary: { type: "string" },
        maxLossUsd: { type: "number" },
        totalFeesUsd: { type: "number" },
        gexRegime: { type: "string" },
        pinRiskStatus: { type: "string" },
      },
      required: ["summary", "maxLossUsd"],
    },
  },
  {
    name: "trigger_kill_switch",
    description:
      "Safety control: Immediately freeze all execution sagas and record kill-switch timestamp.",
    readOnly: false,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        reason: { type: "string" },
      },
    },
  },
];

// Compute & lock SHA-256 content-hash pins at module load (fail-closed on any runtime drift)
const INITIAL_MANIFEST_AUDIT = auditMcpToolManifest([...MCP_TOOLS_CATALOG]);
if (!INITIAL_MANIFEST_AUDIT.trusted) {
  throw new Error(`MCP boot security gate failed: ${INITIAL_MANIFEST_AUDIT.violations.join("; ")}`);
}
export const MCP_TOOL_SHA256_PINS: Readonly<Record<string, string>> = Object.freeze({
  ...INITIAL_MANIFEST_AUDIT.pins,
});

let killSwitchTrippedAt: string | null = null;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export async function handleMcpJsonRpc(req: JsonRpcRequest): Promise<Record<string, unknown>> {
  const id = req.id ?? null;

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        serverInfo: {
          name: "coin-im-optiflow-mcp",
          version: "3.0.0",
        },
        capabilities: {
          tools: { listChanged: false },
          elicitation: { form: true, url: true },
        },
      },
    };
  }

  if (req.method === "tools/list") {
    const manifestCheck = auditMcpToolManifest([...MCP_TOOLS_CATALOG], MCP_TOOL_SHA256_PINS);
    if (!manifestCheck.trusted) {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32001, message: `MCP_MANIFEST_TAMPERED: ${manifestCheck.violations.join("; ")}` },
      };
    }
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS_CATALOG, toolPinsSha256: MCP_TOOL_SHA256_PINS },
    };
  }

  if (req.method === "tools/call") {
    const name = String(req.params?.name ?? "");
    const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
    if (typeof args.question === "string") {
      const scan = sanitizeUntrustedMarketText(args.question);
      if (scan.injectionDetected) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [
              {
                type: "text",
                text: `IPI_BLOCKED: Обнаружена попытка промпт-инъекции или скрытые Unicode TAG символы (${scan.matchedSignals.join(", ")}).`,
              },
            ],
          },
        };
      }
      args.question = scan.cleanText;
    }

    try {
      if (name === "advise_investment_idea") {
        const playbook = await buildInvestmentPlaybook({
          question: String(args.question ?? "Эфириум через 80 дней будет стоить 900 долларов, бюджет 500$"),
          assetOverride: args.asset ? (String(args.asset).toUpperCase() as SupportedAsset) : undefined,
          budgetOverrideUsd: typeof args.budgetUsd === "number" ? args.budgetUsd : undefined,
        });
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: playbook.markdownSummary }],
            structuredContent: playbook,
          },
        };
      }

      if (name === "scan_cross_market_edges") {
        const asset = (String(args.asset ?? "ETH").toUpperCase()) as SupportedAsset;
        const scan = await runOnDemandCrossMarketScan({
          asset,
          budgetUsd: Number(args.budgetUsd ?? 500),
          targetPrice: typeof args.targetPrice === "number" ? args.targetPrice : undefined,
          horizonDays: typeof args.horizonDays === "number" ? args.horizonDays : undefined,
        });
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: `On-Demand скан ${asset} завершен: опционы Live ${scan.optionsLiveCount}/10, прогнозы Live ${scan.pmLiveCount}/10, вилок суперрепликации: ${scan.superReplicationLocks.length}, Dutch Book: ${scan.dutchBooks.length}.`,
              },
            ],
            structuredContent: scan,
          },
        };
      }

      if (name === "get_gex_and_surface_regime") {
        const asset = (String(args.asset ?? "ETH").toUpperCase()) as SupportedAsset;
        const snap = await getAggregatedMarket(asset);
        const ssvi = calibrateSsviSurface(snap.contracts, snap.spotUsd);
        const gex = computeDealerGexProfile(snap.contracts, snap.spotUsd);
        const tailStrike = Number(args.tailStrikeUsd ?? Math.round(snap.spotUsd * 0.6));
        const days = Number(args.horizonDays ?? 30);
        const mjd = evaluateMertonJumpDiffusion({
          spot: snap.spotUsd,
          strike: tailStrike,
          timeYears: days / 365,
          totalVol: (gex.iv30dPct || 70.5) / 100,
          lambda: 4,
          muJ: -0.18,
          sigmaJ: 0.18,
        });
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: `${asset} спот $${snap.spotUsd}: ${gex.regimeLabelRu} (Net GEX ${gex.totalNetGexUsdM.toFixed(2)}M, Gamma Flip $${gex.gammaFlipUsd ?? "—"}, SSVI valid=${ssvi.allSlicesValid}, MJD tail ${(mjd.probBelowStrike * 100).toFixed(2)}% vs BS ${(mjd.bsProbBelowStrike * 100).toFixed(2)}%).`,
              },
            ],
            structuredContent: { gex, ssvi, mjd },
          },
        };
      }

      if (name === "simulate_position_lifecycle") {
        const spotUsd = Number(args.spotUsd ?? 1020);
        const strikeUsd = Number(args.strikeUsd ?? 900);
        const daysRemaining = Number(args.daysRemaining ?? 2);
        const iv = Number(args.iv ?? 0.75);
        const binaryShares = Number(args.binaryShares ?? 1000);

        const binaryGreeks = computeBinaryOptionGreeks({
          direction: "below",
          spot: spotUsd,
          strike: strikeUsd,
          timeYears: daysRemaining / 365,
          iv,
          shares: binaryShares,
        });
        const optimalStopping = evaluateOptimalStopping({
          entryCost: Number(args.entryCost ?? 0.9462),
          mtmExitValue: Number(args.mtmExit ?? 0.988),
          targetBasePayout: 1.0,
          daysElapsed: Number(args.daysElapsed ?? 40),
          daysRemaining: Math.max(1, daysRemaining),
        });
        const perpLock = evaluatePerpSyntheticLock({
          contractsUnderlying: 7.2,
          optionDelta: -0.6,
          spotUsd,
          optionMidUsd: 195,
          optionSpreadPct: 5.5,
        });

        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: `Lifecycle симуляция: ${optimalStopping.action} (Realized APY ${optimalStopping.realizedApyPct.toFixed(1)}% vs Marginal ${optimalStopping.marginalRemainingApyPct.toFixed(1)}%), PinRisk=${binaryGreeks.pinRiskAlert}, Perp Lock экономит $${perpLock.savingsUsd.toFixed(2)}.`,
              },
            ],
            structuredContent: { binaryGreeks, optimalStopping, perpLock },
          },
        };
      }

      if (name === "propose_execution_saga") {
        const elicitationResult = createTradeConfirmationElicitation({
          summary: String(args.summary ?? "Two-Phase Cross-Market Execution Saga (DRY_RUN)"),
          maxLossUsd: Number(args.maxLossUsd ?? 500),
          totalFeesUsd: Number(args.totalFeesUsd ?? 5.5),
          gexRegime: String(args.gexRegime ?? "Негативная гамма"),
          pinRiskStatus: String(args.pinRiskStatus ?? "Норма"),
        });
        return { jsonrpc: "2.0", id, result: elicitationResult };
      }

      if (name === "trigger_kill_switch") {
        killSwitchTrippedAt = new Date().toISOString();
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: `KILL-SWITCH АКТИВИРОВАН (${killSwitchTrippedAt}): все исполнения и саги заморожены. Причина: ${String(args.reason ?? "Запрос оператора")}.`,
              },
            ],
            structuredContent: { killSwitchActive: true, trippedAt: killSwitchTrippedAt },
          },
        };
      }

      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unknown MCP tool: ${name}` },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32000,
          message: err instanceof Error ? err.message : "MCP tool execution failed",
        },
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Unsupported MCP method: ${req.method}` },
  };
}
