import type { OptionType, SupportedAsset, VenueId } from "@/packages/quant-engine";

export type ExecutionRail = "paper_sandbox" | "cex_subaccount" | "defi_erc7715";

export interface CexSubAccountScope {
  subAccountLabel: string;
  withdrawalsDisabled: true;
  tradeOnlyApiKey: true;
  ipAllowlistRequired: true;
  keyAlgorithm: "Ed25519";
}

export interface DefiSessionKeyScope {
  standard: "EIP-7702+ERC-7715";
  allowedTargets: string[];
  allowedSelectors: string[];
  dailyCapUsd: number;
  validUntil: string; // ISO-8601 UTC
  requirePreSimulation: true;
}

export interface AgentSessionPolicy {
  sessionId: string;
  killSwitchActive: boolean;
  requireManualApproval: boolean; // ON by default
  maxTradeUsd: number;
  dailyCapUsd: number;
  dailySpentUsd: number;
  maxSlippagePct: number;
  venueWhitelist: VenueId[];
  allowedOptionSides: "long_only"; // Hard-locked: NO uncovered short options
  validUntil: string; // ISO-8601 UTC (no perpetual delegations)
  cexScope: CexSubAccountScope;
  defiScope: DefiSessionKeyScope;
}

export interface TradeTicketRequest {
  venueId: VenueId;
  venueName: string;
  venueType: "CEX" | "DeFi";
  symbol: string;
  asset: SupportedAsset;
  optionType: OptionType;
  side: "buy" | "sell_uncovered";
  strike: number;
  expiryDate: string;
  spendUsd: number;
  estimatedContracts: number;
  allInPriceUsd: number;
  estimatedFeeUsd: number;
  slippagePct: number;
  manuallyApproved: boolean;
}

export interface RiskRuleEvaluation {
  rule: string;
  passed: boolean;
  detail: string;
}

export interface RiskCheckResult {
  allowed: boolean;
  status: "approved" | "requires_manual_approval" | "blocked";
  checks: RiskRuleEvaluation[];
  blockReasons: string[];
}

export interface PaperOrderFill {
  fillId: string;
  executedAt: string;
  rail: ExecutionRail;
  ticket: TradeTicketRequest;
  maxPossibleLossUsd: number;
  policyChecks: RiskRuleEvaluation[];
  simulationNote: string;
}

export interface ExecutionAdapter {
  readonly rail: ExecutionRail;
  readonly isLiveMoney: boolean;
  simulateAndExecute(
    ticket: TradeTicketRequest,
    policy: AgentSessionPolicy,
    nowMs?: number,
  ): Promise<{
    risk: RiskCheckResult;
    fill: PaperOrderFill | null;
  }>;
}

export function createDefaultAgentPolicy(nowMs = Date.now()): AgentSessionPolicy {
  const validUntil = new Date(nowMs + 7 * 86_400_000).toISOString();
  return {
    sessionId: "optiflow-paper-session-v1",
    killSwitchActive: false,
    requireManualApproval: true,
    maxTradeUsd: 600,
    dailyCapUsd: 1500,
    dailySpentUsd: 0,
    maxSlippagePct: 3.5,
    venueWhitelist: ["deribit", "okx", "bybit", "binance", "derive", "delta", "paradex", "aevo"],
    allowedOptionSides: "long_only",
    validUntil,
    cexScope: {
      subAccountLabel: "OptiFlow-Agent-Sub01",
      withdrawalsDisabled: true,
      tradeOnlyApiKey: true,
      ipAllowlistRequired: true,
      keyAlgorithm: "Ed25519",
    },
    defiScope: {
      standard: "EIP-7702+ERC-7715",
      allowedTargets: ["0xDeriveV3Router", "0xParadexOptionsVault", "0xAevoSettlement"],
      allowedSelectors: ["0xbuyOption(address,uint256,uint256)"],
      dailyCapUsd: 1500,
      validUntil,
      requirePreSimulation: true,
    },
  };
}
