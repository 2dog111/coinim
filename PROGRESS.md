# coin.im rebuild

## Form simplification — 2026-11-01

Source `b0feef0`: one question, exact budget/loss fields, a full-width deadline choice and a conditional calendar. Removed duplicate amount sliders/presets, empty Clear action, decorative input tabs and repeated starter prompts. Strengthened field borders and text contrast, aligned labels, placed advanced options before submission in DOM and visual order, and kept invalid input errors in the form. Local Chromium 151 journeys at 390×844 and 1440×900 passed; 40 tests, ESLint, TypeScript and production build passed.

Published to https://coin.im/ as `20261101-form-b0feef0` and pushed to GitHub main. Linux production build passed; service is active. Public desktop/narrow Chromium interaction assertions passed with no console/page/HTTP errors or horizontal overflow. The network report contains only Google Analytics beacon cancellations during browser shutdown. Narrow Chromium is emulation, not Mobile Safari. No fresh provider-chat smoke was run for this frontend change.

The encrypted active R2 backup was downloaded, byte-compared and decrypted successfully before replacing the canonical backup; SHA-256 `add5134acbe87def0d7a5d43c8be3e91786ab01d730aae25aad462c856349935`. Previous code release and temporary server build/archive files were removed after verification; working data and Git history remain intact.

## Objective
Replace the old coin.im product with the English trade-planning assistant specified in the owner's attachment. Publish to the existing domain and GitHub. Keep a verified legacy website backup in Cloudflare R2 before retiring old code. Preserve working data and Git history.

## Confirmed
- New workspace was empty, without commits or remote.
- Legacy repository: 2dog111/coinim, default branch main, public.
- Production host per deployment docs: aiagentiva, 193.181.215.57.
- No Sites hosting, DNS or mail changes are needed.

## In progress
Inspect live deployment and backup targets; implement typed calculator, shared brief, server AI adapter and accessible two-section UI.

## Next
Unit/API/interaction checks, production build, real provider smoke, verified R2 archive, deployment, public checks, old-code cleanup, GitHub push.

## Verification before cutover
- 20 unit/API tests pass; typecheck and lint pass.
- Production builds succeeded locally and on Linux / Node 22.23.2.
- Isolated Chromium desktop 1440x900 and narrow 390x844: form, example loading/invalidation, conflicts, free-text submission, modal focus/Escape, copy, reset, stop/retry and overflow passed with no unexpected console errors.
- Actual Gemini requests succeeded directly, through the local API stream, and in the browser including a follow-up that retained the loss budget.
- Local-source retirement archive verified by R2 download and byte comparison. SHA-256: `6f0e48a2a498009f7db63300522bebdac6ead991b1970145c4a31e0a0e498ead`.
- New server service is running on loopback; status reports calculator/chat available and market data unavailable.

## Next
Complete consistent production retirement archive, switch Nginx, verify public browser/API/chat, clean old code, push replacement to the existing GitHub main branch without rewriting history.

## Public release, 2026-10-26
- Published at https://coin.im/ on aiagentiva, release `20261026-trade-planner-v1`.
- HTTPS homepage and `/api/status` return 200; calculator/chat true, marketData false. Nginx config passed validation. The first immediate post-reload probe reached an old worker and returned 404; subsequent direct-host and public probes returned 200.
- Public Chromium 1440x900 and 390x844 interaction suite passed with no unexpected console errors or horizontal page overflow.
- Production provider smoke: HTTP 200, complete streamed Gemini answer (2,212 characters), no error event.
- Production retirement archive round-trip SHA-256: `6efdc73fb5d3174a39f72273d1968fa45e05b66ac547715f7f01e88f954a59ce`.
- R2 retirement set: `aiagentiva/coin-im-retired/legacy-local-source.tar.gz.enc` and `legacy-production.tar.gz.enc`. Local-source archive 112,724,256 bytes; production archive 14,693,184 bytes. The production SQLite integrity and foreign-key checks passed.
- Old local checkout removed only after clean Git-state, matching history and archive-hash checks. Its Git history is preserved in this repository and the encrypted archive.
- Old server code, runtime environments, background services, previous database backup generations and temporary staging files retired after public verification. Working legacy database, enquiry files and keys remain intact.
- No live quotes, exchange execution, wallet integration, email or Telegram messages were added or sent.
- Narrow Chromium checks are responsive emulation, not an iPhone/Mobile Safari test.

## Completed
- Final source: 21 unit/API tests, TypeScript, ESLint and production build passed.
- Final public Chromium desktop/narrow suite passed. The final real Gemini follow-up returned HTTP 200 and 1,805 answer characters, preserved the $1,000 user loss budget despite a third-party $50,000 reference, and retained the resolved 2027-04-26 deadline.
- The final release is `20261026-trade-planner-v1`; the preceding new-build release and temporary build directory were removed after verification.
- Source is published to the existing GitHub `2dog111/coinim` main branch with `9c84d75` retained in its ancestry. No force push or history rewrite.
- No required provider environment variables are missing on production. Verified external market quotes remain intentionally unconfigured.

## Prompt 2 — implementation and release
Continue the existing application with three homepage sections, an independent interactive example, exact call thresholds, a persistent conditional plan and readable plan export. Preserve real Gemini streaming and safety boundaries. Publish to coin.im and existing GitHub main after checks. No new market-data integration or storage.

Implementation: extend shared typed inputs with an explicitly chosen commitment and user-defined reconsideration condition; distinguish these from available capital. Add full-precision zero-fee hypothetical threshold helpers. Preserve the legacy retirement archive unchanged.

### Prompt 2 progress
- Three-section UI and independent interactive example implemented; confirm-before-replace, typed commitment/reconsideration inputs, deterministic workspace artifacts and plain-text copy implemented.
- All five Chromium widths passed the complete interaction suite, including stale-response cancellation and a shortened visual viewport check. This is not real Mobile Safari/keyboard validation.
- Initial real Gemini late-thesis probe incorrectly offered a deadline extension and overgeneralized call losses. Instructions were strengthened, deterministic late-outcome explanations were added, and reasoning effort changed from minimal to low; final real-provider retest pending.
- Mathematical tests include exact crossover equality and neighbors, invalid/no crossover, fee isolation and partial call losses below the thesis target.

### Prompt 2 ready for deployment
35 tests, typecheck and lint pass. Five-width local browser suite passed. Final real late-thesis retest completed successfully and preserved constraints after instruction/reasoning refinement. Building the final Linux release next; then public matrix, provider smoke, superseded-code cleanup and GitHub push.

### Prompt 2 final release
- Deployed `20261026-conditional-plan-v2-final`; systemd active, loopback/public status healthy, Nginx configuration valid.
- Final local/Linux builds, 36 tests, TypeScript and ESLint pass.
- Numeric hallucination in a real probe led to a line-buffered prose boundary: financial figures stay in engine artifacts, rejected explanations retain the calculated plan. The guard is not a semantic truth verifier.
- Final public real-provider analysis and both target/late follow-ups completed with no stream errors and preserved the loss limit/deadline.
- Final public Chromium suite passed at all five widths with no unexpected console errors or horizontal overflow. The focus assertion waits for the actual scheduled focus callback.
- Superseded server releases and the temporary Linux build directory removed after public verification. The final release is the only application code release on the server; legacy working data and R2 retirement archives remain unchanged.
- Delivering the verified source to the existing GitHub main branch without rewriting history.

## Prompt 3 — local implementation

- Replaced the full questionnaire-first layout with one thought, three compact constraint editors and progressive assumptions. Budget and loss start unknown; the calendar horizon records whether it is still the default or a user choice.
- Added exact-entry loss and scenario sliders, formatted currency parsing, preserved zero/unknown distinctions, and kept all financial outputs in the existing deterministic engine.
- Replaced the modal/right-side chat with a central conversation workspace. Drafts survive home/workspace navigation, edits mark prose stale, and only an explicit update sends a new AI request.
- Used the supplied design package as a visual and interaction reference. Its disconnected prototype was not copied over the live provider integration.
- Local verification: 37 unit/API tests, TypeScript, ESLint and production build pass. Isolated Chromium passes at 360, 390, 430, 768 and 1440px with no unexpected console errors or horizontal overflow. A real local Gemini request completed through the API and through the rendered mobile workspace.
- This Prompt 3 implementation has not been deployed or pushed. The active public release and Cloudflare R2 legacy retirement set are unchanged.

## Compact AI-chat refinement — local

- Reworked the first viewport after owner review: one literal product promise, one AI-style composer, three inline controls and one primary action. The next interactive section now begins inside a normal mobile viewport instead of leaving a decorative blank screen.
- Added a native budget slider and fast presets while retaining exact currency entry, the existing loss slider, deadline segments, unknown-value semantics and explicit user provenance.
- Converted the result screen into a bounded AI workspace: independently scrolling history, persistent bottom composer, compact assumptions and calculations, and no footer or result overlap while chatting.
- Tightened the scenario explorer into a two-column desktop workbench and a task-ordered mobile stack; compressed the exit plan and shared visual hierarchy.
- Local checks: 37 tests, TypeScript and ESLint pass. Isolated Chromium passes the complete interaction suite at 360, 390, 430, 768 and 1440px with no unexpected console errors or horizontal overflow. Real rendered Gemini responses completed with the composer remaining visible and usable.
- This refinement remains local and uncommitted; public coin.im and the R2 retirement set were not changed.

## Reference-led chat redesign — release in progress

- Owner screenshot showed the older live Prompt 2 first screen; the subsequent local refinements had never been deployed.
- Chose Perplexity from `https://lll.bz/ii/s/perplexity.md` as the interaction reference: the working question input leads, with short example prompts and a visible path to an answer. No reference branding or assets were copied.
- Rebuilt the entry around one question, a real input, three optional budget/loss/deadline controls and concrete starter prompts. The result now starts with the user's message, a deterministic calculation, and the streamed AI response in one conversation.
- Local evidence: 37 unit/API tests, TypeScript, ESLint and production build pass; isolated Chromium passes 360, 390, 430, 768 and 1440px with no unexpected console errors or horizontal overflow. A real local Gemini answer completed with the $5,000 budget and $1,000 loss limit preserved; the composer remained usable.
- Next: build on Linux, check the new release before switch, verify public interaction and provider, remove superseded server code, and push the checked source to the existing GitHub main branch.

### Public release and correction

- The first deployed build exposed a natural-language extraction gap: a question stating "$5,000 available" and "$1,000 price-loss limit" left both settings unknown. Expanded the explicit parser, added a regression test and changed the sample question to a supported phrasing.
- Final source and Linux builds, 38 unit/API tests, TypeScript and ESLint passed. Local and public isolated Chromium interaction suites passed at 360, 390, 430, 768 and 1440px with no unexpected console errors or horizontal overflow.
- The final release is `20261026-chat-first-7818a5e`. Its first systemd start failed because the package lacked the `.next/cache` directory required by `ReadWritePaths`; creating that directory restored service. Public homepage and `/api/status` then returned 200, with calculator/chat available and market data unavailable.
- A real public 390px browser run parsed SOL, $5,000 budget, $1,000 price-loss limit and the six-month exit from a single sentence. The first answer completed at 1,311 characters, and the +20% follow-up at 980 characters. Both retained all three constraints and produced no browser errors.
- The final public first-screen screenshots at 390px and 1440px show the question, input, controls and start prompts. Narrow Chromium is responsive emulation, not Mobile Safari.
- Superseded code releases and temporary build directories are removed only after the final public checks; the R2 legacy retirement set and working data are untouched.

## Always-visible trade form — final release

- Removed click-to-expand budget, loss and deadline panels and the optional-details disclosure. Both sliders, exact amount fields, deadline buttons, date input and additional fields remain visible. The loss slider works before a budget is entered. The first-screen copy now explicitly invites a crypto trade question and follow-ups.
- The primary action ends at about 812–813px in clean 360/390×844 Chromium screenshots. The form has no horizontal overflow. Returning to edit during an in-flight response aborts the request so a late answer cannot overwrite changes.
- 39 unit/API tests, TypeScript, ESLint and local/Linux production builds passed. The complete local and public isolated Chromium suite passed at 360, 390, 430, 768 and 1440px with no unexpected console errors or horizontal overflow. This is responsive Chromium, not a real iPhone or Mobile Safari test.
- During public provider QA, Google Vertex returned `429 RESOURCE_EXHAUSTED`; the UI now shows a clear retry state and retains the brief rather than surfacing a generic transport failure. A later real public request completed with HTTP 200, a 1,398-character response and the SOL, $5,000 budget, $1,000 loss limit and three-month exit intact.
- Active release: `20261026-visible-controls-979f712`. The previous release and temporary Linux build directories were removed after public verification. The Cloudflare R2 legacy retirement set and working data were not changed.

## Gemini web release, 2026-10-28

- Added the `market-scan-gemini-web` provider mode. coin.im now sends the validated trade brief to Market Scan's authenticated `gemini-web` route, polls its asynchronous answer, and returns the existing NDJSON chat stream without exposing the operator key to the browser.
- Built and activated `/opt/coin-im-planner/releases/20261028-geminiweb-7b62d4c` on aiagentiva. The root-only environment contains a dedicated Market Scan operator key; the previous Vertex variables remain available for rollback, but the active provider is Gemini web.
- Nginx `/api/` read timeout is 240 seconds for the web provider's bounded 180-second wait. `nginx -t` passed and Nginx was reloaded.
- Loopback synthetic chat returned HTTP 200 with a complete `done` event and 1,241 answer characters. Public `https://coin.im/api/analyze` returned HTTP 200 with a complete `done` event and 1,295 answer characters; both had no error events.
- Public `/api/status` and homepage return 200; status remains `calculator=true`, `chat=true`, `marketData=false`. Isolated Chromium 390×844 and 1440×900 checks passed with no console, page, request, HTTP or overflow errors.
- Only the active release remains on the application server; temporary Linux build and QA request files were removed. GitHub main contains commit `7b62d4c` plus this deployment record.

## Binance report copy refresh — 2026-10-30

- Tightened the report copy to remove repeated facts and reader prompts. Added the Arbitrum freeze update and kept its ~$30.5M out of Binance's ~$3B cumulative total because the sources do not establish whether it is already included. Updated title, description, canonical, Open Graph and X metadata.
- Market Scan Keenable and SerpAPI searches yielded over 100 result records, including X-targeted queries. The dedicated two-account Gemini Web router completed an official-source sweep and a focused check. Its broad answer conflicted with its focused answer about whether the Arbitrum freeze is included in Binance's ~$3B total; the focused check found no source explicitly stating inclusion. The report keeps the overlap unknown and adds the Binance Square aggregate statement to the 32-entry source register. An additional broad X/independent sweep had not completed at this checkpoint.
- TypeScript, ESLint, production build and isolated Chromium checks at 390×844 and 1440×900 passed. No test suite was run. Screenshots: `qa-artifacts/binance-report-refinement/`.
- Source refresh `cbeb96b` is pushed to GitHub main and deployed as `/opt/coin-im-planner/releases/20261030-binance-refresh-cbeb96b`. Public homepage/meta/article/source/assets/status checks passed; one synthetic chat completed at HTTP 200 in 125 seconds. The superseded code release and staging files were removed after public verification. Detailed proof is in `docs/VERIFICATION.md`.
- The broad X/independent-source Gemini Web task was still `sent` at release verification; it did not produce evidence for this publication. Market Scan screened over 100 search-result records, not 100 distinct verified sources. The article contains 32 source entries. Binance's aggregate freeze post does not itemize Arbitrum; the article leaves inclusion unresolved and does not add the amount twice.
- Follow-up research found SerpAPI Google balance at 0; Keenable returned 78 records / 77 distinct URLs with irrelevant/repeated results. Market Scan Gemini Web found no withdrawal-resumption or freeze-accounting update and reconfirmed Binance's coverage pledge via SAFU and company funds. A targeted on-chain audit reports 2,961.99088155 ETH consolidated from a Binance deposit address into Binance 14 at 23:55:47 UTC while its EIP-7702 delegation remained active, with no later outgoing transfer shown. The original Shen Yu X post was unavailable; the text describes only the explorer transaction and does not attribute the event to him or label it a theft. The article now has 33 source entries.
- Copy update `b481b31` is pushed to GitHub main and deployed as `/opt/coin-im-planner/releases/20261030-binance-update-b481b31`. Public metadata, article, sources, assets, API status and synthetic chat all passed; the superseded code release was removed after checks. Detailed proof is in `docs/VERIFICATION.md`.

## Binance incident status follow-up — 2026-10-30

- Market Scan Keenable found Binance's 04:36 UTC update: deposits normal, withdrawals paused while Binance revamps the service and address controls, with resumption expected within 48 hours; Binance described multiple factors and called a compromised computer a possible entry point. Gemini Web returned stale information about the withdrawal state, so the dated official Binance post controls the copy.
- Updated the article with that service status and the Aave assessment: one attacker position, $59.9M USDT collateral against 19,762 WETH / $43.8M debt, and Aave's reserve freezes (175 V3 reserves across 16 networks; 117 V4 across four). The register now has 35 source entries. Unverified FDUSD claims were excluded. Commit `cea7ed5` is on GitHub `main`.
- The report-only release passed Linux build and page/API checks, but synthetic chat probes returned 502 during a concurrent service/release change. The active release was then found to be `/opt/coin-im-planner/releases/20261030-insights-d9933ea`, a descendant of `cea7ed5`; it is active and the service is active. Public HTTPS confirms the updated article, SEO title/description/canonical and both official Binance X links; `/api/status` returns 200 with chat enabled. No synthetic chat was repeated after the concurrent release. The insights release was preserved; no server switch or cleanup was made.

## TRM follow-up to Binance incident report — 2026-10-30

- Market Scan Google search via Keenable (five targeted queries) and its two-account Gemini Web router checked the user-supplied update. Keenable fetched the full TRM Labs report. It estimates $6.36B transferred from Binance-attributed wallets across ten chains, mostly in about 20 minutes from 20:05 UTC; says nine non-Ethereum chains used ordinary signed transfers; attributes the attack to TraderTraitor with high confidence; and, at its 00:30 UTC snapshot, counts more than 420,000 ETH and 18,270 BTC in attacker-controlled wallets. These are TRM assessments, distinct from Binance’s ~$6.3B estimate and not a final net-loss calculation.
- TRM also reports $300M USDT moved on Tron to a wallet that began supplying JustLend. It does not quantify a loan from that position. The text keeps Aave’s reported borrowing separate. Gemini Web disagreed on whether the JustLend trail appeared in TRM; the full report fetched through Keenable confirms the deposit, but not an amount borrowed. Claims about discounted swaps and additional Binance 14 sweeps were omitted because they were not independently substantiated in this pass.
- Added the TRM cross-chain reconstruction, its attributed attacker assessment and JustLend qualification; removed a repeated sentence about Aave’s pause. Source register: 34 entries. Updated article remains free of reader prompts and boilerplate legal disclaimers. Gorny mechanical check: 960 words, 36 paragraphs, zero mechanical errors (length reflects a detailed incident report). TypeScript, ESLint, local production build and `git diff --check` passed; no test suite run.
- Commit `1bfa25e` is on GitHub `main`. Linux Node 22.23.2 build passed. Release `/opt/coin-im-planner/releases/20261030-binance-trm-1bfa25e` is active; `coin-im-planner` is active; `nginx -t` passed with existing warnings on unrelated virtual hosts. Loopback and public homepage, SEO metadata, new TRM/JustLend text, 34-source register, six sampled CSS/JS assets and `/api/status` returned HTTP 200.
- Public synthetic chat attempts: the first was rejected by the narrative-figure validator, the second returned HTTP 502 from Gemini Web, and the final retry completed at HTTP 200 with `done: true`, no error event and a relevant missing-budget clarification. `/api/status` reports `chat=true`, and the app logs show no startup error. A final inventory found the earlier code release absent, so commit `b481b31` was rebuilt to preserve rollback during verification. After the successful final chat and public checks, that restored release and temporary staging were removed; only the active release remains. Mobile Safari was not checked.

## Traffic insights and public release — 2026-10-30

- Added a first-party counter and private dashboard at `/insights/<secret>`. It reports unique browsers, homepage views, bot visits and visitor country estimates for 24 hours, 7 days and 30 days. Counts begin at deployment; the initial production dashboard was empty during verification.
- The service stores hourly aggregates and keyed browser IDs for 31 days. It does not persist IP addresses or user-agent strings. Country lookup sends the request IP to [country.is](https://country.is/), which states it does not log requests. A local synthetic check produced two page views from one visitor, one separate bot visit and one United States visitor.
- The dashboard key is in the root-only `/etc/coin-im-planner/planner.env`; `/insights/` access logging is off in Nginx. Nginx rejects invalid keys before page rendering so a bad key cannot cache a 404 for the valid route. Verified `200 → 404 → 200` on loopback and public HTTPS. Data directory mode is `0700`; systemd is allowed to write there.
- Commit `bfede01` added the dashboard, and `d9933ea` added request-time secret validation. Both are on GitHub `main`. The final Linux Node 22.23.2 build is active as `/opt/coin-im-planner/releases/20261030-insights-d9933ea`; it includes `cea7ed5`'s Binance/Aave status refresh. Only this application release remains on the server. Nginx syntax check and systemd status pass; existing Nginx warnings relate to other virtual hosts.
- Public isolated Chromium 151 passed at 390×844 and 1440×900, with the period selector working and no console, request, HTTP or overflow errors. Public homepage and `/api/status` return 200; status reports calculator/chat available and market data unavailable. No production chat request or Mobile Safari check was run for this analytics change.
- Encrypted current backup `aiagentiva/coin-im-active/coin-im-active.tar.gz.enc` includes the active release, root-only environment, service/Nginx config and insights data. R2 download/byte comparison, decryption and archive listing all passed. SHA-256: `8835081d711fadedf1b906e157e08c487730df30dc91c5b58fbbcdf7274a02d9`. The separate legacy retirement archive was unchanged.

## Google Analytics release — 2026-11-01

- Created the `coin.im` GA4 property and web stream. The public Measurement ID is `G-EHPGM2H1GR`.
- Added the Google tag with Google signals and ad-personalization signals disabled. The tag is not rendered on `/insights/<secret>`, so the private dashboard key is not sent to Google. No chat or financial form contents are sent as analytics events.
- Commits `6d4cd23` (the previously deployed header email) and `4366de9` (Analytics) are on GitHub `main`. Forty tests, TypeScript, ESLint, local build and Linux Node 22.23.2 build passed.
- Release `/opt/coin-im-planner/releases/20261101-google-analytics-4366de9` is active and is the only application code release on `aiagentiva`. Loopback and public homepage/status checks pass; Nginx syntax is valid. Public Chromium 151 at 1440×900 showed no console, page, HTTP or overflow errors. The GA `page_view` request contained the correct Measurement ID; the isolated runner aborted the background beacon while closing, while a direct collection-endpoint check returned HTTP 204. Google notes that reporting can take up to 48 hours. Mobile Safari and production chat were not tested.
- The refreshed encrypted current backup at `aiagentiva/coin-im-active/coin-im-active.tar.gz.enc` passed R2 download comparison, decryption and archive listing. SHA-256: `0d3a2d8f44a1fef40dd979b63606c29164750ef85233c61196f8e21f6eed7db5`. The server staging directory and superseded release were removed after verification.

## Hallmark redesign and research blog — 2026-11-01

- Rebuilt the public site in Hallmark's Almanac direction: editorial paper, restrained masthead, a live trade worksheet as the signature element, and the planner action in the first screen. The calculator, form fields, recovery states, chat path, contact email, first-party insights and Google Analytics privacy boundary remain intact. Hallmark's final sweep reports 0 FAIL and 0 REFLEX; the one recorded waiver covers the deliberately content-sized worksheet continuing below the first viewport.
- Moved the Binance investigation off the homepage into `/blog/binance-hot-wallet-incident` and added `/blog`. The report now includes Binance Recovery Updates #2 and #3, Aave's staged reopening and cap reductions, and the FBI TraderTraitor attribution. It distinguishes frozen assets, replenished reserves and recovered funds, keeps withdrawal reopening and the final net loss unresolved, and lists 38 sources. Gorny mechanical checks found no errors.
- Market Scan was asked before publication. Its official-source job remained `sent` at the release checkpoint, while the independent pass returned no usable evidence. The release therefore relies on checked primary Binance/Aave material and the AP report of the FBI statement; the limitation is stated in the article.
- Commit `fc6ac5e` is on GitHub `main`. Forty tests, TypeScript, ESLint, `git diff --check`, local build and Linux Node 22.23.2 build passed. Public homepage, blog, article and `/api/status` return 200. Isolated Chromium 151 completed the home and blog journeys at 390×844 and 1440×900 with no console, page, HTTP or overflow errors. Closing the isolated contexts aborted background GA and completed-navigation prefetch requests; the GA request contained the correct measurement ID and a direct collection check returned 204.
- Release `/opt/coin-im-planner/releases/20261101-hallmark-fc6ac5e` is active and is the only application code release on the server. The service is active and Nginx syntax passes; existing warnings concern unrelated virtual hosts. The private insights route still returns 200 with the correct key and its server HTML contains no GA ID. Production chat and Mobile Safari were not tested for this presentation-and-content release.
- The refreshed encrypted current backup at `aiagentiva/coin-im-active/coin-im-active.tar.gz.enc` contains the release, root-only environment, service/Nginx configuration and insights data. Temporary and canonical R2 downloads matched byte-for-byte, decryption and archive listing passed, and only the canonical object remains. SHA-256: `eee743a3d629dee72dde7e17b981eaad361cac1b80ea730b039d19b28e6252a0`.

## Domain sale banner — 2026-11-01

- Added a prominent English banner above the header on the homepage, blog and incident report: “This domain is for sale — $70,000”. The full banner opens a pre-addressed email to `8@111.bz`; desktop also shows “Contact owner”.
- Commit `524bae3` is on GitHub `main`. Forty tests, TypeScript, ESLint, `git diff --check`, local production build and Linux Node 22.23.2 build passed. Isolated Chromium 151 verified the homepage and blog at 390×844 and 1440×900 with no console, request, HTTP or overflow errors.
- Release `/opt/coin-im-planner/releases/20261101-domain-sale-524bae3` is active and is the only code release on the server. Public homepage, blog, article and API status passed; the service is active and Nginx syntax is valid. Mobile Safari and production chat were not tested.
- The refreshed one-generation R2 snapshot was downloaded, compared, decrypted and listed before promotion to the canonical object; only `coin-im-active.tar.gz.enc` remains. SHA-256: `45eb5e7f0b95fe989341253392a167ba75177ef77dee5619e7e881214aaf0c91`.

## Superdesign reference redesign — 2026-11-01

- Inspected the `lll.bz/ii` workflow, matched and compared Perplexity, Superdesign, Newo, Fiber, Overround and CoW Swap, then chose Superdesign for its working prompt-first first screen and output gallery. The implementation prompt is saved at `docs/frontend/SUPERDESIGN-REFERENCE-PROMPT.md` and in UUU as `uuu://prompt/coin-im-superdesign-redesign`.
- Rebuilt the site in a near-white, sans-serif product system: centered promise and planner, compact segmented inputs, rounded working card, and a three-part output gallery. Preserved every existing planner field, calculator/chat behavior, blog/report, evidence register, contact email, GA4 boundary, private insights and the English `$70,000` domain-sale CTA.
- Fixed a CSS custom-property scope defect found during computed-style inspection: font aliases declared above the `next/font` variables resolved as invalid and fell back to Times. Font tokens now resolve on `<body>` and the rendered site uses Hanken Grotesk as specified.
- Local and public isolated Chromium 151 completed validation/recovery, example confirmation, advanced-field disclosure, blog navigation and source disclosure at 390×844 and 1440×900 with no console, page, HTTP or overflow errors. Context shutdown cancelled only GA beacons and completed-navigation prefetches; the GA request used `G-EHPGM2H1GR`, and its collection endpoint returned 204. Mobile Safari was not tested.
- Local and Linux Node 22.23.2 checks passed: 40 tests, TypeScript, ESLint, `git diff --check` and production builds. A real public chat returned HTTP 200 with `done=1`, no error event and 2,184 accepted answer characters.
- Commit `04d65b7` is on GitHub `main`. Production is `/opt/coin-im-planner/releases/20261101-superdesign-04d65b7`, the service is active, Nginx syntax is valid and the release is the only code release on the server. The current encrypted R2 snapshot passed download comparison, decryption/listing and canonical re-verification; only the canonical object remains. SHA-256: `aade076efe29daea7d5e3d8cc6afc333464233fa464dcd85ab71660a87dece18`.

## Chat-first release — 2026-11-01

- Reviewed ten AI-chat references from `dim.im/i`: Perplexity, Kimi, Z.ai, Claude, Grok, DeepSeek, JONI, Origami.chat, Anysite and Rork. Chose the Perplexity/Kimi/Z.ai pattern: one central composer, a few starter prompts and complexity handled inside the conversation. The comparison is saved at `docs/frontend/CHAT-FIRST-REFERENCES.md` and in UUU as `uuu://doc/coin-im-chat-first-references`.
- Removed the multi-field first-screen form. The planner now accepts the entire trade context in one large message, extracts the asset, budget, acceptable loss and horizon, and keeps follow-up corrections in the same composer. Starter prompts remain available without adding another form.
- Extended the parser for combined natural-language loss phrases and corrected the compact result layout on narrow screens. `git diff --check`, TypeScript, ESLint, local production build and Linux Node 22.23.2 build passed; no test suite was run for this release.
- Local and public isolated Chromium 151 checks at 390×844 and 1440×900 verified the single-input journey, starter prompts, extraction, same-composer follow-up, focus, console, network and horizontal overflow. The only shutdown cancellation was the background Google Analytics beacon. Mobile Safari was not tested.
- Commit `6d55f1a` is on GitHub `main`. Production is `/opt/coin-im-planner/releases/20261101-chat-first-6d55f1a`, the service is active, Nginx syntax is valid, loopback and public checks return HTTP 200, and this is the only code release on the server.
- Three real public analysis requests preserved and extracted SOL, a $5,000 budget, a $1,000 acceptable loss and a six-month horizon. The final two attempts explicitly ended with the external provider error `PROVIDER`, so a completed production AI narrative is not confirmed; deterministic calculations and the retry/recovery path remain available.
- The refreshed current R2 snapshot passed upload/download byte comparison, decryption and archive listing. Only the canonical object remains; temporary staging and the superseded server release were removed. SHA-256: `a4976f8699d6ab9ae999fd3b8efd0e13424dff228b8213dfa9f68c2584ee81b3`.

## Compact chat opening — 2026-11-01

- Removed the `AI trade planner` badge and compressed the first-screen composition: reduced top and section padding, headline scale, composer margin, textarea height and composer footer height. The complete chat, three starter prompts and safety line now fit in the first 390×844 viewport; the desktop chat begins immediately below the short introduction.
- Commit `5d5963c` is on GitHub `main`. TypeScript, ESLint, `git diff --check`, local production build and Linux Node 22.23.2 build passed; no test suite was run for this layout-only release.
- Local and public isolated Chromium 151 at 390×844 and 1440×900 verified the removed badge, visible/focused chat, no horizontal overflow, no console/page/HTTP errors and the final visual composition. Public shutdown aborted only the background Google Analytics beacon. Mobile Safari was not tested.
- Production is `/opt/coin-im-planner/releases/20261101-compact-5d5963c`; it is the only code release. The service is active, Nginx syntax is valid, and loopback/public homepage and `/api/status` checks pass. The external AI provider still returned HTTP 502 in the local submission check; extraction, calculations and recovery UI remained available.
- The refreshed current R2 snapshot passed temporary and canonical download comparison, decryption and archive listing. Only the canonical object remains; build/backup staging and the superseded server release were removed. SHA-256: `32e5403193f18e389923e7976d190b1c722c7376040e2af8329675cd24f2818e`.

## Traffic signals — 2026-11-06

- Added separate counts of homepage browsers that ran JavaScript and performed a trusted click, keypress or scroll. These are indicators, not proof of a human; automation can imitate them and blockers can suppress them. Existing homepage and known-bot request counts and history remain intact. New signals are not retroactive. Identifiers remain keyed hashes, with hourly aggregation and 31-day retention.
- Before deployment, the existing counter reported 436 unverified homepage browsers, 542 homepage requests and 58 known-bot requests over seven days; these numbers cannot be interpreted as people. DNS uses Cloudflare nameservers but coin.im resolves directly to the origin, so Cloudflare is not proxying the site. No Cloudflare account analytics was accessed.
- Code commit `dad63f4` is deployed as `/opt/coin-im-planner/releases/20261106-dad63f4`. TypeScript, lint, 42 tests and local/Linux builds passed; Linux `npm ci --force` was needed because the existing lockfile includes macOS-only fsevents. Local Chromium 1440×900 checked the dashboard and period control. Public Chromium verified homepage HTTP 200, both signal endpoints HTTP 204 and persisted one synthetic JS and interaction signal using a normal browser user agent. Dashboard returned 200 and excluded the GA measurement ID. Service and status endpoint are healthy; previous code release and staging were removed. Mobile Safari was not tested.

## Operating system traffic signals — 2026-11-06

- Added separate estimated macOS and iOS/iPadOS browser counts to the private insights dashboard. Client-side classification handles iPadOS reporting a Mac-like user agent using touch capability; it is an estimate and starts only with this update. Only the category and keyed browser identifier are retained, not raw user agents.
- Commit `8b5fa30` is deployed at `/opt/coin-im-planner/releases/20261106-8b5fa30`. TypeScript, ESLint, 42 tests and local/Linux builds passed. Isolated public Chromium with simulated macOS and iPadOS browser properties returned 204 for JS and interaction signals; the stored categories each increased by one synthetic browser. The private dashboard returned 200 with OS counts, service is active, and the previous release and staging were removed. Real Apple devices and Mobile Safari were not tested.

## Three new cases and agent workflow — 2026-12-05

- Added Freedom Holding (SEC complaint 1:26-cv-10652, December 4), Arm Holdings (Hunterbrook, December 3) and OHB (Grizzly Research, December 2), each written from the original document and checked against news coverage; 380 cases.
- Agents now add a case in `lib/cases-edited.json`, run the checks and release with `scripts/deploy/deploy.sh`; the rules are in `AGENTS.md`. CI runs on every push.
- Added robots, sitemap, RSS, llms.txt, cases.json and JSON-LD; visit recording no longer delays the homepage; Next.js 16.5.0.
- Release `20261205-1443-5ad9f14` is live and is the only release on the server. Desktop Chromium check passed; mobile not tested; R2 snapshot not refreshed.
- Open: the homepage still sends all 380 cards (about 1 MB of HTML, 197 KB gzipped); paging it is a product decision. Automatic deploy from GitHub Actions needs a server deploy key stored in GitHub secrets and was not set up.

## Crypto forecasts post — 2026-12-10

- Added «Bitcoin in 2026: forecasts from $10,000 to $1.33 million»: a headline, the record and the December 9 prices, and five sections (year-end targets, the four-year cycle, $1 million later, beyond bitcoin, November–December 2026) with 22 dated statements. Statements only, no verdict on who was right. Text lives in `lib/forecasts.ts`, rendered by `app/forecasts-post.tsx` on the homepage between the hero and the cases (white sheet, darker ink, 20px items against 19px in the cards) and on its own page `/crypto-forecasts` with JSON-LD; added to the sitemap and llms.txt.
- Source: the owner's two research summaries. The December items, the cycle calls, the quotes, Standard Chartered's cuts and Armstrong's $400,000 were checked against news coverage on December 10. Left out as unconfirmed or contradicted: Chamath's «short crypto» line, Arthur Hayes buying Zcash on December 9 (coverage says he sold out of Zcash in June 2026), Warren Buffett's death. Cuban's post is December 3, not December 5 as in the summary. The Dorsey, Saylor 2024, Bitwise 2024, Murad, Tom Lee 2025 and Cathie Wood items were not re-checked online.
- Release `20261210-0529-ce8ce22` is live and is the only release on the server; CI passed. Desktop Chromium 1440×900: no console or HTTP errors, no horizontal overflow, the title link opens the post page. A 390px viewport showed no overflow; real mobile devices not tested. R2 snapshot not refreshed.

## Crypto forecasts: 147 people, Market Scan enrichment — 2026-12-10

- `/crypto-forecasts` lists all 147 people from the owner's list in seven groups, each with dated statements (427 in all, every one with a date); the homepage block links to it. Data in `lib/forecasts-people.ts`, page in `app/crypto-forecasts/page.tsx`.
- New statements came from Market Scan web chats (the mscan bridge, ChatGPT; Gemini and Kimi tabs failed to search or send). A statement was added only if its source page opened and named the person; sources are in `docs/crypto-forecasts-sources.md`. Left out: unconfirmed or misattributed items (e.g. a Kiyosaki quote given as James Wynn's, a different Peter Schiff), product news and repeats.
- Social texts (short post and Threads thread, EN and RU) are in `docs/social-crypto-forecasts.md` and at https://uuu.bz/d/coin-im-crypto-forecasts-social.
- Market Scan's Gemini API client returns 403: billing is not enabled on its Google project.
- Release `20261210-0827-346a9fb` is live and is the only release on the server; CI passed.
