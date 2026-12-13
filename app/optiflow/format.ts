export function formatUsd(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return "$0.00";
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
}

export function formatSignedUsd(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "$0";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  const abs = Math.abs(value);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatSignedPct(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "0.0%";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(decimals)}%`;
}

export function formatDateEn(isoDate: string): string {
  const ts = Date.parse(`${isoDate}T08:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(ts));
}

export function formatShortDateEn(isoDate: string): string {
  const ts = Date.parse(`${isoDate}T08:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(ts));
}

export function formatUtcTime(epochMs: number): string {
  if (!Number.isFinite(epochMs)) return "—";
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(new Date(epochMs));
}

// Keep legacy aliases exported so any external import remains type-safe
export const formatDateRu = formatDateEn;
export const formatShortDateRu = formatShortDateEn;

export const PLAIN_GLOSSARY: Record<string, { title: string; body: string }> = {
  put: {
    title: "Put Option (Downside Bet)",
    body: "Pays the difference when spot finishes below the strike at expiry. Your maximum loss is fixed to the premium paid upfront.",
  },
  call: {
    title: "Call Option (Upside Bet)",
    body: "Pays the difference when spot finishes above the strike at expiry. Your maximum loss is fixed to the premium paid upfront.",
  },
  expiry: {
    title: "Expiry Date",
    body: "The date the option settles at 08:00 UTC. You do not have to wait until expiry — you can sell the contract earlier on the orderbook.",
  },
  breakeven: {
    title: "Breakeven Price",
    body: "The spot price at expiry where net profit reaches $0 after entry premium and exchange fees.",
  },
  allIn: {
    title: "All-In Price (L2 VWAP + Fee Cap)",
    body: "Actual average cost per contract for your ticket size: sweeps live L2 orderbook depth and adds the exchange fee with its premium cap applied.",
  },
  feeCap: {
    title: "Exchange Fee Cap",
    body: "Maximum share of option premium an exchange charges in fees: 0% on Paradex retail, 3.5% on Delta India, 7% on OKX/Bybit, 10% on Binance, 12.5% on Deribit/Derive/Aevo.",
  },
  inverse: {
    title: "Inverse Settlement (ETH / BTC)",
    body: "Premium and payout settle in the coin itself. Coin ROI rises faster in a crash, but idle coin collateral on your account loses USD value.",
  },
  linear: {
    title: "Linear Settlement (USDT / USDC)",
    body: "Premium and payout settle in stablecoins — straightforward USD accounting with no coin-collateral drag.",
  },
  probability: {
    title: "Implied Hit Probability",
    body: "The probability of finishing past breakeven currently priced into option implied volatility (IV).",
  },
  ivShift: {
    title: "Early-Exit IV Shift",
    body: "Sharp selloffs usually push implied volatility higher, raising the Black-Scholes resale value of an option sold before expiry.",
  },
};
