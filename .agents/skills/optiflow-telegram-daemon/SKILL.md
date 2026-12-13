---
name: optiflow-telegram-daemon
description: Two-stage low-burn arbitrage monitoring daemon, Telegram Bot API 10.5 integration for @dronbanbot (with strict shared-bot sendMessage-only protection against getUpdates conflict with dronban/eth-liq-watch/poly-scout), anti-spam deduplication, and macOS launchd + NTP Clock-Drift Watchdog.
---

# OptiFlow 24/7 Radar Daemon & Telegram Bot API 10.5 (`@dronbanbot`)

Load this skill before implementing or editing `packages/daemon/*`, `packages/telegram/*`, or `scripts/launchd/*`.

## 1. CRITICAL Shared-Bot Architecture (`@dronbanbot`)

Local Mac discovery confirmed that `@dronbanbot` is actively shared in production by:
- `~/antropic/Dron-Ban-04-09-2026/lead-telegram.js` (runs live `getUpdates` button poller on `@dronbanbot`).
- `~/antropic/eth-liq-watch-21-11-26` and `~/antropic/poly-scout-19-11-26` on server `mscan` (`ssh dimim`), which strictly use **`sendMessage` ONLY** and NEVER call `getUpdates` so they do not steal updates from `dronban`.

**Mandatory Rules:**
- **Never run `getUpdates` on `@dronbanbot` while `dronban` owns polling!** In `push_only` mode (default for `@dronbanbot`), send alerts via `sendMessage` / `editMessageText` with `copy_text` and deep-link buttons to `https://coin.im`.
- Enable full interactive polling (`/status`, `/scan`, `/eth`, `/locks`, `/settings`, `/kill` + inline callback handlers) ONLY when `TELEGRAM_BOT_MODE=interactive` is configured with a **dedicated bot token** (or webhook/router approved by the owner).
- Support custom `TELEGRAM_API_BASE` (default `https://api.telegram.org`, optional relay fallback matching `lead-telegram.js`).
- **Strict Owner Whitelist:** Accept commands and callback queries ONLY from `TELEGRAM_ALLOWED_USER_IDS`. Silently drop and security-log any foreign `user_id` (`0` core actions).
- **Zero Secret Leakage:** Never commit tokens/chat IDs to Git, never print them to stdout/logs/artifacts, redact on network errors.

## 2. Two-Stage Low-Burn Radar Daemon

- **Stage 1 (Lightweight Radar):** Watches ETH/BTC spot & ATM IV (reusing verified public RPC/feed list from `eth-liq-watch`: `ethereum-rpc.publicnode.com`, `eth.drpc.org`, `polygon-bor-rpc.publicnode.com`, `base-rpc.publicnode.com`) + polls PM batch snapshots every `45s` (Polymarket `POST /books` chunked strictly at **50** tokens). Triggers immediate `<300ms` off-cycle scan on spot impulse `>0.6%/60s` or IV jump `>1.5pp`.
- **Stage 2 (Surgical L2 Sweep):** Fetches deep L2 books only for flagged candidates, runs MILP solver, waits `1.8s` for `Two-Tick Persistence`, and dispatches only confirmed signals.
- **macOS `launchd` + NTP Clock-Drift Watchdog:** Provide `scripts/launchd/im.coin.optiflow-radar.plist`. On wake/cycle, compare local clock vs `serverTime` of Deribit/OKX/Kalshi; if `|drift| > 500ms`, block signed order proposals and emit quiet warning to Health topic until NTP re-syncs.

## 3. Telegram Bot API 10.5 Card & Anti-Spam Rules

- **Topics (`has_topic_sidebar: true` via `setMySettings`, graceful fallback to category tags):**
  - `🟢 Безрисковые Замки (Tier-A)`
  - `🟡 Хитрые Квази-Локи (Tier-B)`
  - `⚡ Мониторинг ETH & Опционы`
  - `🛡 Позиции & Здоровье`
- **3-Second Alert Card:** Tier badge + asset + expiry + `Compatibility %`, ordered legs (`Step 1 thin leg`, `Step 2 hedge` / `NegRisk pUSD recycled`), 4 headline metrics (`Guaranteed/Worst`, `Jackpot`, `Net APY`, `Ready Now $`), **Expandable Blockquote** (`<blockquote expandable>`) with 5-point payoff table + fees + `Buffer to Breakeven`, and inline buttons (`style`, `copy_text`, Refresh L2, Prepare Shadow Saga, Mute 2h).
- **Anti-Spam Deduplication:** Compute `opportunity_fingerprint = sha256(venue_legs + strikes + direction)`. Update via `editMessageText` or re-push ONLY if net yield improves by `>= +0.5pp` or `cooldown` (default `30 min`) elapsed. Mark collapsed locks `⏹ Схлопнулась через X мин`.
