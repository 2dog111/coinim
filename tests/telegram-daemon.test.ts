import test from "node:test";
import assert from "node:assert/strict";
import {
  formatCleverArbCard,
  TelegramBot105Client,
  TelegramRadarController,
} from "@/packages/telegram";
import {
  shouldTriggerImmediateStage2Scan,
  TwoStageArbitrageRadar,
} from "@/packages/daemon";
import type { CleverArbOpportunity } from "@/packages/quant-engine";

function makeMockOpportunity(overrides?: Partial<CleverArbOpportunity>): CleverArbOpportunity {
  return {
    id: "clever:abc123456789",
    fingerprint: "fp_eth_butterfly_1300_1400_1500",
    tier: "TIER_A_ZERO_LOSS",
    strategyKind: "butterfly_x_pm_bucket",
    title: "Бабочка ETH 1300/1400/1500 × Polymarket NO [1300–1500]",
    asset: "ETH",
    expiryDate: "2027-02-26",
    daysToExpiry: 75,
    compatibilityScore: 98,
    oracleRiskTier: 1,
    legs: [
      {
        step: 1,
        venueName: "Polymarket Int",
        venueId: "polymarket",
        instrument: "ETH NO [1300-1500] (ExchangeV3)",
        side: "BUY",
        quantity: "420.00",
        priceUsd: "0.6100",
        costUsd: "256.20",
        feeUsd: "0.99",
        roleNote: "Тонкая нога первой",
      },
      {
        step: 2,
        venueName: "Deribit",
        venueId: "deribit",
        instrument: "ETH-26FEB27-1300/1400/1500-BF",
        side: "BUY",
        quantity: "1.00",
        priceUsd: "118.4000",
        costUsd: "118.40",
        feeUsd: "1.32",
        roleNote: "Опционный хедж",
      },
    ],
    totalCapitalUsd: "374.60",
    totalFeesUsd: "2.31",
    worstCaseNetUsd: "19.50",
    worstCaseRoiPct: "5.21",
    jackpotNetUsd: "144.80",
    jackpotRoiPct: "38.65",
    evNetPct: "9.40",
    excessApyPct: "50.8",
    probLossPct: 0,
    jackpotToScratchRatio: null,
    bufferToBreakevenCents: "4.64",
    payoffProfile5Points: [
      { spotT: 900, label: "Сильный обвал", grossPayoutUsd: "420.00", netPnlUsd: "45.40", netRoiPct: "12.12" },
      { spotT: 1300, label: "Нижняя граница", grossPayoutUsd: "394.10", netPnlUsd: "19.50", netRoiPct: "5.21" },
      { spotT: 1400, label: "Центр / Джекпот", grossPayoutUsd: "519.40", netPnlUsd: "144.80", netRoiPct: "38.65" },
      { spotT: 1500, label: "Верхняя граница", grossPayoutUsd: "394.10", netPnlUsd: "19.50", netRoiPct: "5.21" },
      { spotT: 2100, label: "Ралли", grossPayoutUsd: "420.00", netPnlUsd: "45.40", netRoiPct: "12.12" },
    ],
    fullGridMinNetUsd: "19.5000",
    antiPaper: {
      twoTickPersisted: true,
      persistenceMs: 1850,
      minExecutableUsd: 100,
      readyNowUsd: 374.6,
      afterFrictionProfitUsd: "19.15",
      compatibilityScore: 98,
      oracleRiskTier: 1,
      takerNetProfitUsd: "19.50",
      smartMakerNetProfitUsd: "20.49",
      passedAllFilters: true,
      rejectReasons: [],
    },
    explanationRu: "Чистый безрисковый замок.",
    ...overrides,
  };
}

function createMockFetch() {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  let msgSeq = 100;
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ url: String(url), body });
    msgSeq += 1;
    return {
      ok: true,
      json: async () => ({ ok: true, result: { message_id: msgSeq } }),
    } as Response;
  }) as typeof fetch;
  return { calls, fetchImpl };
}

test("Daemon 1: Anti-spoofing Two-Tick Persistence (1.8s) blocks 1-tick flash quote (0 messages) and deduplicates steady lock (exactly 1 message)", async () => {
  const { calls, fetchImpl } = createMockFetch();
  const client = new TelegramBot105Client("fake-token-123", {
    mode: "shared_push_only",
    fetchImpl,
  });
  const controller = new TelegramRadarController(client, "100001", ["100001"]);
  const radar = new TwoStageArbitrageRadar(controller, {
    balancesByVenueUsd: { polymarket: 1000, deribit: 1000 },
  });

  const flashOpp = makeMockOpportunity({ fingerprint: "fp_flash_spoof" });
  // Tick 1 at t=0: single flashing tick -> MUST send 0 messages
  const r1 = await radar.processStage2Candidates([flashOpp], 1_000_000);
  assert.equal(r1.sentCount, 0);
  assert.equal(calls.length, 0);
  // Quote disappears before 1.8s -> cleared
  radar.markCandidateDisappeared("fp_flash_spoof");

  // Steady opportunity survives 2 ticks separated by 1.9s -> sends EXACTLY 1 message!
  const steadyOpp = makeMockOpportunity({ fingerprint: "fp_steady_lock" });
  const s1 = await radar.processStage2Candidates([steadyOpp], 2_000_000);
  assert.equal(s1.sentCount, 0);
  assert.equal(calls.length, 0);

  const s2 = await radar.processStage2Candidates([steadyOpp], 2_001_900);
  assert.equal(s2.sentCount, 1);
  assert.equal(calls.length, 1);
  assert.ok(String(calls[0].body.text).includes("<blockquote expandable>"));

  // Repeat tick 3 seconds later with same yield -> skipped (0 spam!)
  const s3 = await radar.processStage2Candidates([steadyOpp], 2_005_000);
  assert.equal(s3.sentCount, 0);
  assert.equal(s3.skippedDedup, 1);
  assert.equal(calls.length, 1);

  // Yield improves by +1.0pp -> edits existing card via editMessageText (still no new spam message!)
  const improved = makeMockOpportunity({ fingerprint: "fp_steady_lock", evNetPct: "10.60" });
  const s4 = await radar.processStage2Candidates([improved], 2_008_000);
  assert.equal(s4.editedCount, 1);
  assert.ok(calls[1].url.endsWith("/editMessageText"));

  // Stage 1 impulse detector fires immediately on >0.6% spot jump or >1.5pp IV jump
  assert.equal(
    shouldTriggerImmediateStage2Scan(
      { spotUsd: 1465, atmIvPct: 70.5, timestampMs: 1000 },
      { spotUsd: 1480, atmIvPct: 70.5, timestampMs: 15_000 },
    ).trigger,
    true,
  );
});

test("Telegram Security 2: Foreign user_id gets 0 core actions on /scan, /settings, /kill & inline callback; shared @dronbanbot forbids getUpdates", async () => {
  const { calls, fetchImpl } = createMockFetch();
  const sharedClient = new TelegramBot105Client("fake-token-123", {
    mode: "shared_push_only",
    fetchImpl,
  });

  // Shared @dronbanbot MUST throw if anything tries to call getUpdates!
  await assert.rejects(() => sharedClient.getUpdates(), /SHARED_BOT_GETUPDATES_FORBIDDEN/);

  const controller = new TelegramRadarController(sharedClient, "777001", ["777001"]);

  // Simulate attacker (foreign user_id 999999) invoking /scan, /settings, /kill and inline button
  const attacks = [
    { message: { from: { id: 999999 }, chat: { id: 999999 }, text: "/scan ALL" } },
    { message: { from: { id: 999999 }, chat: { id: 999999 }, text: "/settings 2.0" } },
    { message: { from: { id: 999999 }, chat: { id: 999999 }, text: "/kill" } },
    { callback_query: { id: "cb-1", from: { id: 999999 }, data: "saga:clever:abc" } },
  ];

  for (const upd of attacks) {
    const res = await controller.handleUpdate(upd, 3_000_000);
    assert.equal(res.accepted, false);
  }

  assert.equal(controller.coreActionCount, 0);
  assert.equal(controller.killSwitchActive, false);
  assert.equal(controller.settings.epsilonMaxPct, 0.5);
  assert.equal(controller.securityLog.length, 4);
  assert.equal(calls.length, 0);

  // Authorized owner (777001) CAN run /settings and /kill
  const okSettings = await controller.handleUpdate(
    { message: { from: { id: 777001 }, chat: { id: 777001 }, text: "/settings 1.2" } },
    3_001_000,
  );
  assert.equal(okSettings.accepted, true);
  assert.equal(controller.settings.epsilonMaxPct, 1.2);

  // Card formatting includes Bot API 10.5 copy_text and expandable blockquote
  const card = formatCleverArbCard(makeMockOpportunity(), { mode: "interactive" });
  assert.ok(card.html.includes("<blockquote expandable>"));
  assert.ok(card.buttons.flat().some((b) => Boolean(b.copy_text?.text)));
});
