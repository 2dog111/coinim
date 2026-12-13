import { NextRequest, NextResponse } from "next/server";
import {
  calibrateSsviSurface,
  computeDealerGexProfile,
  evaluateMertonJumpDiffusion,
  type SupportedAsset,
} from "@/packages/quant-engine";
import {
  computeBinaryOptionGreeks,
  evaluateGammaScalping,
  evaluateOptimalStopping,
  evaluatePerpSyntheticLock,
} from "@/packages/lifecycle-engine";
import {
  DeadManSwitchManager,
  evaluateShadowGraduationGate,
  PostOutageRefillGuard,
  runTwoPhaseExecutionSaga,
} from "@/packages/execution-engine";
import { getAggregatedMarket } from "@/lib/venues/aggregator";

export const dynamic = "force-dynamic";

const ALLOWED_ASSETS = new Set<SupportedAsset>([
  "BTC",
  "ETH",
  "SOL",
  "XRP",
  "HYPE",
  "BNB",
  "DOGE",
  "AVAX",
  "TRX",
]);

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawAsset = (searchParams.get("asset") ?? "ETH").toUpperCase() as SupportedAsset;
  const asset: SupportedAsset = ALLOWED_ASSETS.has(rawAsset) ? rawAsset : "ETH";
  const snap = await getAggregatedMarket(asset, { includeDemoFallback: true });
  const nowMs = snap.updatedAtMs;

  const ssvi = calibrateSsviSurface(snap.contracts, snap.spotUsd, nowMs);
  const gex = computeDealerGexProfile(snap.contracts, snap.spotUsd, { nowMs });
  const mjd = evaluateMertonJumpDiffusion({
    spot: snap.spotUsd,
    strike: Math.round(snap.spotUsd * 0.55),
    timeYears: 30 / 365,
    totalVol: (gex.iv30dPct || 70.5) / 100,
    lambda: 4,
    muJ: -0.18,
    sigmaJ: 0.18,
  });

  const dms = new DeadManSwitchManager(nowMs);
  const outage = new PostOutageRefillGuard();
  outage.setBaseline("deribit", 100_000);
  const outageHealth = outage.evaluate("deribit", 94_000);

  const graduation = evaluateShadowGraduationGate({
    shadowTradesCount: 14,
    brierScore: 0.142,
    marketBenchmarkBrier: 0.189,
    orphanLegCount: 0,
    reconciliationErrors: 0,
    avgLatencyMs: 312,
    killSwitchDrillPassed: true,
    dmsDrillPassed: true,
  });

  // Reference Shadow Positions demonstrating Optimal Stopping, Pin Risk Alert, and Perp Lock
  const earlyExitDecision = evaluateOptimalStopping({
    entryCost: 0.9462,
    mtmExitValue: 0.988,
    targetBasePayout: 1.0,
    daysElapsed: 40,
    daysRemaining: 63,
  });

  const pinRiskBinary = computeBinaryOptionGreeks({
    direction: "below",
    spot: 900,
    strike: 900,
    timeYears: 1 / 365,
    iv: 0.75,
    shares: 1000,
  });

  const perpLock = evaluatePerpSyntheticLock({
    contractsUnderlying: 7.2,
    optionDelta: -0.6,
    spotUsd: 1020,
    optionMidUsd: 195,
    optionSpreadPct: 5.5,
  });

  const gammaScalp = evaluateGammaScalping({
    impliedVolPct: gex.iv30dPct,
    realizedVolPct: gex.rv30dPct + 11,
    gammaNotionalPer1PctUsd: 420,
  });

  const sampleSaga = runTwoPhaseExecutionSaga(
    {
      proposalId: "shadow-lock-eth-1000-900",
      dryRun: true,
      leg1Thin: {
        venueId: "polymarket",
        venueName: "Polymarket Int",
        symbol: "ETH-CLOSE-900-NO",
        side: "buy",
        price: 0.76,
        size: 500,
        isMaker: false,
        isDirectSelfHosted: true,
      },
      leg2Deep: {
        venueId: "deribit",
        venueName: "Deribit Block RFQ",
        symbol: "ETH-26MAR27-1000-900-PS",
        side: "buy",
        price: 0.1844,
        size: 5,
        isMaker: false,
        isDirectSelfHosted: true,
      },
      bufferToBreakevenCents: 5.3,
      maxUnwindLossUsd: 25,
      dmsArmedForMaker: true,
      outageHealth,
      killSwitchActive: false,
      hitlApproved: true,
    },
    { leg1Fills: true, leg2Fills: true, leg2SlippageCents: 0.8 },
    nowMs,
  );

  return NextResponse.json(
    {
      asset,
      spotUsd: snap.spotUsd,
      gex,
      ssviSummary: {
        slicesCount: ssvi.slices.length,
        allSlicesValid: ssvi.allSlicesValid,
        calendarArbitrageFree: ssvi.calendarArbitrageFree,
        minDurrlemanG:
          ssvi.slices.length > 0
            ? Math.min(...ssvi.slices.map((s) => s.durrleman.minG))
            : 1,
      },
      mjdSummary: {
        tailStrikeUsd: Math.round(snap.spotUsd * 0.55),
        bsProbPct: mjd.bsProbBelowStrike * 100,
        mjdProbPct: mjd.probBelowStrike * 100,
        tailMultiplier: mjd.tailMultiplierBelow,
      },
      dmsStates: dms.getAll(),
      outageHealth,
      graduation,
      positions: [
        {
          id: "shadow-pos-1",
          mode: "SHADOW" as const,
          title: "Вилка Put Spread $1,000/$900 + Polymarket NO (103д)",
          venueSummary: "Binance Options + Polymarket Int",
          mtmPnlUsd: 22.1,
          mtmPnlPct: 4.42,
          optimalStopping: earlyExitDecision,
          pinRiskAlert: false,
          pinRiskLabel: "Низкий (63 дн.)",
          perpLock: null,
        },
        {
          id: "shadow-pos-2",
          mode: "SHADOW" as const,
          title: "1,000 долей Binary Put $900 (экспирация через 24ч)",
          venueSummary: "Polymarket Int · Binary Digital",
          mtmPnlUsd: 184.0,
          mtmPnlPct: 41.2,
          optimalStopping: null,
          pinRiskAlert: pinRiskBinary.pinRiskAlert,
          pinRiskLabel: `CRITICAL · Δ ${pinRiskBinary.positionDeltaUnderlying.toFixed(2)} ETH`,
          pinRiskMessage: pinRiskBinary.pinRiskMessage,
          perpLock: null,
        },
        {
          id: "shadow-pos-3",
          mode: "SHADOW" as const,
          title: "7.20 ETH Put $1,100 (глубоко ITM · спред 5.5%)",
          venueSummary: "Deribit + Hyperliquid Perp Lock",
          mtmPnlUsd: 712.5,
          mtmPnlPct: 142.5,
          optimalStopping: null,
          pinRiskAlert: false,
          pinRiskLabel: "Средний",
          perpLock,
        },
      ],
      gammaScalp,
      sampleSaga,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
