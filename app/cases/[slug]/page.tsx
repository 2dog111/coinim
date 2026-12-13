import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cases, findCase, formatDate } from "@/lib/cases";
import { CasesFooter, CasesHeader, SaleNotice } from "../../cases-chrome";
import "../../cases.css";

export function generateStaticParams() {
  return cases.map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const item = findCase((await params).slug);
  if (!item) return {};
  return {
    title: `${item.title} | Coin.im`,
    description: item.points[0],
    alternates: { canonical: `/cases/${item.slug}` },
    openGraph: { type: "article", url: `/cases/${item.slug}`, siteName: "Coin.im", title: item.title, description: item.points[0] },
    twitter: { card: "summary", title: item.title, description: item.points[0] },
  };
}

export default async function CasePage({ params }: { params: Promise<{ slug: string }> }) {
  const item = findCase((await params).slug);
  if (!item) notFound();
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: item.title,
    description: item.points[0],
    datePublished: /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : undefined,
    inLanguage: "en",
    mainEntityOfPage: `https://coin.im/cases/${item.slug}`,
    about: { "@type": "Organization", name: item.company, ...(item.ticker ? { tickerSymbol: item.ticker } : {}) },
    publisher: { "@type": "Organization", name: "Coin.im", url: "https://coin.im" },
    ...(item.source ? { isBasedOn: item.source.url } : {}),
  };
  return (
    <div className="cx">
      <a className="cx-skip" href="#case">Skip to text</a>
      <SaleNotice />
      <CasesHeader />
      <main>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
        <article className="cx-article" id="case">
          <p className="cx-meta">
            <time dateTime={item.date}>{formatDate(item.date)}</time>
            <span>{item.investigator}</span>
            <span>
              {item.company}
              {item.ticker ? ` (${item.ticker})` : ""}
            </span>
            <span>{item.status}</span>
          </p>
          <h1>{item.title}</h1>
          {item.body.map((paragraph, index) => (
            <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>
          ))}
          {item.source ? (
            <p className="cx-source">
              Source: <a href={item.source.url} rel="noopener noreferrer">{item.source.label}</a>
            </p>
          ) : null}
          <p className="cx-back">
            <Link href="/old">← All cases</Link>
          </p>
        </article>
      </main>
      <CasesFooter />
    </div>
  );
}
