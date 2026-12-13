import type { CleverArbOpportunity } from "@/packages/quant-engine";
import {
  escapeTgHtml,
  type InlineKeyboardButton105,
  type TelegramBotMode,
} from "./bot-api-105";

export type TelegramTopicKey = "tier_a" | "tier_b" | "eth_options" | "health";

export const TOPIC_LABELS: Record<TelegramTopicKey, string> = {
  tier_a: "🟢 Безрисковые Замки (Tier-A)",
  tier_b: "🟡 Хитрые Квази-Локи (Tier-B)",
  eth_options: "⚡ Мониторинг ETH & Опционы",
  health: "🛡 Позиции & Здоровье",
};

export function topicForOpportunity(opp: CleverArbOpportunity): TelegramTopicKey {
  return opp.tier === "TIER_A_ZERO_LOSS" ? "tier_a" : "tier_b";
}

/**
 * Renders a 3-second Telegram Bot API 10.5 signal card with:
 * - Tier badge, asset, expiry & Compatibility %
 * - Ordered legs (thin leg first + hedge / NegRisk pUSD recycled)
 * - 4 headline numbers
 * - Expandable Blockquote (<blockquote expandable>) with 5-point payoff proof & Buffer
 * - Styled InlineKeyboardButtons + copy_text button
 */
export function formatCleverArbCard(
  opp: CleverArbOpportunity,
  options?: {
    mode?: TelegramBotMode;
    collapsedAfterMin?: number;
    useTopicTagPrefix?: boolean;
  },
): { html: string; buttons: InlineKeyboardButton105[][] } {
  const mode = options?.mode ?? "shared_push_only";
  const topicTag = options?.useTopicTagPrefix
    ? `[${TOPIC_LABELS[topicForOpportunity(opp)]}]\n`
    : "";

  const headerBadge =
    options?.collapsedAfterMin !== undefined
      ? `⏹ <b>Схлопнулась через ${options.collapsedAfterMin} мин</b>`
      : opp.tier === "TIER_A_ZERO_LOSS"
        ? `🟢 <b>БЕЗРИСКОВАЯ ВИЛКА (Tier-A)</b>`
        : `🟡 <b>ХИТРЫЙ ЗАМОК (Tier-B · Макс. риск ${opp.worstCaseRoiPct}%)</b>`;

  const legsLines = opp.legs.map(
    (l) =>
      `<b>Шаг ${l.step}</b> (${escapeTgHtml(l.roleNote)}): ${l.side === "BUY" ? "Купить" : "Продать"} <code>${l.quantity}</code> ${escapeTgHtml(l.instrument)} на <b>${escapeTgHtml(l.venueName)}</b> по $${l.priceUsd} ($${l.costUsd})`,
  );

  if (opp.negRiskCashRecycledPusd && Number(opp.negRiskCashRecycledPusd) > 0) {
    legsLines.push(
      `♻️ <b>NegRisk Convert:</b> мгновенный возврат <b>$${opp.negRiskCashRecycledPusd} pUSD</b> сегодня (0% ком.)`,
    );
  }

  const proofRows = opp.payoffProfile5Points.map(
    (p) =>
      `• ${escapeTgHtml(p.label ?? "Точка")} ($${p.spotT.toLocaleString("en-US")}): выплата $${p.grossPayoutUsd} → <b>${Number(p.netPnlUsd) >= 0 ? "+" : ""}$${p.netPnlUsd} (${Number(p.netRoiPct) >= 0 ? "+" : ""}${p.netRoiPct}%)</b>`,
  );

  const html = [
    `${topicTag}${headerBadge}`,
    `<b>${escapeTgHtml(opp.asset)}</b> · Экспирация <code>${opp.expiryDate}</code> (${opp.daysToExpiry}д) · Совместимость правил: <b>${opp.compatibilityScore}%</b>`,
    "",
    ...legsLines,
    "",
    `📊 <b>4 главных числа:</b>`,
    `• Гарантия / Худший исход: <b>${Number(opp.worstCaseNetUsd) >= 0 ? "+" : ""}$${opp.worstCaseNetUsd} (${opp.worstCaseRoiPct}%)</b>`,
    `• Джекпот в коридоре: <b>+$${opp.jackpotNetUsd} (+${opp.jackpotRoiPct}%)</b>`,
    `• Чистый APY: <b>+${opp.excessApyPct}%</b> (EV +${opp.evNetPct}%)`,
    `• Готово с текущих балансов: <b>$${opp.antiPaper.readyNowUsd}</b> (после комиссий/газа: $${opp.antiPaper.afterFrictionProfitUsd})`,
    "",
    `<blockquote expandable>📐 <b>Математическое доказательство (5 ценовых точек, Decimal MILP):</b>\n${proofRows.join("\n")}\n• Комиссии всех ног: $${opp.totalFeesUsd} | Taker: $${opp.antiPaper.takerNetProfitUsd} | Smart-Maker: $${opp.antiPaper.smartMakerNetProfitUsd}\n• Запас прочности (Buffer): ${opp.bufferToBreakevenCents}¢ | Жизнь котировки: ${opp.antiPaper.persistenceMs}ms</blockquote>`,
  ].join("\n");

  const copyPayload = opp.legs
    .map((l) => `${l.venueName}: ${l.side} ${l.quantity} ${l.instrument} @ $${l.priceUsd}`)
    .join(" | ");

  // In shared_push_only mode (@dronbanbot), use copy_text + deep-links (no callback_data requiring getUpdates!)
  const buttons: InlineKeyboardButton105[][] =
    mode === "interactive"
      ? [
          [
            {
              text: "🚀 Подготовить Сагу (Shadow / HITL)",
              callback_data: `saga:${opp.id}`,
              style: "primary",
            },
            {
              text: "🔄 Перепроверить стакан",
              callback_data: `refresh:${opp.id}`,
              style: "success",
            },
          ],
          [
            {
              text: "📋 Копировать тикеры",
              copy_text: { text: copyPayload },
              style: "default",
            },
            {
              text: "🔕 Пауза по паре 2ч",
              callback_data: `mute:${opp.fingerprint.slice(0, 16)}`,
              style: "danger",
            },
          ],
        ]
      : [
          [
            {
              text: "📋 Копировать тикеры",
              copy_text: { text: copyPayload },
              style: "default",
            },
            {
              text: "🔄 Перепроверить на coin.im",
              url: `https://coin.im/#cross-market`,
              style: "primary",
            },
          ],
        ];

  return { html, buttons };
}

export function formatSelfTestCard(params: {
  ethSpotUsd: number;
  ethSpotSource: string;
  liveVenuesCount: number;
  liveContractsCount: number;
  gexRegimeRu: string;
  netGexUsdM: number;
  gammaFlipUsd: number | null;
  topOptionSummary: string;
  ntpDriftMs: number;
  tickersCopyText: string;
}): { html: string; buttons: InlineKeyboardButton105[][] } {
  const html = [
    `⚡ <b>[SELF-TEST] OptiFlow Arbitrage Radar Connected</b>`,
    `Режим: <code>shared_push_only</code> (безопасно для @dronbanbot, без getUpdates) · <code>DRY_RUN=true</code>`,
    "",
    `<b>Живой срез ETH прямо сейчас:</b>`,
    `• Спот ETH: <b>$${params.ethSpotUsd.toLocaleString("en-US")}</b> (${escapeTgHtml(params.ethSpotSource)})`,
    `• Живые биржи: <b>${params.liveVenuesCount}/10</b> (${params.liveContractsCount} контрактов)`,
    `• Режим GEX: <b>${escapeTgHtml(params.gexRegimeRu)}</b> (Net GEX ${params.netGexUsdM >= 0 ? "+" : ""}$${params.netGexUsdM.toFixed(2)}M, Gamma Flip $${params.gammaFlipUsd ?? "—"})`,
    `• NTP Clock Drift: <b>${params.ntpDriftMs} ms</b> (норма &lt; 500 ms)`,
    "",
    `<blockquote expandable>📐 <b>Топ-ориентир по ETH и фильтры радара:</b>\n• Лучший контракт: ${escapeTgHtml(params.topOptionSummary)}\n• Активны 5 связок MILP: Бабочка×Корзина, NegRisk Convert (Partition Guard), Двойной Джекпот, Box vs Dutch-Book, Calendar Barrier Dominance\n• Анти-бумажный фильтр: Two-Tick Persistence 1.8s + Decimal проверка сетки [0..3*S0]</blockquote>`,
  ].join("\n");

  const buttons: InlineKeyboardButton105[][] = [
    [
      {
        text: "🔄 Перепроверить стакан",
        url: "https://coin.im/#cross-market",
        style: "primary",
      },
      {
        text: "📋 Копировать тикеры",
        copy_text: { text: params.tickersCopyText },
        style: "default",
      },
    ],
  ];

  return { html, buttons };
}
