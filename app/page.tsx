import type { Metadata } from "next";
import { headers, cookies } from "next/headers";
import { after } from "next/server";
import {
  calibrateSsviSurface,
  computeDealerGexProfile,
  evaluateMertonJumpDiffusion,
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
import { TrafficSignals } from "./traffic-signals";
import { recordPageVisit } from "@/lib/insights";
import { getAggregatedMarket } from "@/lib/venues/aggregator";
import { runOnDemandCrossMarketScan } from "@/lib/prediction-markets/aggregator";
import { OptiFlowApp } from "./optiflow/OptiFlowApp";
import "./optiflow.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Coin.im · OptiFlow — Crypto Options & Prediction Markets All-In Scanner",
  description:
    "Compare all-in pricing across 10 crypto options exchanges and 10 prediction markets: L2 VWAP sweep, fee caps, SSVI surface, GEX walls, cross-market locks, and paper-trade policy checks.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const [requestHeaders, requestCookies, initialSnapshot, initialCrossMarket] =
    await Promise.all([
      headers(),
      cookies(),
      getAggregatedMarket("ETH", { includeDemoFallback: true }),
      runOnDemandCrossMarketScan({
        asset: "ETH",
        budgetUsd: 500,
        targetPrice: 900,
        horizonDays: 80,
        includeDemoFallback: true,
      }),
    ]);

  const nowMs = initialSnapshot.updatedAtMs;
  const ssvi = calibrateSsviSurface(initialSnapshot.contracts, initialSnapshot.spotUsd, nowMs);
  const gex = computeDealerGexProfile(initialSnapshot.contracts, initialSnapshot.spotUsd, { nowMs });
  const tailStrikeUsd = Math.round(initialSnapshot.spotUsd * 0.55);
  const mjd = evaluateMertonJumpDiffusion({
    spot: initialSnapshot.spotUsd,
    strike: tailStrikeUsd,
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

  after(() => recordPageVisit(requestHeaders, requestCookies));

  return (
    <>
      <TrafficSignals />
      <OptiFlowApp
        initialSnapshot={initialSnapshot}
        initialCrossMarket={initialCrossMarket}
        initialRegime={{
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
            tailStrikeUsd,
            bsProbPct: mjd.bsProbBelowStrike * 100,
            mjdProbPct: mjd.probBelowStrike * 100,
            tailMultiplier: mjd.tailMultiplierBelow,
          },
        }}
        initialLifecycle={{
          dmsStates: dms.getAll(),
          outageHealth,
          graduation,
          positions: [
            {
              id: "shadow-pos-1",
              mode: "SHADOW",
              title: "Put Spread $1,000/$900 + Polymarket NO (103d)",
              venueSummary: "Binance Options + Polymarket Int",
              mtmPnlUsd: 22.1,
              mtmPnlPct: 4.42,
              optimalStopping: earlyExitDecision,
              pinRiskAlert: false,
              pinRiskLabel: "Low (63d)",
              perpLock: null,
            },
            {
              id: "shadow-pos-2",
              mode: "SHADOW",
              title: "1,000 shares Binary Put $900 (24h to expiry)",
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
              mode: "SHADOW",
              title: "7.20 ETH Put $1,100 (deep ITM · 5.5% spread)",
              venueSummary: "Deribit + Hyperliquid Perp Lock",
              mtmPnlUsd: 712.5,
              mtmPnlPct: 142.5,
              optimalStopping: null,
              pinRiskAlert: false,
              pinRiskLabel: "Moderate",
              perpLock,
            },
          ],
          gammaScalp,
          sampleSaga,
        }}
      />
    </>
  );
}
