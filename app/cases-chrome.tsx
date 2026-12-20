import Link from "next/link";

export function SaleNotice() {
  return (
    <div className="cx-notice" role="region" aria-label="Domain for sale">
      <p>
        <span className="cx-notice-lead">
          Domain <strong>coin.im</strong> is for sale — <strong>$20,000</strong>
        </span>
        <span className="cx-notice-sep" aria-hidden="true">·</span>
        <a href="https://t.me/simvim" rel="noopener noreferrer">Telegram @simvim</a>
        <span className="cx-notice-sep" aria-hidden="true">·</span>
        <a href="mailto:8@111.bz?subject=coin.im%20domain%20purchase%20inquiry">8@111.bz</a>
      </p>
    </div>
  );
}

export function CasesHeader() {
  return (
    <header className="cx-header">
      <Link className="cx-wordmark" href="/">Coin.im</Link>
      <nav aria-label="Main navigation">
        <Link href="/old">Cases</Link>
        <Link href="/blog">Crypto research</Link>
      </nav>
    </header>
  );
}

// `cases` adds the line about short sellers' reports; pages without cases leave it out.
export function CasesFooter({ cases = true }: { cases?: boolean }) {
  return (
    <footer className="cx-footer">
      <p>Coin.im · Corporate fraud, exposed.</p>
      {cases ? (
        <p>
          A short seller&apos;s report is an allegation by an investor who profits when the shares fall. Each case says what the report
          claims, what happened to the stock and what the company answered.
        </p>
      ) : null}
      <p>
        Domain sale and contact: <a href="mailto:8@111.bz">8@111.bz</a> ·{" "}
        <a href="https://t.me/simvim" rel="noopener noreferrer">Telegram @simvim</a>
      </p>
    </footer>
  );
}
