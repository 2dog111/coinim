export function formatUsd(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return "$0.00";
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
}

export function formatSignedUsd(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "$0";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  const abs = Math.abs(value);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatSignedPct(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "0.0%";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(decimals)}%`;
}

export function formatDateRu(isoDate: string): string {
  const ts = Date.parse(`${isoDate}T08:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(ts));
}

export function formatShortDateRu(isoDate: string): string {
  const ts = Date.parse(`${isoDate}T08:00:00Z`);
  if (!Number.isFinite(ts)) return isoDate;
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(ts));
}

export const PLAIN_GLOSSARY: Record<string, { title: string; body: string }> = {
  put: {
    title: "Ставка на падение (Put)",
    body: "Право продать актив по цене страйка. Чем ниже падает рынок ниже страйка, тем больше выплата. Максимальный убыток ограничен ценой покупки опциона.",
  },
  call: {
    title: "Ставка на рост (Call)",
    body: "Право купить актив по цене страйка. Растет в цене, когда рынок поднимается выше страйка. Максимальный риск — только уплаченная премия.",
  },
  expiry: {
    title: "Дата закрытия (Экспирация)",
    body: "День, когда контракт рассчитывается и прекращает действие. Вы можете продать опцион досрочно в любой день до экспирации.",
  },
  breakeven: {
    title: "Цена старта прибыли (Безубыток)",
    body: "Цена актива на дату экспирации, начиная с которой ваша чистая прибыль выходит в плюс с учетом стоимости опциона и комиссий.",
  },
  allIn: {
    title: "Итоговая цена All-In",
    body: "Реальная средняя цена 1 опциона под ваш бюджет: прогон по глубине стакана L2 (VWAP) плюс точная комиссия биржи с учетом ее потолка (Fee Cap).",
  },
  feeCap: {
    title: "Потолок комиссии (Fee Cap)",
    body: "Максимальная доля от цены опциона, которую биржа берет комиссией (0% на Paradex, 3.5% на Delta India, 7% на OKX/Bybit, 10% на Binance, 12.5% на Deribit/Derive/Aevo).",
  },
  inverse: {
    title: "Инверсный расчет (в ETH / BTC)",
    body: "Оплата и выплата идут в самой монете. При падении рынка доходность в ETH/BTC растет быстрее, но свободный залог в этой монете дешевеет в долларах.",
  },
  linear: {
    title: "Линейный расчет (USDT / USDC)",
    body: "Цена покупки и итоговая выплата полностью номинированы в стейблкоинах — понятный долларовый учет без валютного риска залога.",
  },
  probability: {
    title: "Рыночная вероятность",
    body: "Шанс выйти в прибыль к экспирации, который прямо сейчас закладывают опционные цены рынка (оценка по подразумеваемой волатильности IV).",
  },
  ivShift: {
    title: "Поправка волатильности (IV)",
    body: "При резком падении рынка волатильность обычно растет, что увеличивает цену досрочной продажи опциона до экспирации по модели Блэка–Шоулза.",
  },
};
