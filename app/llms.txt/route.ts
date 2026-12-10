import { cases, formatDate } from "@/lib/cases";

export const dynamic = "force-static";

// llms.txt: what the site is and where the text lives, for AI agents and search assistants.
export function GET() {
  const lines = [
    "# Coin.im",
    "",
    "> Corporate fraud cases exposed by short sellers, investigative reporters and regulators, retold in plain English: what the report found, what the stock did, what the company answered.",
    "",
    `${cases.length} cases, newest first. Every case names the investigator and links one source: the investigator's own report. A short seller's report is an allegation by an investor who profits when the shares fall; the status line of each case says whether the company denies it or a court or regulator confirmed it.`,
    "",
    "## Machine-readable",
    "",
    "- [All cases as JSON](https://coin.im/cases.json): date, company, ticker, investigator, status, title, three points, source",
    "- [RSS of the 50 newest cases](https://coin.im/feed.xml)",
    "- [Sitemap](https://coin.im/sitemap.xml)",
    "",
    "## Newest cases",
    "",
    ...cases.slice(0, 40).map((item) => `- [${item.title}](https://coin.im/cases/${item.slug}): ${item.investigator} on ${item.company}, ${formatDate(item.date)}`),
    "",
    "## Other",
    "",
    "- [Bitcoin in 2026: forecasts from $10,000 to $1.33 million](https://coin.im/crypto-forecasts): who said what about crypto in 2024–2026, and when",
    "- [Crypto incident research](https://coin.im/blog)",
    "- The domain coin.im is for sale: 8@111.bz, Telegram @simvim",
    "",
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
