import { cases } from "@/lib/cases";

export const dynamic = "force-static";

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// RSS of the 50 newest cases.
export function GET() {
  const items = cases
    .filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.date))
    .slice(0, 50)
    .map((item) => {
      const url = `https://coin.im/cases/${item.slug}`;
      return `<item><title>${escape(item.title)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid><pubDate>${new Date(`${item.date}T12:00:00Z`).toUTCString()}</pubDate><description>${escape(item.points.join(" "))}</description></item>`;
    })
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Coin.im — Corporate fraud, exposed</title><link>https://coin.im/</link><atom:link href="https://coin.im/feed.xml" rel="self" type="application/rss+xml"/><description>Corporate fraud cases exposed by short sellers, investigative reporters and regulators, retold in plain English.</description><language>en</language>${items}</channel></rss>`;
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
