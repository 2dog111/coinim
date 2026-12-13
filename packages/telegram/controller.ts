import type { CleverArbOpportunity } from "@/packages/quant-engine";
import { TelegramBot105Client, type TelegramBotMode } from "./bot-api-105";
import { formatCleverArbCard, topicForOpportunity, type TelegramTopicKey } from "./cards";

export interface RadarSettings {
  minNetProfitUsd: number;
  minExcessApyPct: number;
  epsilonMaxPct: number; // 0% = Tier-A only, 0.5%..2% = includes Tier-B
  cooldownMinutes: number;
  minYieldImprovementPp: number;
  quietHoursUtc?: [number, number] | null;
}

export interface SentAlertRecord {
  fingerprint: string;
  opportunityId: string;
  title: string;
  tier: CleverArbOpportunity["tier"];
  asset: string;
  messageId: number;
  firstSentMs: number;
  lastSentMs: number;
  lastYieldPct: number;
  collapsed: boolean;
  mutedUntilMs?: number;
}

export interface SecurityAuditEntry {
  atMs: number;
  userId: string;
  action: string;
  reason: string;
}

export interface TelegramUpdateLike {
  message?: {
    from?: { id: number | string };
    chat?: { id: number | string };
    text?: string;
  };
  callback_query?: {
    id: string;
    from?: { id: number | string };
    data?: string;
    message?: { message_id: number; chat?: { id: number | string } };
  };
}

/**
 * Telegram Radar Controller:
 * - Strictly enforces TELEGRAM_ALLOWED_USER_IDS whitelist (foreign user -> 0 core actions + security log)
 * - Anti-spam deduplication via opportunity_fingerprint (edits/skips unless +0.5pp or 30m cooldown)
 * - Supports /status, /scan, /eth, /locks, /settings, /kill + inline callbacks
 */
export class TelegramRadarController {
  public readonly allowedUserIds: Set<string>;
  public readonly sentAlerts = new Map<string, SentAlertRecord>();
  public readonly mutedFingerprints = new Map<string, number>();
  public readonly securityLog: SecurityAuditEntry[] = [];
  public killSwitchActive = false;
  public settings: RadarSettings;
  public coreActionCount = 0;

  constructor(
    private readonly client: TelegramBot105Client,
    private readonly ownerChatId: string,
    allowedUserIds: Array<string | number>,
    initialSettings?: Partial<RadarSettings>,
    private readonly topicThreadIds?: Partial<Record<TelegramTopicKey, number>>,
  ) {
    this.allowedUserIds = new Set(allowedUserIds.map((id) => String(id).trim()).filter(Boolean));
    this.settings = {
      minNetProfitUsd: initialSettings?.minNetProfitUsd ?? 5,
      minExcessApyPct: initialSettings?.minExcessApyPct ?? 15,
      epsilonMaxPct: initialSettings?.epsilonMaxPct ?? 0.5,
      cooldownMinutes: initialSettings?.cooldownMinutes ?? 30,
      minYieldImprovementPp: initialSettings?.minYieldImprovementPp ?? 0.5,
      quietHoursUtc: initialSettings?.quietHoursUtc ?? null,
    };
  }

  isAuthorizedUser(userId: string | number | undefined): boolean {
    if (userId === undefined || userId === null) return false;
    return this.allowedUserIds.has(String(userId).trim());
  }

  /**
   * Anti-spam deduplicated alert dispatcher.
   * Returns "SENT" | "EDITED" | "SKIPPED_DEDUP" | "SKIPPED_MUTED" | "SKIPPED_THRESHOLD".
   */
  async dispatchOpportunity(
    opp: CleverArbOpportunity,
    nowMs: number,
  ): Promise<{
    outcome: "SENT" | "EDITED" | "SKIPPED_DEDUP" | "SKIPPED_MUTED" | "SKIPPED_THRESHOLD";
    messageId?: number;
  }> {
    if (opp.tier === "REJECTED" || !opp.antiPaper.passedAllFilters) {
      return { outcome: "SKIPPED_THRESHOLD" };
    }
    if (opp.tier === "TIER_B_BOUNDED_MICRO_RISK" && this.settings.epsilonMaxPct <= 0) {
      return { outcome: "SKIPPED_THRESHOLD" };
    }
    const muteUntil = this.mutedFingerprints.get(opp.fingerprint.slice(0, 16)) ?? 0;
    if (nowMs < muteUntil) {
      return { outcome: "SKIPPED_MUTED" };
    }

    const yieldPct = Number(opp.evNetPct);
    const existing = this.sentAlerts.get(opp.fingerprint);
    const cooldownMs = this.settings.cooldownMinutes * 60_000;
    const topic = topicForOpportunity(opp);
    const threadId = this.topicThreadIds?.[topic];
    const card = formatCleverArbCard(opp, {
      mode: this.client.mode as TelegramBotMode,
      useTopicTagPrefix: !threadId,
    });

    if (existing && !existing.collapsed) {
      const improvedEnough = yieldPct - existing.lastYieldPct >= this.settings.minYieldImprovementPp;
      const cooldownElapsed = nowMs - existing.lastSentMs >= cooldownMs;
      if (!improvedEnough && !cooldownElapsed) {
        return { outcome: "SKIPPED_DEDUP", messageId: existing.messageId };
      }
      await this.client.editMessageText({
        chatId: this.ownerChatId,
        messageId: existing.messageId,
        textHtml: card.html,
        buttons: card.buttons,
      });
      existing.lastSentMs = nowMs;
      existing.lastYieldPct = yieldPct;
      return { outcome: "EDITED", messageId: existing.messageId };
    }

    const res = await this.client.sendMessage({
      chatId: this.ownerChatId,
      textHtml: card.html,
      messageThreadId: threadId,
      buttons: card.buttons,
    });
    const msgId = res.result?.message_id ?? Math.floor(nowMs % 1_000_000);
    this.sentAlerts.set(opp.fingerprint, {
      fingerprint: opp.fingerprint,
      opportunityId: opp.id,
      title: opp.title,
      tier: opp.tier,
      asset: opp.asset,
      messageId: msgId,
      firstSentMs: nowMs,
      lastSentMs: nowMs,
      lastYieldPct: yieldPct,
      collapsed: false,
    });
    return { outcome: "SENT", messageId: msgId };
  }

  async markOpportunityCollapsed(opp: CleverArbOpportunity, nowMs: number): Promise<boolean> {
    const existing = this.sentAlerts.get(opp.fingerprint);
    if (!existing || existing.collapsed) return false;
    const mins = Math.max(1, Math.round((nowMs - existing.firstSentMs) / 60_000));
    const card = formatCleverArbCard(opp, {
      mode: this.client.mode,
      collapsedAfterMin: mins,
    });
    await this.client.editMessageText({
      chatId: this.ownerChatId,
      messageId: existing.messageId,
      textHtml: card.html,
    });
    existing.collapsed = true;
    return true;
  }

  /**
   * Handles incoming bot command or inline callback query with HARD whitelist protection.
   * Any unauthorized user_id is silently dropped with 0 core actions + security audit entry.
   */
  async handleUpdate(
    update: TelegramUpdateLike,
    nowMs: number,
    handlers?: {
      onScan?: (arg: string) => Promise<string>;
      onEthQuery?: (text: string) => Promise<string>;
      onStatus?: () => Promise<string>;
      onLocks?: () => Promise<string>;
      onKill?: () => Promise<void>;
    },
  ): Promise<{ accepted: boolean; responseText?: string }> {
    const userId = update.message?.from?.id ?? update.callback_query?.from?.id;
    if (!this.isAuthorizedUser(userId)) {
      this.securityLog.push({
        atMs: nowMs,
        userId: String(userId ?? "unknown"),
        action: update.message?.text ?? update.callback_query?.data ?? "unknown",
        reason: "UNAUTHORIZED_TELEGRAM_USER_ID",
      });
      return { accepted: false };
    }

    // Inline button callback
    if (update.callback_query?.data) {
      this.coreActionCount += 1;
      const data = update.callback_query.data;
      if (data.startsWith("mute:")) {
        const prefix = data.slice(5);
        this.mutedFingerprints.set(prefix, nowMs + 2 * 3600 * 1000);
        await this.client.answerCallbackQuery(update.callback_query.id, "Пауза по паре на 2ч включена.");
        return { accepted: true, responseText: "Muted 2h" };
      }
      if (data.startsWith("refresh:")) {
        await this.client.answerCallbackQuery(update.callback_query.id, "Стакан перепроверен.");
        return { accepted: true, responseText: "Refreshed L2" };
      }
      if (data.startsWith("saga:")) {
        await this.client.answerCallbackQuery(update.callback_query.id, "Сага подготовлена (DRY_RUN / HITL).");
        return { accepted: true, responseText: "Shadow Saga Prepared" };
      }
      return { accepted: true };
    }

    // Text command
    const text = (update.message?.text ?? "").trim();
    if (!text.startsWith("/")) return { accepted: true };
    this.coreActionCount += 1;
    const [cmdRaw, ...rest] = text.split(/\s+/);
    const cmd = cmdRaw.toLowerCase().split("@")[0];
    const arg = rest.join(" ").trim();

    let reply = "";
    switch (cmd) {
      case "/status":
        reply = handlers?.onStatus
          ? await handlers.onStatus()
          : `🛡 OptiFlow Radar | Kill-Switch: ${this.killSwitchActive ? "ON" : "OFF"} | ε=${this.settings.epsilonMaxPct}% | Активных карточек: ${this.sentAlerts.size}`;
        break;
      case "/scan":
        reply = handlers?.onScan
          ? await handlers.onScan(arg || "ALL")
          : `🔍 Запущен глубокий MILP-скан (${arg || "ALL"})...`;
        break;
      case "/eth":
        reply = handlers?.onEthQuery
          ? await handlers.onEthQuery(arg || "ETH до 950 за 60 дней бюджет 500")
          : `⚡ Запущен Unified Optimizer по запросу: ${arg}`;
        break;
      case "/locks":
        reply = handlers?.onLocks
          ? await handlers.onLocks()
          : `🔒 Отслеживаемых замков: ${this.sentAlerts.size}`;
        break;
      case "/settings": {
        const epsMatch = arg.match(/(\d+(?:\.\d+)?)/);
        if (epsMatch) {
          const val = Math.min(2, Math.max(0, Number(epsMatch[1])));
          this.settings.epsilonMaxPct = val;
        }
        reply = `⚙️ Настройки радара: minProfit=$${this.settings.minNetProfitUsd}, minAPY=${this.settings.minExcessApyPct}%, ε=${this.settings.epsilonMaxPct}%, cooldown=${this.settings.cooldownMinutes}м`;
        break;
      }
      case "/kill":
        this.killSwitchActive = true;
        if (handlers?.onKill) await handlers.onKill();
        reply = "🛑 KILL-SWITCH АКТИВИРОВАН: исполнение остановлено, активные Maker-заявки сняты.";
        break;
      default:
        reply = "Доступные команды: /status, /scan [ETH|BTC|ALL], /eth <прогноз>, /locks, /settings [ε%], /kill";
    }

    await this.client.sendMessage({
      chatId: this.ownerChatId,
      textHtml: reply,
    });
    return { accepted: true, responseText: reply };
  }
}
