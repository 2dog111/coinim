import { cases, formatDate } from "@/lib/cases";

export const dynamic = "force-static";

export function GET() {
  const lines = [
    "# Coin.im · OptiFlow",
    "",
    "> Crypto options aggregator across the Top-10 liquidity venues (Deribit, OKX, Bybit, Binance, Derive V3, Delta Exchange, Paradex, Coincall, Aevo, Kraken Pro) with deterministic Black-Scholes & L2 VWAP All-In pricing and AI forecast matching.",
    "",
    "## Primary Product",
    "",
    "- [OptiFlow Crypto Options Aggregator](https://coin.im/): AI forecast matcher, Top-10 All-In comparison matrix, Phase-2 agent sandbox",
    "- [Aggregated Options Market JSON](https://coin.im/api/options/market?asset=ETH)",
    "",
    "## Preserved Archive & Research",
    "",
    `- [Archived corporate fraud feed (/old)](https://coin.im/old): ${cases.length} cases from 2025–2026`,
    "- [All cases as JSON](https://coin.im/cases.json)",
    "- [RSS of the 50 newest cases](https://coin.im/feed.xml)",
    "- [Bitcoin in 2026: forecasts from $10,000 to $1.33 million](https://coin.im/crypto-forecasts)",
    "- [Crypto incident research](https://coin.im/blog)",
    "- [Sitemap](https://coin.im/sitemap.xml)",
    "",
    "## Newest Archived Cases",
    "",
    ...cases
      .slice(0, 25)
      .map(
        (item) =>
          `- [${item.title}](https://coin.im/cases/${item.slug}): ${item.investigator} on ${item.company}, ${formatDate(item.date)}`,
      ),
    "",
  ];
  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
