import {
  VENUE_FEE_SCHEDULES,
  type BenchmarkId,
  type DataStatus,
  type ExecutionMode,
  type MarginStyle,
  type SettlementCurrency,
  type SettlementType,
  type SupportedAsset,
  type VenueFeeSchedule,
  type VenueId,
} from "@/packages/quant-engine";

export interface VenueMetadata {
  id: VenueId;
  rank: number;
  name: string;
  shortName: string;
  type: "CEX" | "DeFi";
  group: "A" | "B";
  url: string;
  liquiditySummary: string;
  settlementType: SettlementType;
  settlementCurrency: SettlementCurrency;
  supportedSettlements: string[];
  supportedAssets: SupportedAsset[];
  marginStyle: MarginStyle;
  executionMode: ExecutionMode;
  minLotBtc: number;
  minLotEth: number;
  feeSchedule: VenueFeeSchedule;
  apiProtocolNote: string;
  regionWarning?: string;
}

export interface VenueHealth {
  venueId: VenueId;
  venueName: string;
  venueType: "CEX" | "DeFi";
  status: DataStatus;
  latencyMs: number | null;
  liveContractCount: number;
  demoContractCount: number;
  errorReason?: string;
  protocolNote: string;
  updatedAtMs: number;
}

export interface InstitutionalBenchmark {
  id: BenchmarkId;
  name: string;
  regulator: string;
  marketLabel: string;
  btcOiUsdBillions: number;
  ethOiUsdBillions: number | null;
  putCallRatio: number;
  skew25dPct: number;
  hoursNote: string;
  sourceNote: string;
  updatedAt: string;
}

export const TOP_10_VENUES: VenueMetadata[] = [
  {
    id: "deribit",
    rank: 1,
    name: "Deribit (Coinbase)",
    shortName: "Deribit",
    type: "CEX",
    group: "A",
    url: "https://www.deribit.com/options",
    liquiditySummary: "$22.3B BTC OI · лидер глубины (77% CEX OI)",
    settlementType: "inverse",
    settlementCurrency: "ETH",
    supportedSettlements: ["BTC/ETH (Inverse)", "USDC (Linear)"],
    supportedAssets: ["BTC", "ETH", "SOL", "XRP", "HYPE", "AVAX", "TRX"],
    marginStyle: "upfront_premium",
    executionMode: "clob",
    minLotBtc: 0.1,
    minLotEth: 1,
    feeSchedule: VENUE_FEE_SCHEDULES.deribit,
    apiProtocolNote: "JSON-RPC REST/WS v2 · 50k credits (~20 req/s)",
    regionWarning: "Недоступна для US, CA, JP и UK retail",
  },
  {
    id: "okx",
    rank: 2,
    name: "OKX",
    shortName: "OKX",
    type: "CEX",
    group: "A",
    url: "https://www.okx.com/trade-options",
    liquiditySummary: "#2 CEX по OI ($4.57B общий OI)",
    settlementType: "inverse",
    settlementCurrency: "ETH",
    supportedSettlements: ["BTC/ETH (Inverse)", "USD/USDC"],
    supportedAssets: ["BTC", "ETH"],
    marginStyle: "upfront_premium",
    executionMode: "clob",
    minLotBtc: 0.01,
    minLotEth: 0.1,
    feeSchedule: VENUE_FEE_SCHEDULES.okx,
    apiProtocolNote: "API v5 REST/WS (стандартный порт 443, books-elp-all)",
  },
  {
    id: "bybit",
    rank: 3,
    name: "Bybit",
    shortName: "Bybit",
    type: "CEX",
    group: "A",
    url: "https://www.bybit.com/trade/option/usdc/ETH",
    liquiditySummary: "#1 по объему ETH-опционов (38% H1 2026)",
    settlementType: "linear",
    settlementCurrency: "USDT",
    supportedSettlements: ["USDT (Linear)", "USDC"],
    supportedAssets: ["BTC", "ETH", "SOL"],
    marginStyle: "upfront_premium",
    executionMode: "clob",
    minLotBtc: 0.01,
    minLotEth: 0.1,
    feeSchedule: VENUE_FEE_SCHEDULES.bybit,
    apiProtocolNote: "REST v5 + wss://stream.bybit.com/v5/public/option (греки + markIv)",
    regionWarning: "Bybit EU сворачивает USDT с 14 дек 2026 (MiCA)",
  },
  {
    id: "binance",
    rank: 4,
    name: "Binance Options",
    shortName: "Binance",
    type: "CEX",
    group: "A",
    url: "https://www.binance.com/en/eoptions",
    liquiditySummary: "$2.42B OI · узкие спреды (до 0.32% mid)",
    settlementType: "linear",
    settlementCurrency: "USDT",
    supportedSettlements: ["USDT (Linear)"],
    supportedAssets: ["BTC", "ETH", "BNB", "XRP", "DOGE", "SOL"],
    marginStyle: "upfront_premium",
    executionMode: "clob",
    minLotBtc: 0.01,
    minLotEth: 0.1,
    feeSchedule: VENUE_FEE_SCHEDULES.binance,
    apiProtocolNote: "eapi.binance.com REST + WS (optionMarkPrice, bookTicker)",
    regionWarning: "Гео-ограничения US / EU (ушла из ЕС 1 июля 2026)",
  },
  {
    id: "derive",
    rank: 5,
    name: "Derive V3 (ex-Lyra)",
    shortName: "Derive V3",
    type: "DeFi",
    group: "B",
    url: "https://www.derive.xyz",
    liquiditySummary: "#1 в DeFi (~80% ончейн-объема, $1.42B OI)",
    settlementType: "linear",
    settlementCurrency: "USDC",
    supportedSettlements: ["USDC (Linear, Self-Custody)"],
    supportedAssets: ["BTC", "ETH", "HYPE", "SOL"],
    marginStyle: "upfront_premium",
    executionMode: "clob",
    minLotBtc: 0.01,
    minLotEth: 0.1,
    feeSchedule: VENUE_FEE_SCHEDULES.derive,
    apiProtocolNote: "api.derive.xyz/v3 JSON-RPC · ZK-верификация Ethereum L1",
  },
  {
    id: "delta",
    rank: 6,
    name: "Delta Exchange",
    shortName: "Delta",
    type: "CEX",
    group: "B",
    url: "https://www.delta.exchange/app/options_chain",
    liquiditySummary: "$0.95B OI (Delta India) · дробные лоты, cap 3.5%",
    settlementType: "linear",
    settlementCurrency: "USD",
    supportedSettlements: ["USD (Global)", "INR (Delta India)"],
    supportedAssets: ["BTC", "ETH"],
    marginStyle: "upfront_premium",
    executionMode: "clob",
    minLotBtc: 0.001,
    minLotEth: 0.01,
    feeSchedule: VENUE_FEE_SCHEDULES.delta,
    apiProtocolNote: "API v2 REST/WS (Global & India) · строгий парсинг decimal-строк",
  },
  {
    id: "paradex",
    rank: 7,
    name: "Paradex (Starknet)",
    shortName: "Paradex",
    type: "DeFi",
    group: "B",
    url: "https://app.paradex.trade",
    liquiditySummary: "#2 DeFi по OI ($161M OI) · 0% комиссия retail",
    settlementType: "linear",
    settlementCurrency: "USDC",
    supportedSettlements: ["USDC (Linear, Starknet)"],
    supportedAssets: ["BTC", "ETH", "SOL", "XRP", "HYPE", "AVAX"],
    marginStyle: "upfront_premium",
    executionMode: "clob",
    minLotBtc: 0.01,
    minLotEth: 0.1,
    feeSchedule: VENUE_FEE_SCHEDULES.paradex,
    apiProtocolNote: "REST polling fallback (публичный WS требует SBE-кодирование)",
  },
  {
    id: "coincall",
    rank: 8,
    name: "Coincall",
    shortName: "Coincall",
    type: "CEX",
    group: "B",
    url: "https://www.coincall.com",
    liquiditySummary: "17+ альткоин-опционов (отчет $235M/нед, сен 2026)",
    settlementType: "linear",
    settlementCurrency: "USDT",
    supportedSettlements: ["USDT (Linear)"],
    supportedAssets: ["BTC", "ETH", "SOL", "XRP", "DOGE", "TRX"],
    marginStyle: "upfront_premium",
    executionMode: "clob",
    minLotBtc: 0.01,
    minLotEth: 0.1,
    feeSchedule: VENUE_FEE_SCHEDULES.coincall,
    apiProtocolNote: "REST/WS docs.coincall.com (30 req/2s) · тонкие дальние альты",
  },
  {
    id: "aevo",
    rank: 9,
    name: "Aevo Options",
    shortName: "Aevo",
    type: "DeFi",
    group: "B",
    url: "https://app.aevo.xyz/option",
    liquiditySummary: "#3 DeFi по премиям ($2.9M/30д) · есть MCP-сервер",
    settlementType: "linear",
    settlementCurrency: "USDC",
    supportedSettlements: ["USDC (Linear, L2 CLOB)"],
    supportedAssets: ["BTC", "ETH", "SOL", "DOGE", "AVAX"],
    marginStyle: "upfront_premium",
    executionMode: "clob",
    minLotBtc: 0.01,
    minLotEth: 0.1,
    feeSchedule: VENUE_FEE_SCHEDULES.aevo,
    apiProtocolNote: "api.aevo.xyz REST + WS (~100 req/min) · open-source MCP",
  },
  {
    id: "kraken",
    rank: 10,
    name: "Kraken Pro Options",
    shortName: "Kraken Pro",
    type: "CEX",
    group: "B",
    url: "https://pro.kraken.com",
    liquiditySummary: "Запуск окт 2026 (EEA/CySEC) · RFQ + фьючерсная маржа",
    settlementType: "linear",
    settlementCurrency: "USD",
    supportedSettlements: ["USD Cash-Settled (30+ залогов)"],
    supportedAssets: ["BTC", "ETH"],
    marginStyle: "futures_margin",
    executionMode: "rfq",
    minLotBtc: 0.1,
    minLotEth: 1,
    feeSchedule: VENUE_FEE_SCHEDULES.kraken,
    apiProtocolNote: "Фаза 1: только RFQ (без публичного CLOB-стакана)",
    regionWarning: "EEA / CySEC · маржинальное исполнение без предоплаты премии",
  },
];

export const VENUE_BY_ID: Record<VenueId, VenueMetadata> = Object.fromEntries(
  TOP_10_VENUES.map((v) => [v.id, v]),
) as Record<VenueId, VenueMetadata>;

export const INSTITUTIONAL_BENCHMARKS: InstitutionalBenchmark[] = [
  {
    id: "cme",
    name: "CME Group Crypto Options",
    regulator: "CFTC Regulated (US)",
    marketLabel: "Институциональный бенчмарк · 24/7 с мая 2026",
    btcOiUsdBillions: 14.8,
    ethOiUsdBillions: 2.9,
    putCallRatio: 0.62,
    skew25dPct: -3.4,
    hoursNote: "Торги 24/7 (расширены в мае 2026)",
    sourceNote: "Справочный слой (Read-Only Benchmark · без прямой крипто-покупки)",
    updatedAt: "2026-12-12",
  },
  {
    id: "nasdaq_ibit",
    name: "Nasdaq IBIT Options (BlackRock)",
    regulator: "SEC / OCC Regulated (US ETF)",
    marketLabel: "Крупнейший регулируемый пул BTC-опционов",
    btcOiUsdBillions: 27.6,
    ethOiUsdBillions: null,
    putCallRatio: 0.54,
    skew25dPct: -2.1,
    hoursNote: "Биржевые часы США (Nasdaq ISE)",
    sourceNote: "Ориентир институционального OI и Put-Call Skew (Read-Only)",
    updatedAt: "2026-12-12",
  },
];
