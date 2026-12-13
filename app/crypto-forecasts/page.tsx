import type { Metadata } from "next";
import Link from "next/link";
import { forecastsPost as post } from "@/lib/forecasts";
import { peopleCount, peopleGroups } from "@/lib/forecasts-people";
import { formatDate } from "@/lib/cases";
import { CasesFooter, CasesHeader, SaleNotice } from "../cases-chrome";
import "../cases.css";

const description = `What ${peopleCount} founders, investors, bankers, economists and politicians said about crypto in 2024–2026, with dates.`;

export const metadata: Metadata = {
  title: `${post.title} | Coin.im`,
  description,
  alternates: { canonical: `/${post.slug}` },
  openGraph: { type: "article", url: `/${post.slug}`, siteName: "Coin.im", title: post.title, description },
  twitter: { card: "summary", title: post.title, description },
};

export default function ForecastsPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description,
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
        <article className="fx" id="forecasts" aria-labelledby="fx-title">
          <p className="fx-kicker">
            {post.kicker} · <time dateTime={post.date}>{formatDate(post.date)}</time>
          </p>
          <h1 id="fx-title">{post.title}</h1>
          <p className="fx-lead">{description}</p>
          <p className="fx-lead">{post.prices}</p>
          <nav className="fx-nav" aria-label="Groups">
            {peopleGroups.map((group) => (
              <a key={group.id} href={`#${group.id}`}>
                {group.heading} ({group.people.length})
              </a>
            ))}
          </nav>
          {peopleGroups.map((group) => (
            <section key={group.id} id={group.id} className="fx-section" aria-labelledby={`${group.id}-h`}>
              <h2 id={`${group.id}-h`}>{group.heading}</h2>
              <ul className="fx-people">
                {group.people.map((person) => (
                  <li key={person.who}>
                    <p className="fx-person">
                      <strong>{person.who}</strong>, {person.role}
                    </p>
                    {person.said.map((line) => (
                      <p key={line} className="fx-said">
                        {line}
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="cx-back">
            <Link href="/old">← All cases</Link>
          </p>
        </article>
      </main>
      <CasesFooter cases={false} />
    </div>
  );
}
