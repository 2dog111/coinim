export type TelegramBotMode = "shared_push_only" | "interactive";

export interface InlineKeyboardButton105 {
  text: string;
  callback_data?: string;
  url?: string;
  copy_text?: { text: string };
  /** Telegram Bot API 2026 styled button hint */
  style?: "primary" | "success" | "danger" | "default";
}

export interface TelegramSendOptions {
  chatId: string;
  textHtml: string;
  messageThreadId?: number;
  disableNotification?: boolean;
  buttons?: InlineKeyboardButton105[][];
}

export interface TelegramApiResponse<T = unknown> {
  ok: boolean;
  result?: T;
  description?: string;
  errorCode?: number;
}

export function escapeTgHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function redactTokenInError(message: string, token: string): string {
  if (!token) return message;
  return message.split(token).join("[REDACTED_TG_TOKEN]");
}

/**
 * Telegram Bot API 10.5 Client (Dec 2026):
 * - Supports custom TELEGRAM_API_BASE (e.g. owner's relay on mscan if needed).
 * - Hard-guards against calling getUpdates on shared @dronbanbot (mode === "shared_push_only"),
 *   preserving Dron-Ban's live lead-telegram.js poller.
 * - Never leaks bot tokens in thrown errors or logs.
 */
export class TelegramBot105Client {
  private readonly apiBase: string;
  public readonly mode: TelegramBotMode;

  constructor(
    private readonly token: string,
    options?: {
      apiBase?: string;
      mode?: TelegramBotMode;
      fetchImpl?: typeof fetch;
    },
  ) {
    this.apiBase = (options?.apiBase || "https://api.telegram.org").replace(/\/+$/, "");
    this.mode = options?.mode ?? "shared_push_only";
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  }

  private readonly fetchImpl: typeof fetch;

  private async callApi<T>(
    method: string,
    payload: Record<string, unknown>,
  ): Promise<TelegramApiResponse<T>> {
    if (!this.token) {
      return { ok: false, description: "TELEGRAM_BOT_TOKEN not configured" };
    }
    const url = `${this.apiBase}/bot${this.token}/${method}`;
    try {
      const res = await this.fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        result?: T;
        description?: string;
        error_code?: number;
      };
      return {
        ok: Boolean(data.ok),
        result: data.result,
        description: data.description
          ? redactTokenInError(data.description, this.token)
          : undefined,
        errorCode: data.error_code,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Telegram network error";
      return {
        ok: false,
        description: redactTokenInError(msg, this.token),
      };
    }
  }

  async sendMessage(opts: TelegramSendOptions): Promise<TelegramApiResponse<{ message_id: number }>> {
    const payload: Record<string, unknown> = {
      chat_id: opts.chatId,
      text: opts.textHtml,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(opts.messageThreadId ? { message_thread_id: opts.messageThreadId } : {}),
      ...(opts.disableNotification ? { disable_notification: true } : {}),
      ...(opts.buttons && opts.buttons.length > 0
        ? { reply_markup: { inline_keyboard: opts.buttons } }
        : {}),
    };
    return this.callApi<{ message_id: number }>("sendMessage", payload);
  }

  async editMessageText(opts: TelegramSendOptions & { messageId: number }): Promise<TelegramApiResponse> {
    const payload: Record<string, unknown> = {
      chat_id: opts.chatId,
      message_id: opts.messageId,
      text: opts.textHtml,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(opts.buttons && opts.buttons.length > 0
        ? { reply_markup: { inline_keyboard: opts.buttons } }
        : {}),
    };
    return this.callApi("editMessageText", payload);
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<TelegramApiResponse> {
    return this.callApi("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    });
  }

  /**
   * Telegram Bot API 10.5 private chat topic sidebar with graceful fallback if unsupported.
   */
  async enableTopicSidebar(): Promise<{ enabled: boolean; fallbackToTags: boolean; note?: string }> {
    const res = await this.callApi("setMySettings", { has_topic_sidebar: true });
    if (res.ok) {
      return { enabled: true, fallbackToTags: false };
    }
    return {
      enabled: false,
      fallbackToTags: true,
      note: res.description ?? "Topic sidebar not supported; using category tags.",
    };
  }

  /**
   * HARD GUARD: Strictly forbidden on shared @dronbanbot while dronban owns getUpdates polling!
   */
  async getUpdates(offset = 0, timeoutSec = 25): Promise<TelegramApiResponse<unknown[]>> {
    if (this.mode === "shared_push_only") {
      throw new Error(
        "SHARED_BOT_GETUPDATES_FORBIDDEN: @dronbanbot is shared with dronban/eth-liq-watch/poly-scout. Never call getUpdates in shared_push_only mode — use sendMessage only or a dedicated interactive bot token.",
      );
    }
    return this.callApi<unknown[]>("getUpdates", {
      offset,
      timeout: timeoutSec,
      allowed_updates: ["message", "callback_query"],
    });
  }
}
