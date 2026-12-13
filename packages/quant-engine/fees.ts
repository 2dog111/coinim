import Decimal from "decimal.js";
import type { FeeBreakdown, SupportedAsset, VenueFeeSchedule, VenueId } from "./types";

const MAJOR_ASSETS: ReadonlySet<SupportedAsset> = new Set(["BTC", "ETH"]);

export const VENUE_FEE_SCHEDULES: Record<VenueId, VenueFeeSchedule> = {
  deribit: {
    venueId: "deribit",
    tierLabel: "Standard",
    makerRate: 0.0003,
    takerRate: 0.0003,
    feeCapPct: 0.125,
    expiryRate: 0.00015,
    promoNote: "0 bps maker на дневные USDC-опционы (кроме пятницы) до 31 янв 2027",
  },
  okx: {
    venueId: "okx",
    tierLabel: "Regular LV1",
    makerRate: 0.0002,
    takerRate: 0.0003,
    feeCapPct: 0.07,
    expiryRate: 0.0002,
    dailyExpiryRate: 0,
    promoNote: "0% комиссия экспирации на дневных контрактах",
  },
  bybit: {
    venueId: "bybit",
    tierLabel: "Non-VIP",
    makerRate: 0.0002,
    takerRate: 0.0003,
    feeCapPct: 0.07,
    expiryRate: 0.00015,
    promoNote: "Bybit EU сворачивает USDT-линейку с 14 дек 2026 (MiCA)",
  },
  binance: {
    venueId: "binance",
    tierLabel: "Promo / Base",
    makerRate: 0.00024,
    takerRate: 0.00024,
    feeCapPct: 0.1,
    expiryRate: 0.00015,
    promoNote: "0.024% promo (0.03% base), cap 10% от премии",
  },
  derive: {
    venueId: "derive",
    tierLabel: "Retail DeFi",
    makerRate: 0.0002,
    takerRate: 0.00035,
    feeCapPct: 0.125,
    expiryRate: 0.00015,
    flatTakerUsd: 0.5,
    promoNote: "$0.50 базовый сбор retail taker + 0.035% (cap 12.5%)",
  },
  delta: {
    venueId: "delta",
    tierLabel: "Delta India",
    makerRate: 0.0001,
    takerRate: 0.0001,
    feeCapPct: 0.035,
    expiryRate: 0.0001,
    promoNote: "0.01% от номинала, cap 3.5% (тариф Delta India)",
  },
  paradex: {
    venueId: "paradex",
    tierLabel: "Retail 0%",
    makerRate: 0,
    takerRate: 0,
    feeCapPct: 0,
    expiryRate: 0,
    promoNote: "0% комиссия для retail (Pro/API: 0.003% / 0.035–0.045%)",
  },
  coincall: {
    venueId: "coincall",
    tierLabel: "Standard",
    makerRate: 0.0003,
    takerRate: 0.0008,
    altMakerRate: 0.0002,
    altTakerRate: 0.0006,
    feeCapPct: 0.125,
    expiryRate: 0.00015,
    dailyExpiryRate: 0,
    promoNote: "0.08% BTC/ETH, 0.06% альты; дневные экспирации 0%",
  },
  aevo: {
    venueId: "aevo",
    tierLabel: "Standard DeFi",
    makerRate: 0.0003,
    takerRate: 0.0005,
    feeCapPct: 0.125,
    expiryRate: 0.00015,
    promoNote: "Off-chain CLOB + L2 settlement, open-source MCP server",
  },
  kraken: {
    venueId: "kraken",
    tierLabel: "EEA RFQ",
    makerRate: 0,
    takerRate: 0,
    feeCapPct: 0,
    expiryRate: 0,
    promoNote: "Фаза 1: RFQ-only, комиссия заложена в котировку (futures-style margin)",
  },
};

export function resolveTakerRate(schedule: VenueFeeSchedule, asset?: SupportedAsset): number {
  if (asset && !MAJOR_ASSETS.has(asset) && typeof schedule.altTakerRate === "number") {
    return schedule.altTakerRate;
  }
  return schedule.takerRate;
}

export function calculatePerContractTakerFee(
  spotIndexUsd: number,
  fillPriceUsd: number,
  schedule: VenueFeeSchedule,
  asset?: SupportedAsset,
): {
  feePerContractUsd: number;
  uncappedFeePerContractUsd: number;
  capLimitPerContractUsd: number;
  capTriggered: boolean;
} {
  const rate = resolveTakerRate(schedule, asset);
  if (rate <= 0 || schedule.feeCapPct <= 0 || fillPriceUsd <= 0 || spotIndexUsd <= 0) {
    return {
      feePerContractUsd: 0,
      uncappedFeePerContractUsd: 0,
      capLimitPerContractUsd: 0,
      capTriggered: false,
    };
  }

  const spot = new Decimal(spotIndexUsd);
  const price = new Decimal(fillPriceUsd);
  const uncapped = spot.mul(rate);
  const capLimit = price.mul(schedule.feeCapPct);
  const capTriggered = capLimit.lt(uncapped);
  const fee = capTriggered ? capLimit : uncapped;

  return {
    feePerContractUsd: fee.toNumber(),
    uncappedFeePerContractUsd: uncapped.toNumber(),
    capLimitPerContractUsd: capLimit.toNumber(),
    capTriggered,
  };
}

export function calculateTradeTakerFee(
  spotIndexUsd: number,
  fillPriceUsd: number,
  contracts: number,
  schedule: VenueFeeSchedule,
  asset?: SupportedAsset,
): FeeBreakdown {
  const per = calculatePerContractTakerFee(spotIndexUsd, fillPriceUsd, schedule, asset);
  const flatFeeUsd = contracts > 0 ? (schedule.flatTakerUsd ?? 0) : 0;
  const totalFeeUsd = new Decimal(per.feePerContractUsd).mul(contracts).plus(flatFeeUsd).toNumber();

  return {
    ...per,
    flatFeeUsd,
    totalFeeUsd,
  };
}

export function calculateExitFee(
  exitSpotUsd: number,
  exitOptionPriceUsd: number,
  contracts: number,
  isExpiry: boolean,
  schedule: VenueFeeSchedule,
  asset?: SupportedAsset,
  isDailyOption = false,
): number {
  if (contracts <= 0 || exitOptionPriceUsd <= 0 || exitSpotUsd <= 0) {
    return 0;
  }

  if (isExpiry) {
    const rate =
      isDailyOption && typeof schedule.dailyExpiryRate === "number"
        ? schedule.dailyExpiryRate
        : schedule.expiryRate;
    if (rate <= 0) return 0;
    const uncapped = new Decimal(exitSpotUsd).mul(rate);
    const capLimit =
      schedule.feeCapPct > 0
        ? new Decimal(exitOptionPriceUsd).mul(schedule.feeCapPct)
        : uncapped;
    const perContract = Decimal.min(uncapped, capLimit);
    return perContract.mul(contracts).toNumber();
  }

  const earlyExit = calculateTradeTakerFee(exitSpotUsd, exitOptionPriceUsd, contracts, schedule, asset);
  return earlyExit.totalFeeUsd;
}
