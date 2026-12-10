import Link from "next/link";
import { forecastsPost as post } from "@/lib/forecasts";
import { peopleCount } from "@/lib/forecasts-people";
import { formatDate } from "@/lib/cases";

// The crypto forecasts block on the homepage: headline, five sections with examples, a link to everyone.
export function ForecastsPost() {
  return (
    <article className="fx" id="forecasts" aria-labelledby="fx-title">
      <p className="fx-kicker">
        {post.kicker} · <time dateTime={post.date}>{formatDate(post.date)}</time>
      </p>
      <h2 id="fx-title">
        <Link href={`/${post.slug}`}>{post.title}</Link>
      </h2>
      <p className="fx-lead">{post.dek}</p>
      <p className="fx-lead">{post.prices}</p>
      {post.sections.map((section) => (
        <section key={section.heading} className="fx-section">
          <h3>{section.heading}</h3>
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
      <Link className="cx-read fx-all" href={`/${post.slug}`}>
        All {peopleCount} people: what each said, and when <span aria-hidden="true">→</span>
      </Link>
    </article>
  );
}
