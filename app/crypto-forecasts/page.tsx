import type { Metadata } from "next";
import { forecastsPost as post } from "@/lib/forecasts";
import { CasesFooter, CasesHeader, SaleNotice } from "../cases-chrome";
import { ForecastsPost } from "../forecasts-post";
import "../cases.css";

export const metadata: Metadata = {
  title: `${post.title} | Coin.im`,
  description: post.dek,
  alternates: { canonical: `/${post.slug}` },
  openGraph: { type: "article", url: `/${post.slug}`, siteName: "Coin.im", title: post.title, description: post.dek },
  twitter: { card: "summary", title: post.title, description: post.dek },
};

export default function ForecastsPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.dek,
    datePublished: post.date,
    inLanguage: "en",
    mainEntityOfPage: `https://coin.im/${post.slug}`,
    publisher: { "@type": "Organization", name: "Coin.im", url: "https://coin.im" },
  };
  return (
    <div className="cx">
      <a className="cx-skip" href="#forecasts">Skip to text</a>
      <SaleNotice />
      <CasesHeader />
      <main>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
        <ForecastsPost standalone />
      </main>
      <CasesFooter cases={false} />
    </div>
  );
}
