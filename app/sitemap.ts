import type { MetadataRoute } from "next";
import { cases } from "@/lib/cases";

const origin = "https://coin.im";

export default function sitemap(): MetadataRoute.Sitemap {
  const newest = cases.find((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.date))?.date;
  return [
    { url: `${origin}/`, lastModified: "2026-12-13", changeFrequency: "daily", priority: 1 },
    { url: `${origin}/crypto-forecasts`, lastModified: "2026-12-10", changeFrequency: "monthly", priority: 0.6 },
    { url: `${origin}/blog`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${origin}/blog/binance-hot-wallet-incident`, changeFrequency: "yearly", priority: 0.3 },
    ...cases.map((item) => ({
      url: `${origin}/cases/${item.slug}`,
      lastModified: /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : undefined,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
    ...(newest ? [{ url: `${origin}/old`, lastModified: newest, changeFrequency: "monthly" as const, priority: 0.2 }] : []),
  ];
}
