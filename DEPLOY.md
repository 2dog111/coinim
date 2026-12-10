# Deployment and legacy recovery

Target: aiagentiva, IP 193.181.215.57, SSH alias `ops`. The live OS hostname currently reports `mail.atm.bz`; verify IP and paths before acting. Keep DNS, certificates and mail routing unchanged.

New service: `coin-im-planner`, isolated account `coinplanner`, loopback port 3216. Code: `/opt/coin-im-planner/current`, releases in `/opt/coin-im-planner/releases/`. Secrets: `/etc/coin-im-planner/planner.env` (root only). Reverse proxy: `/etc/nginx/conf.d/coin.im.conf`.

Traffic insights write `/var/lib/coin-im-planner/insights.json`. Create this directory owned by `coinplanner`, mode `0700`, and add independent 32-byte random hex `INSIGHTS_SECRET` and `INSIGHTS_HASH_KEY` values to the root-only environment file. The dashboard URL is `/insights/<INSIGHTS_SECRET>`; keep Nginx access logging off for that path. Hourly aggregates retain keyed visitor identifiers and country codes for 31 days; IP addresses and user-agent strings are not persisted. Country lookup sends the client IP to `https://api.country.is` for a country-only estimate; the service says it does not log requests. Visitors without a usable IP or country result are marked unknown.

The normal provider is the configured Vertex-compatible endpoint. If Vertex capacity is unavailable, the service can use Market Scan's authenticated Gemini web tab by setting `LLM_PROVIDER=market-scan-gemini-web`, `MARKET_SCAN_WEBCHAT_URL=https://mscan.biz/scan/api/webchat`, and a dedicated operator `MARKET_SCAN_WEBCHAT_KEY` in the root-only environment file. The web route is asynchronous and may take minutes, so its Nginx `/api/` `proxy_read_timeout` must be increased above `MARKET_SCAN_WEBCHAT_TIMEOUT_MS` before enabling it. Never put the Market Scan key in the repository or browser bundle.

Routine release: push `main`, then run `scripts/deploy/deploy.sh` (build on the server from the pushed commit, symlink switch, restart, loopback and public checks, rollback on failure, removal of superseded releases). The manual procedure it automates: build with the lockfile on the Linux host in a temporary staging directory. Copy `.next/standalone` and `.next/static` into a fresh release, plus `public` if it exists. Create `.next/cache` in the release, owned by `coinplanner`, before starting the service; the systemd `ReadWritePaths` setting requires that path. Do not copy `.env*`, source archives or developer evidence into the release. Start the service and check loopback status and homepage before switching Nginx. Run `nginx -t`, reload and verify HTTPS, assets, same-origin API requests and a real synthetic chat. Remove superseded code and staging directories only after successful public checks.

## Retired product

The final encrypted legacy bundle lives in the private R2 bucket `telegamarket-backups`, prefix `aiagentiva/coin-im-retired/`. It contains the production website, old backend source, SQLite records, encrypted enquiry files, configuration, keys and service definitions. A separate encrypted local-source archive is part of the same retirement set. Both are verified by downloading and comparing bytes. The production archive is also decrypted and its tar contents checked before upload; SQLite integrity and foreign keys are checked.

The AES-256-CBC envelope uses PBKDF2 with 200,000 iterations. The random recovery passphrase is stored at `/etc/coin-im-planner/legacy-backup.pass` and on the owner's Mac at `~/.config/coin-im-backup/recovery.pass`; do not print or commit it. SHA-256 checksums in the verification report must be checked before decryption.

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -pass file:/etc/coin-im-planner/legacy-backup.pass \
  -in legacy-production.tar.gz.enc -out legacy-production.tar.gz
```

Do not restart the old payment/outbox services as part of routine recovery. Restoring the old product requires a new owner instruction. Legacy working data remains in `/var/lib/coin-im-market` and `/var/lib/coin-im-open`; key/config directories remain under `/etc`. Code, old runtime environments and old service definitions are removed after successful replacement. Uploaded screenshots and enquiry files must not be deleted as code.

## Verified release: 2026-10-26

`/opt/coin-im-planner/releases/20261026-visible-controls-979f712` is the active question-first chat release. Budget, maximum loss, deadline, date and additional fields remain visible without disclosure buttons. The first public mobile viewport contains the primary action. A real production Gemini analysis completed with the user's budget, loss limit and deadline preserved. A temporary upstream `429 RESOURCE_EXHAUSTED` is presented as a clear retry state while retaining the calculated plan. Market data remains intentionally unavailable. Legacy retirement archives below are unchanged. Final release verification and cleanup are recorded in `docs/VERIFICATION.md` and `PROGRESS.md`.

Retirement archive checksums:

- `legacy-local-source.tar.gz.enc`: `6f0e48a2a498009f7db63300522bebdac6ead991b1970145c4a31e0a0e498ead`
- `legacy-production.tar.gz.enc`: `6efdc73fb5d3174a39f72273d1968fa45e05b66ac547715f7f01e88f954a59ce`

Only these two parts of the same legacy retirement set are stored under the R2 retirement prefix. No legacy code remains on the application server or in a second local checkout. The new repository retains all prior Git history.

## Verified release: 2026-11-01

`/opt/coin-im-planner/releases/20261101-hallmark-fc6ac5e` is the active and only application code release. It contains the Almanac redesign, the planner-first homepage, `/blog`, and the 38-source Binance incident report. Commit `fc6ac5e` is on GitHub `main`. Local and Linux builds, 40 tests, TypeScript, ESLint, Hallmark and responsive Chromium checks passed. Public homepage, blog, article, API status and GA collection were verified; production chat and Mobile Safari were not run. The canonical encrypted current R2 snapshot was replaced only after a temporary copy passed download comparison, decryption and archive listing. Snapshot SHA-256: `eee743a3d629dee72dde7e17b981eaad361cac1b80ea730b039d19b28e6252a0`.

## Verified release: domain sale banner, 2026-11-01

`/opt/coin-im-planner/releases/20261101-domain-sale-524bae3` is the active and only code release. Commit `524bae3` adds the `$70,000` sale banner and purchase email link across public pages. Local/Linux builds, 40 tests and responsive Chromium checks passed. The refreshed canonical R2 snapshot SHA-256 is `45eb5e7f0b95fe989341253392a167ba75177ef77dee5619e7e881214aaf0c91`.

## Verified release: Superdesign reference redesign, 2026-11-01

`/opt/coin-im-planner/releases/20261101-superdesign-04d65b7` is the active and only code release. Commit `04d65b7` rebuilds the public UI around the Superdesign reference selected from `lll.bz/ii`: a centered task promise, the real planner as the first visual object, and comparison, exit-plan and research cards below. The English `Domain for sale — $70,000` CTA, email, blog, Binance report, GA4, private insights and chat/calculator behavior remain intact. Local and Linux Node 22.23.2 builds, 40 tests, TypeScript, ESLint and responsive Chromium journeys passed. A real production chat completed with HTTP 200, one `done` event, no error event and 2,184 answer characters. The refreshed canonical R2 snapshot passed temporary upload/download comparison, decryption, archive listing and canonical re-download comparison; only `coin-im-active.tar.gz.enc` remains. Snapshot SHA-256: `aade076efe29daea7d5e3d8cc6afc333464233fa464dcd85ab71660a87dece18`.

## Verified release: Telegram contact, 2026-11-19

`/opt/coin-im-planner/releases/20261119-simvim-ca9a710` is the active and only code release. Commit `ca9a710` adds the Telegram `@simvim` contact beside `8@111.bz` in the header, home footer and shared footer. Local typecheck, ESLint and 42 tests passed; the Linux Node 22.23.2 build needed `npm ci --force` because the lockfile carries the macOS-only `fsevents`. Loopback and public homepage, blog and `/api/status` returned 200 with the link present; desktop Chromium 1440×900 showed no console errors or horizontal overflow. The encrypted R2 snapshot was not refreshed for this text-only change.

## Verified release: corporate fraud cases feed, 2026-11-22

`/opt/coin-im-planner/releases/20261122-cases-f467832` is the active and only code release. Commit `f467832` replaces the COIN homepage with a reading feed of corporate fraud cases exposed by short sellers (idea.bz-style single column): a small top line with the domain sale, `8@111.bz` and Telegram `@simvim`, a short first screen, then cards with a headline, three points and a link to the full English text at `/cases/<slug>`. Cases live in `lib/cases.ts`; each links only the investigator's own report, or nothing when the report is gone. First case: Scorpion Capital on Abivax. The COIN code stays in the repository but is no longer routed from `/`; `/blog` is unchanged. Local typecheck, ESLint, 42 tests and builds passed; Linux build used `npm ci --force` as before. Public `/`, `/cases/abivax-scorpion-capital`, `/blog` and `/api/status` returned 200; desktop Chromium 1440×900 showed no console errors or horizontal overflow. Mobile was not tested. The encrypted R2 snapshot was not refreshed.

## Verified release: all cases, 2026-11-22

`/opt/coin-im-planner/releases/20261122-cases-f9d9bac` is the active and only code release. Commit `f9d9bac` publishes 293 cases from Market Scan exposes, newest first. `scripts/cases/import_exposes.py posts.json lib/cases-data.json` rebuilds the data: three points per card from the post's own sentences, and the investigator's own report as the only link, kept only when it opened at import time (194 of 293). The hand-edited Abivax case replaces the imported one. Typecheck, ESLint and builds passed. Public `/`, a case page, `/blog` and `/api/status` returned 200; desktop Chromium 1440×900 showed 293 cards, no console errors and no horizontal overflow. Mobile was not tested; the R2 snapshot was not refreshed.

## Verified release: repeats removed, 2026-11-22

`/opt/coin-im-planner/releases/20261122-cases-4751b10` is the active and only code release. Commit `4751b10` makes the import keep one post per investigation: same company under another name or ticker, or same-day text of one investigation about a neighbouring company (AMD/IEIT Systems, Sony/Ericsson). Eleven repeats were removed; 282 cases remain, 200 with the investigator's report link. 42 tests, typecheck, ESLint and builds passed. Public `/`, `/cases/amd`, `/blog` and `/api/status` returned 200, removed case URLs return 404; desktop Chromium 1440×900 showed 282 cards with no console errors or overflow. Mobile not tested; R2 snapshot not refreshed.

## Verified release: relay noise cleaned, 2026-11-22

`/opt/coin-im-planner/releases/20261122-cases-8fa6b32` is the active and only code release. Commit `8fa6b32` cleans every case: `scripts/cases/clean_text.py` keeps the fact of «an outlet reported that X», drops sentences that only say which site published, summarized or reprinted a story, and tracker-only share moves since the report; The Bear Cave and Activ8 Insights are not shown as the investigator beside a real one; posts with under 60 words left are not published. 280 cases. 42 tests, typecheck, ESLint and builds passed; public `/`, a case page, `/blog` and `/api/status` returned 200, the homepage has no tracker or reprint mentions, desktop Chromium 1440×900 showed 280 cards without errors. Mobile not tested; R2 snapshot not refreshed.

## Verified release: US 2026 sweep, 2026-11-23

`/opt/coin-im-planner/releases/20261123-cases-358c9ef` is the active and only code release. Commit `358c9ef` adds 97 cases from Market Scan's US 2026 search; 377 cases, newest first, 258 with a link. The link is the lead investigator's own report on its own site that names the company: reviews of other people's reports (A Peek Behind the Numbers, other newsletters), listing pages (`/category/`, `/tags/`, `/about-us`) and a fund's other report attached to a post are dropped. Repeats merge only when company and investigator agree; a merged case keeps an already published address, so no earlier case URL broke. «Reported by Bloomberg»-type clauses are removed. 42 tests, typecheck, ESLint and builds passed; public `/`, case pages, `/blog` and `/api/status` returned 200; desktop Chromium 1440×900 showed 377 cards, no console errors or overflow. Mobile not tested; R2 snapshot not refreshed.

## Verified release: three new cases, agent workflow, 2026-12-05

`/opt/coin-im-planner/releases/20261205-1443-5ad9f14` is the active and only code release, made with `scripts/deploy/deploy.sh`. Commit `5ad9f14` adds three hand-written cases checked against the originals: the SEC complaint against Freedom Holding (December 4), Hunterbrook on Arm (December 3) and Grizzly Research on OHB (December 2); 380 cases. Hand-edited cases moved to `lib/cases-edited.json` with `tests/cases.test.ts`. New: `/robots.txt`, `/sitemap.xml`, `/feed.xml`, `/llms.txt`, `/cases.json`, JSON-LD on case pages, `AGENTS.md`, GitHub Actions CI. The homepage records the visit after the response (the country lookup no longer delays it). Next.js 16.4.3 → 16.5.0 because the build refused the older version over a known vulnerability. `scripts/deploy/coin.im.conf` now matches the server file (it had drifted: `/insights/` location, 240 s API timeout). 45 tests, typecheck, ESLint, local and Linux builds and CI passed. Public `/`, the three case pages, `/blog`, `/api/status` and the five new files returned 200; desktop Chromium 1440×900 showed 380 cards, no console or HTTP errors, no horizontal overflow. Mobile not tested; R2 snapshot not refreshed.

## Verified release: crypto forecasts post, 2026-12-10

`/opt/coin-im-planner/releases/20261210-0529-ce8ce22` is the active and only code release, made with `scripts/deploy/deploy.sh`. Commit `ce8ce22` adds the crypto forecasts post to the homepage above the cases and at `/crypto-forecasts`, plus sitemap and llms.txt entries. Typecheck, ESLint, 45 tests, local and Linux builds and CI passed. Public `/`, `/crypto-forecasts`, `/llms.txt`, `/sitemap.xml` and the deploy script's page set returned 200; desktop Chromium 1440×900 showed no console or HTTP errors and no horizontal overflow. Mobile not tested; R2 snapshot not refreshed.

## Verified release: all 147 people with dated statements, 2026-12-10

`/opt/coin-im-planner/releases/20261210-0827-346a9fb` is the active and only code release, made with `scripts/deploy/deploy.sh`. Between `ce8ce22` and it, `5bedee8` tightened the post and added social texts, `d873701` listed all 147 people at `/crypto-forecasts` with a homepage link, `c9945f5` and `346a9fb` added statements found with Market Scan. Typecheck, ESLint, 45 tests, local and Linux builds and CI passed. Public `/`, `/crypto-forecasts` (147 people, 427 statements) and the deploy script's page set returned 200; desktop Chromium 1440×900 and a 390px viewport showed no console or HTTP errors and no horizontal overflow. Real mobile devices not tested; R2 snapshot not refreshed.
