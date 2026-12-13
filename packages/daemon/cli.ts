import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { computeDealerGexProfile, optimizeContractsForIntent, parseForecastDeterministic } from "@/packages/quant-engine";
import { getAggregatedMarket } from "@/lib/venues/aggregator";
import { formatSelfTestCard, TelegramBot105Client, type TelegramBotMode } from "@/packages/telegram";
import { checkExchangeClockDrift } from "./radar";

/**
 * Loads local .env.local (never tracked in Git) or macOS Keychain entries without printing secrets.
 */
function loadLocalSecrets(): Record<string, string> {
  const out: Record<string, string> = {};
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith("#") || !s.includes("=")) continue;
      const idx = s.indexOf("=");
      const k = s.slice(0, idx).trim();
      const v = s.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
      if (k && v) out[k] = v;
    }
  }
  return out;
}

function readKeychainSecret(service: string): string {
  try {
    return execFileSync("security", ["find-generic-password", "-s", service, "-w"], {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString("utf8")
      .trim();
  } catch {
    return "";
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const localEnv = loadLocalSecrets();

  const token =
    process.env.TELEGRAM_BOT_TOKEN ||
    localEnv.TELEGRAM_BOT_TOKEN ||
    localEnv.ETHLIQ_TG_TOKEN ||
    readKeychainSecret("optiflow-dronbanbot-token");

  const chatId =
    process.env.TELEGRAM_CHAT_ID ||
    localEnv.TELEGRAM_CHAT_ID ||
    localEnv.ETHLIQ_TG_CHAT ||
    readKeychainSecret("optiflow-dronbanbot-chat-id");

  const apiBase =
    process.env.TELEGRAM_API_BASE || localEnv.TELEGRAM_API_BASE || "https://api.telegram.org";

  const mode: TelegramBotMode =
    (process.env.TELEGRAM_BOT_MODE || localEnv.TELEGRAM_BOT_MODE) === "interactive"
      ? "interactive"
      : "shared_push_only";

  const drift = await checkExchangeClockDrift();
  console.log(
    `[optiflow-radar] mode=${mode} ntpDriftMs=${drift.driftMs} blocked=${drift.signedExecutionBlocked} tokenPresent=${Boolean(token)} chatPresent=${Boolean(chatId)}`,
  );

  if (args.has("--self-test")) {
    if (!token || !chatId) {
      console.error("[optiflow-radar] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID in env/.env.local/Keychain.");
      process.exit(1);
    }

    const ethSnap = await getAggregatedMarket("ETH", { includeDemoFallback: false });
    const gex = computeDealerGexProfile(ethSnap.contracts, ethSnap.spotUsd, { nowMs: ethSnap.updatedAtMs });
    const intent = parseForecastDeterministic("ETH до 900 за 80 дней, бюджет 500", { ETH: ethSnap.spotUsd });
    const opt = optimizeContractsForIntent(ethSnap.contracts, intent, { nowMs: ethSnap.updatedAtMs });
    const topCard = opt.cards[0];
    const topSummary = topCard
      ? `${topCard.valuation.contract.venueName} ${topCard.valuation.contract.symbol} (All-In $${topCard.valuation.execution.allInPricePerContractUsd.toFixed(2)})`
      : "Нет ликвидного контракта";

    const card = formatSelfTestCard({
      ethSpotUsd: ethSnap.spotUsd,
      ethSpotSource: ethSnap.spotSource,
      liveVenuesCount: ethSnap.liveVenueCount,
      liveContractsCount: ethSnap.contracts.length,
      gexRegimeRu: gex.regimeLabelRu,
      netGexUsdM: gex.totalNetGexUsdM,
      gammaFlipUsd: gex.gammaFlipUsd,
      topOptionSummary: topSummary,
      ntpDriftMs: drift.driftMs,
      tickersCopyText: topCard
        ? `${topCard.valuation.contract.venueName}: BUY ${topCard.valuation.contract.symbol} @ $${topCard.valuation.execution.allInPricePerContractUsd.toFixed(2)}`
        : "ETH-OPTIFLOW-RADAR",
    });

    const client = new TelegramBot105Client(token, { apiBase, mode });
    const sent = await client.sendMessage({
      chatId,
      textHtml: card.html,
      buttons: card.buttons,
    });
    if (!sent.ok) {
      console.error("[optiflow-radar] Self-test send failed:", sent.description);
      process.exit(1);
    }
    console.log("[optiflow-radar] Self-test delivered cleanly. message_id:", sent.result?.message_id);
    return;
  }

  console.log("[optiflow-radar] Ready. Pass --self-test to send a live ETH radar card.");
}

void main();
