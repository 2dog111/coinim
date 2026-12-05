import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/insights/"] }],
    sitemap: "https://coin.im/sitemap.xml",
    host: "https://coin.im",
  };
}
