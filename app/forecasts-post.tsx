import Link from "next/link";
import { forecastsPost as post } from "@/lib/forecasts";
import { formatDate } from "@/lib/cases";

// The crypto forecasts post. On the homepage it sits above the cases under an h2; on its own page it carries the h1.
export function ForecastsPost({ standalone = false }: { standalone?: boolean }) {
  const Title = standalone ? "h1" : "h2";
  const Section = standalone ? "h2" : "h3";
  return (
    <article className="fx" id="forecasts" aria-labelledby="fx-title">
      <p className="fx-kicker">
        {post.kicker} · <time dateTime={post.date}>{formatDate(post.date)}</time>
      </p>
      <Title id="fx-title">{standalone ? post.title : <Link href={`/${post.slug}`}>{post.title}</Link>}</Title>
      <p className="fx-lead">{post.dek}</p>
      <p className="fx-lead">{post.prices}</p>
      {post.sections.map((section) => (
        <section key={section.heading} className="fx-section">
          <Section>{section.heading}</Section>
          {section.intro ? <p className="fx-intro">{section.intro}</p> : null}
          <ul>
            {section.items.map((item) => (
              <li key={`${item.who}-${item.said.slice(0, 24)}`}>
                <strong>{item.who}</strong>
                {item.tag ? `, ${item.tag}` : ""}: {item.said}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {standalone ? (
        <p className="cx-back">
          <Link href="/">← All cases</Link>
        </p>
      ) : null}
    </article>
  );
}
