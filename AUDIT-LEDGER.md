# AUDIT-LEDGER.md — coin.im (OptiFlow)

<!-- audit-coverage:start -->
**Покрытие аудита на 13.12.2026:** проверено 128 из 170 файлов кода (75 %), по строкам 77 %; частично 0; изменилось после проверки 0; не проверено 42. Считает `~/.claude/bin/audit-coverage.py status`; что дальше — `next`.
<!-- audit-coverage:end -->

Журнал проверок, найденных дефектов, исправлений, доказательств и открытых рисков проекта `coin.im` (`OptiFlow`, Next.js 16 + TypeScript + Institutional Quant/Risk/Execution/MCP).

## Сессия аудита 2026-12-13 (Промты №1–№4 + Пре-релизный аудит)

- **Область проверки:** ядро квантового ценообразования (`packages/quant-engine`), риск-ядро (`packages/risk-engine`), жизненный цикл позиций (`packages/lifecycle-engine`), двойная бухгалтерия (`packages/ledger-engine`), исполнение/SBE/DST/Zero-Trust (`packages/execution-engine`), MCP `2026-07-28` (`packages/mcp-server`), закрытые и публичные API (`app/api/*`, `lib/agent-auth.ts`, `lib/agent-advisor.ts`), интерфейс OptiFlow (`app/optiflow/*`, `app/optiflow.css`), контракт `contracts/ERC7715SessionEnforcer.sol` и скрипт выкладки `scripts/deploy/deploy.sh`.
- **Инструменты и доказательства:**
  - `npm run typecheck && npm run lint && npm test` — **84/84 PASS**, 0 ошибок TS/ESLint.
  - `npm run test:pbt` — **7/7 PASS** (`fast-check`: Put–Call Parity `<= 1e-12`, SSVI Durrleman + calendar monotonicity, Inverse Coin Delta, Fee Caps & L2 VWAP monotonicity, Event Mixture martingale `< 1e-12`, Rockafellar–Uryasev discrete CVaR `$800.00`, Crisis Multi-Asset Kelly `20.87%`, DynamicRebalanceBuffer `$1,574.54`, Double-Entry `SUM=0`, HIP-4 bijection, BigInt JSON `> 2^53`).
  - `npm run test:dst` — **500/500 PASS** (L2 WS sequence gap, 3-state idempotency `409 Conflict`, timeout `UNKNOWN`, cancel-vs-fill, Polymarket Phantom Fill Polygon reorg, Deribit 2-step ITM `0.20000000 BTC`, auto-reconciliation).
  - `npm run test:contracts` — **4/4 PASS** (OKX SBE v3.0 `schemaId=3` fail-closed, Paradex SBE, Polymarket Dec 14 `asset_id requires market` & 50-token chunking, Kalshi Ed25519 vs RSA PKCS#8 PEM & `1 - NO_bid`, Hyperliquid HIP-4, Bybit EU MiCA Dec 14, Derive V3 stale flush & MMP 5-venue unit conversions).
  - `npm run test:security` — **4/4 PASS** (MCP SHA-256 pinning fail-closed on 1-byte drift, Unicode TAG `U+E0001`, ShareLock split-payload, 15/15 Red-Team IPI `0%` unauthorized execution, Solidity `ERC7715SessionEnforcer.sol` compiled with `solc 0.8.38` and executed on `ganache 7.9.2` EVM, fail-closed `verifyOperatorAccess`).
  - Playwright Chromium QA (`1440×900`, `1280×720`, эмуляция `390×844`): APCA (`apca-w3`, `0.98G-4g`) Dark `|Lc| = 100.0 / 99.4 / 73.9 / 63.4`, Light `|Lc| = 101.6 / 105.5 / 95.0 / 81.1`, HC `|Lc| = 107.9 / 107.9 / 90.4 / 74.2`; WCAG `>= 7.71:1`; `145/145` `tabular-nums`; `glassOverTables = false`; `CLS load = 0.0000`, `CLS ticks (100ms) = 0.0000`; `WS > 2s` banner disables order CTA (`disabled=true`).
  - `npm run build` — **PASS** (395/395 static pages + all API routes).

### Найденные и исправленные дефекты

| # | Серьёзность | Файл | Дефект | Исправление и проверка |
| --- | --- | --- | --- | --- |
| 1 | **Critical** | `packages/quant-engine/black-scholes.ts` | Кламп `Math.max(rawPrice, intrinsic)` завышал глубоко ITM европейские путы при `r > 0` до недисконтированного `K - S` (нарушение Put–Call Parity), а `normCdf` (A&S 7.1.26) давал точность лишь `1.5e-7`. | Заменён на `Math.max(rawPrice, 0)` и точный `normCdf` (Hart Algorithm 5666, `~1e-16`). Подтверждено `PBT 1` (`<= 1e-12`) и `PBT 3`. |
| 2 | **High** | `lib/agent-auth.ts` | Fail-open при незаданном `OPTIFLOW_OPERATOR_KEY`: внешние запросы к `/api/agent/*`, `/api/mcp`, `/api/ledger/reconcile` проходили без токена. | Переведён на строгий **fail-closed**: без ключа разрешены только прямые запросы на `localhost`/`127.0.0.1` без `X-Forwarded-For`; остальные получают `401`. Подтверждено `Security 4`. |
| 3 | **High** | `packages/quant-engine/intent-parser.ts` | Регулярки активов использовали ASCII `\b` и `\w`, из-за чего кириллица (`биткоин`, `эфир`, `солана`) не распознавалась и падала в дефолтный `ETH`. | Переведено на Unicode-границы `(?<![\p{L}\p{N}])...(?![\p{L}\p{N}])` с флагом `/iu`. Подтверждено живым запросом BTC `$36,000` и unit-тестом. |
| 4 | **High** | `app/api/options/orderbook/route.ts`, `app/api/lifecycle/positions/route.ts`, `app/api/agent/intent-check/route.ts`, `app/api/mcp/route.ts`, `app/api/agent/advise/route.ts` | Отсутствовала строгая валидация `venue`/`symbol` (риск подстановки в URL биржи), `asset`, JSON-RPC-структуры и `marginStress`-полей; отсутствовал `try/catch` и `Cache-Control: no-store` в части роутов. | Добавлены allowlist для `venue`/`asset`, regex `^[A-Za-z0-9._:-]{3,64}$` для `symbol`, Zod-схема для `intent-check`, JSON-RPC `-32600` и `try/catch` + `no-store`. |
| 5 | **Medium** | `lib/agent-advisor.ts` | По умолчанию подмешивал `demo_snapshot` (`Bybit`/`Paradex`) впереди живых котировок (`3,823` контракта BTC). | Переключён на `includeDemoFallback: false` по умолчанию (демо только при 0 живых контрактов). |
| 6 | **Medium** | `app/optiflow.css`, `app/optiflow/RegimeCompass.tsx`, `app/optiflow/LifecycleAgentOps.tsx`, `app/optiflow/TradeTicketDrawer.tsx`, `packages/quant-engine/advanced/gex.ts` | Dark `--text-muted` давал `|Lc|=58.2 < 60`; `gex.strikes` обрезался по 24 нижним страйкам вместо центра вокруг спота; `button` backdrop унаследовал `border-radius` (круглый артефакт); бейдж `RegimeCompass` обрезался на `390px`. | Поднят `--text-muted` (`|Lc|=63.4`), `gex.strikes` выбирает топ-24 по `|Net GEX|`, `borderRadius: 0` у backdrop, `whiteSpace: normal` у бейджа, однострочный хедер `1440px`. |
| 7 | **Low** | `scripts/deploy/deploy.sh` | Пост-релизный smoke-check не проверял `/old` и `/crypto-forecasts`. | Добавлены `/old` и `/crypto-forecasts` в цикл проверки публичного сайта. |

### Проверенные модули и статус

- `packages/quant-engine/*` — проверен, все тесты и PBT зелёные.
- `packages/risk-engine/*` — проверен, все формулы и стресс-фикстуры зелёные.
- `packages/lifecycle-engine/*` — проверен, конечные разности `< 1e-6`, Optimal Stopping, Perp Lock зелёные.
- `packages/ledger-engine/*` + `docs/migrations/001_double_entry_ledger.sql` — проверен, `SUM=0`, Deribit 2-step, 500 DST прогонов зелёные.
- `packages/execution-engine/*` — проверен, 7 бирж + OKX SBE v3.0 + DST + Zero-Trust зелёные.
- `packages/mcp-server/*` — проверен, MCP `2026-07-28`, SHA-256 pinning, Elicitation HITL зелёные.
- `contracts/ERC7715SessionEnforcer.sol` — проверен, `solc 0.8.38 + ganache` EVM тест зелёный.
- `lib/agent-auth.ts`, `lib/agent-advisor.ts`, `app/api/agent/*`, `app/api/mcp/route.ts`, `app/api/ledger/reconcile/route.ts`, `app/api/lifecycle/positions/route.ts`, `app/api/options/*`, `app/api/scan/cross-market/route.ts`, `app/api/sandbox/simulate/route.ts`, `app/api/intent/route.ts` — проверены, правки внесены и протестированы.
- `app/optiflow/*`, `app/optiflow.css`, `app/page.tsx`, `app/old/page.tsx`, `scripts/deploy/deploy.sh` — проверены, визуальный Playwright QA и APCA/WCAG/CLS гейт пройдены.

### Открытые вопросы и следующий шаг

1. **Операторский ключ на сервере `ops`:** после деплоя `/api/agent/*`, `/api/mcp` и `/api/ledger/reconcile` будут возвращать `401` на внешние запросы до добавления `OPTIFLOW_OPERATOR_KEY` в `/etc/coin-im-planner/planner.env` (в рамках `AGENTS.md` каталог `/etc/coin-im-planner` автоматически не изменяется).
2. **Персистентность БД:** миграция `docs/migrations/001_double_entry_ledger.sql` готова, но runtime-леджер и список позиций работают in-memory до подключения PostgreSQL/SQLite.
3. **Непроверенные легаси-модули:** старые файлы из предыдущего сайта (`app/chat-design.css`, `lib/forecasts-people.ts`, `app/home.tsx`, `lib/server.ts` и др.) сохранены для `/old` и архива статей без изменений; плановый аудит легаси-очереди отслеживается через `~/.claude/bin/audit-coverage.py`.
4. **Мобильный Safari:** `390×844` проверен в Chromium-эмуляции Playwright, реальный iPhone / Mobile Safari (`ios-safari-qa`) не запускался.

## Сессия аудита 2026-12-13 (Промт №5 — MILP Clever Arb + 2-Stage Radar + Telegram Bot API 10.5 `@dronbanbot`)

- **Локальная Read-Only ревизия Mac:** подтверждены `~/antropic/eth-liq-watch-21-11-26`, `~/antropic/poly-scout-19-11-26`, `~/antropic/Dron-Ban-04-09-2026`. Выявлен критический конфликт: `Dron-Ban` держит активный `getUpdates`-опросчик на `@dronbanbot`, поэтому в `packages/telegram/bot-api-105.ts` внедрён жёсткий режим `shared_push_only` (запрет `getUpdates` с ошибкой `SHARED_BOT_GETUPDATES_FORBIDDEN`).
- **Новые проверенные модули:**
  - `packages/quant-engine/clever-arbitrage/*` (MILP-сетка разрывов `[0..3*S0]`, 5 связок, `NegRisk Partition Completeness Guard`, Polymarket V2/V3 Router, 4 фильтра анти-бумажного арбитража).
  - `packages/telegram/*` (Bot API 10.5 `<blockquote expandable>`, `copy_text`, `style`, `has_topic_sidebar`, белый список `TELEGRAM_ALLOWED_USER_IDS`, дедупликация `sha256`).
  - `packages/daemon/*` + `scripts/launchd/im.coin.optiflow-radar.plist` (2-ступенчатый радар, NTP Clock-Drift Watchdog `>500ms`, пул публичных RPC из `eth-liq-watch`).
  - `app/api/scan/clever-arb/route.ts`, `app/api/daemon/status/route.ts`, `app/optiflow/TelegramDaemonPanel.tsx`.
- **Доказательства:**
  - `npm run typecheck && npm run lint && npm test && npm run test:pbt && npm run test:dst && npm run test:contracts && npm run test:security && npm run build` — **90/90 PASS**, exit code `0`.
  - Живой E2E `[SELF-TEST]` отправлен в `@dronbanbot` (`message_id: 287`, `shared_push_only`, NTP drift `83 ms`, `.env.local` в `.gitignore` с `chmod 600`, 0 утечек секретов).
  - Playwright проверка `TelegramDaemonPanel` — `0` ошибок консоли, `0px` переполнения, `CLS = 0.0144`.


## 2026-12-13 — Полный перевод `/` на английский (стиль Горного), чистка нейрослопа, UI/UX стек, авто-обновление 60с и фикс OKX
- **Область:** `app/layout.tsx`, `app/page.tsx`, `app/optiflow.css`, `app/optiflow/*.{ts,tsx}`, `app/api/lifecycle/positions/route.ts`, `lib/venues/*`, `lib/prediction-markets/*`, `lib/execution/*`, `packages/{quant-engine,lifecycle-engine,execution-engine}/*`, `tests/{quant-engine,prompt3-quant-lifecycle-execution}.test.ts`.
- **Ключевые изменения и найденные баги:**
  1. **100% английский публичный сайт (`/`):** переведены все UI-компоненты, метаданные (`<html lang="en">`), форматтеры (`en-US` + UTC) и все UI-тексты движков; проверка по всему `app/` и DOM `/` показала **0 символов кириллицы**. Парсер намерений `intent-parser.ts` по-прежнему понимает и EN, и RU.
  2. **Стиль Горного + чистка нейрослопа:** убраны маркетинговые клише, шаблонные kickers/eyebrows над заголовками (`impeccable` craft-floor ban) и декоративные эмодзи-иконки; тексты переписаны на прямой разбор механики и чисел (`gorny_check.py --language en`: 0 стоп-слов).
  3. **UI/UX стек (`impeccable`, `emil-design-eng`, `web-design-guidelines`, `vercel-react-best-practices`):** тема по умолчанию переведена на Light (с сохранением переключателя `Light / Dark / HC` через `useSyncExternalStore` без лишних рендеров); добавлены `--ease-out`, `:active { transform: scale(0.97) }`, `prefers-reduced-motion`, `overscroll-behavior: contain`, skip-link, явный `transition-[width]`; исправлено схлопывание шапки на `1440px` (1 строка `69px`, `0px` перекрытий). `impeccable detect --json --changed` вернул `[]`.
  4. **Авто-обновление котировок каждые 60 секунд:** `OptiFlowApp.tsx` обновляет данные каждые 60с только при видимой вкладке (`visibilityState === "visible"`), с кнопкой паузы `Auto 60s` / `Paused` и мгновенным `Live X/10` поверх серверного кэша 15–25с.
  5. **Фикс аномальных стаб-асков OKX/CEX (`lib/venues/adapters/cex.ts`):** добавлен `sanitizeOptionUsdPrice` по границам отсутствия арбитража (`Call <= spot`, `Put <= strike`), отсекающий мусорные ордера вроде `askPx = 1200 BTC`.
- **Доказательства проверок:**
  - `npm run typecheck && npm run lint && npm test && npm run test:pbt && npm run test:dst && npm run test:contracts && npm run test:security && npm run build` — **EXIT 0** (все тесты зелёные, `395/395` страниц собраны).
  - Playwright QA (`1440×900` Light/Dark/HC + `390×844` Chromium emulation): `cyrCount = 0`, `CLS = 0.00`, `overflowX = 0px`, `0` ошибок консоли/сети, Stale-WS блокирует CTA, Light APCA `105.5 / 81.1` (WCAG `19.09 / 7.71`), Dark APCA `99.4 / 63.4` (WCAG `16.56 / 8.58`), HC APCA `107.9 / 74.2` (WCAG `20.50 / 11.86`).


## 2026-12-13 — Аудит очередной порции (18 файлов: DeFi-адаптеры, PM парсеры/агрегатор, LLM-интент, SQL-миграция, legacy API и SEO)
- **Проверенные файлы (18):** `lib/venues/adapters/defi.ts`, `lib/prediction-markets/parsers.ts`, `lib/prediction-markets/aggregator.ts`, `lib/intent-llm.ts`, `lib/execution/types.ts`, `lib/insights.ts`, `lib/server.ts`, `lib/cases.ts`, `lib/forecasts.ts`, `lib/coin-runtime.ts`, `lib/coin-sale.ts`, `docs/migrations/001_double_entry_ledger.sql`, `app/cases/[slug]/page.tsx`, `app/crypto-forecasts/page.tsx`, `app/api/traffic/[signal]/route.ts`, `app/api/status/route.ts`, `app/api/analyze/route.ts`, `app/api/chat/route.ts` (+ регрессионный тест в `tests/cross-market.test.ts`).
- **Найденные и исправленные баги (8):**
  1. `lib/venues/adapters/defi.ts`: отсутствовала верхняя безарбитражная граница цены (`Call <= spot`, `Put <= strike`) в адаптерах `Derive V3`, `Paradex`, `Aevo`, `Coincall`; у `Coincall` не нормализовался timestamp экспирации (секунды vs мс); осталась русская строка `statusNote` у `Paradex`. Добавлен `sanitizeOptionUsdPrice`, нормализация `expiration` и английский `statusNote`.
  2. `lib/prediction-markets/parsers.ts`: использовалась IEEE-754 арифметика `1 - price` вместо `Decimal` в `parseKalshiOrderbookFp` и `invertLimitlessYesBook`. Переведено на `decimal.js` (`complementProb`).
  3. `lib/prediction-markets/parsers.ts`: `\b` перед `<=`/`>=` никогда не срабатывал (вопросы вида `Will ETH close <= $900` ошибочно помечались как `above`); `on <Month> <Day>` перебивал явный `One-Touch` (`touch`/`hit`); в `ASSET_MATCHERS` отсутствовали `AVAX` и `TRX`. Исправлено и покрыто тестом.
  4. `lib/prediction-markets/aggregator.ts`: `pmLiveCount` накручивался даже когда площадка отдавала 0 контрактов и падала в `demo_snapshot`; `atmIv` брался с первого попавшегося контракта вместо ближайшего ATM в окне 15–120д. Исправлено.
  5. `lib/intent-llm.ts`: при смене `asset` через LLM без `spotOverrides[asset]` сохранялся спот дефолтного `ETH`; не очищались markdown-ограждения ```` ```json ```` перед `JSON.parse`. Исправлено через `DEFAULT_REFERENCE_SPOTS[asset]` и очистку code fence.
  6. `docs/migrations/001_double_entry_ledger.sql`: триггер `verify_journal_entry_balanced()` проверял только `COALESCE(NEW.entry_id, OLD.entry_id)` и пропускал исходную запись при `UPDATE journal_legs SET entry_id = ...`; отсутствовали индексы `idx_journal_legs_entry_id` и `idx_ledger_outbox_unpublished`. Исправлено (`WHERE entry_id IN (NEW.entry_id, OLD.entry_id)` + индексы).
  7. `lib/server.ts`: при >5000 уникальных IP `buckets.set()` сначала писал новую запись в `Map` и лишь потом бросал `RATE` (неограниченный рост памяти); `emit()` в `catch` при закрытом потоке мог выбросить необработанную ошибку. Исправлено.
  8. `app/cases/[slug]/page.tsx`: ключ абзаца `paragraph.slice(0, 40)` мог давать дубликаты React key при совпадении префикса; заменён на `${index}-${paragraph.slice(0, 24)}`.
- **Доказательства:** `npm run typecheck && npm run lint && npm test && npm run test:pbt && npm run test:dst && npm run test:contracts && npm run test:security && npm run build` — **EXIT 0** (91/91 unit/integration, 7/7 PBT, 500/500 DST, 4/4 contracts, 4/4 security, 395/395 страниц).


## 2026-12-13 — Аудит порции (10 файлов: legacy trade/plan/checkout/proxy/UI) + 2 новые функции (Implied Distribution Radar + 3-Tranche & 2× Exit Playbook + Shareable URLs)
- **Проверенные файлы (10 из очереди `audit-coverage.py next`):** `lib/trade.ts`, `lib/plan.ts`, `app/binance-breakdown.tsx`, `app/coin-checkout.tsx`, `proxy.ts`, `app/google-analytics.tsx`, `app/blog/page.tsx`, `app/coin-home.tsx`, `app/site-chrome.tsx`, `app/cases-chrome.tsx`.
- **Найденные и исправленные баги (3):**
  1. `app/binance-breakdown.tsx`: счётчик в `<summary>` был захардкожен на `Open 38 source entries`, хотя массив `sources` содержит `39` записей — заменено на динамическое `Open {sources.length} source entries`.
  2. `app/coin-checkout.tsx`: (a) обращения к `sessionStorage` не были обёрнуты в `try/catch` (риск `SecurityError` в строгом Safari/iframe); (b) при пустом/невалидном вводе кнопка CTA рендерила `"Buy COIN for  USDT"` — теперь показывает `"Enter a valid USDT amount"`.
  3. `lib/trade.ts`: убрано лишнее дублирующее создание `new Date(year, month, day)` внутри `calendarDate`.
- **Внедрённые 2 новые функции (100% EN, стиль Горного, `Decimal`, без новых npm-зависимостей):**
  1. **Market-Implied Price Distribution & Tail Edge Radar** (`packages/quant-engine/advanced/implied-distribution.ts`, `app/optiflow/ImpliedDistributionPanel.tsx`): восстанавливает риск-нейтральное распределение цены на горизонт пользователя через дифференцирование Бридена–Литценбергера по калиброванной SSVI-поверхности (с BS ATM fallback), показывает `±1σ` ход, квантили `P10/P25/P50/P75/P90`, сравнение вероятностей European Close и One-Touch (по SSVI IV на страйке цели), перекос хвостов и интерактивный SVG-график плотности с подсвеченным целевым хвостом.
  2. **3-Tranche Entry, Theta Bleed & 2× Early-Exit Playbook + Shareable Scenario Permalink** (`packages/quant-engine/advanced/tranche-planner.ts`, `app/optiflow/ExecutionPlaybookPanel.tsx`, `app/page.tsx`, `app/optiflow/OptiFlowApp.tsx`): точная `Decimal`-разбивка бюджета на 3 транша с адаптацией весов под живой режим дилерской гаммы GEX (`50/30/20` при отрицательной GEX, `35/40/25` при положительной, `40/35/25` при нейтральной), расчёт дневной теты в долларах, дня ускорения распада (`Theta Cliff`), точного спота для `2×` фиксации в середине срока (бисекция Black-Scholes) и прямых ссылок `/?asset=...&target=...&days=...&budget=...` с SSR-инициализацией и кнопкой `Copy Scenario Link`.
- **Доказательства:**
  - `npm run typecheck && npm run lint && npm test && npm run test:pbt && npm run test:dst && npm run test:contracts && npm run test:security && npm run build` — **EXIT 0** (94/94 unit/integration, включая 3 новых теста в `tests/distribution-and-playbook.test.ts`, 7/7 PBT, 500/500 DST, 4/4 contracts, 4/4 security, 395/395 страниц).
  - `impeccable detect --json --changed` — `[]` (0 замечаний).
  - Playwright QA (`1440×900` Light ETH, `1440×900` Dark BTC deep-link, `390×844` Chromium emulation): `cyrCount = 0`, `overflowX = 0`, `CLS = 0.00`, `0` ошибок консоли/сети, кнопка `Copy Scenario Link` проверена, все 4 скриншота новых панелей проверены визуально (исправлено пересечение подписи `Target` с вертикальной линией и расчёт One-Touch IV по SSVI).
