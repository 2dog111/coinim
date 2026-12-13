import type { PolymarketRouteInfo } from "./types";

export const POLYMARKET_CONTRACTS_2026 = {
  CTF_EXCHANGE_V2_STANDARD: "0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E",
  CTF_EXCHANGE_V2_NEGRISK: "0xC5d563A36AE78145C45a50134d48A1215220f80a",
  EXCHANGE_V3_STANDARD: "0x30000000000000000000000000000000000000V3",
  EXCHANGE_V3_NEGRISK: "0x30000000000000000000000000000000000NR0V3",
} as const;

export interface RawPolymarketMarketMeta {
  exchange_version?: string;
  positionIds?: string[] | string;
  clobTokenIds?: string[] | string;
  negRisk?: boolean;
  neg_risk?: boolean;
  verifyingContract?: string;
  collateral?: string;
}

/**
 * Deterministic Polymarket V2 vs V3 Contract Router (Dec 2026):
 * - Protocol V2 / ExchangeV3: detected by exchange_version === "v3" OR presence of positionIds
 *   -> EIP-712 version "3", pUSD collateral, PositionManager.
 * - Legacy CTFExchangeV2: detected by clobTokenIds without v3 markers
 *   -> EIP-712 version "2", separate verifyingContract for standard vs neg_risk.
 */
export function detectPolymarketContractVersion(
  meta: RawPolymarketMarketMeta,
): PolymarketRouteInfo {
  const isNegRisk = Boolean(meta.negRisk ?? meta.neg_risk);
  const hasPositionIds =
    (Array.isArray(meta.positionIds) && meta.positionIds.length > 0) ||
    (typeof meta.positionIds === "string" && meta.positionIds.trim().length > 2);
  const isV3 =
    String(meta.exchange_version ?? "").toLowerCase() === "v3" || hasPositionIds;

  if (isV3) {
    return {
      version: "ExchangeV3",
      eip712Version: "3",
      collateralToken: "pUSD",
      idField: "positionIds",
      verifyingContract:
        meta.verifyingContract ??
        (isNegRisk
          ? POLYMARKET_CONTRACTS_2026.EXCHANGE_V3_NEGRISK
          : POLYMARKET_CONTRACTS_2026.EXCHANGE_V3_STANDARD),
      usesPositionManager: true,
      isNegRisk,
    };
  }

  return {
    version: "CTFExchangeV2",
    eip712Version: "2",
    collateralToken: meta.collateral === "USDC.e" ? "USDC.e" : "pUSD",
    idField: "clobTokenIds",
    verifyingContract:
      meta.verifyingContract ??
      (isNegRisk
        ? POLYMARKET_CONTRACTS_2026.CTF_EXCHANGE_V2_NEGRISK
        : POLYMARKET_CONTRACTS_2026.CTF_EXCHANGE_V2_STANDARD),
    usesPositionManager: false,
    isNegRisk,
  };
}
