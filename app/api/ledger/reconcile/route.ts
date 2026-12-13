import { NextResponse, type NextRequest } from "next/server";
import { verifyOperatorAccess } from "@/lib/agent-auth";
import { DoubleEntryLedger, majorToMinor } from "@/packages/ledger-engine";
import { DeterministicClock } from "@/packages/execution-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Closed Operator Double-Entry Ledger Auto-Reconciliation Snapshot:
 * Verifies [Balance(T1) - Balance(T0) - NetTransfers] - TradingPnL == 0
 * including Deribit 2-step ITM settlement (Option -> Strike Future -> Cash).
 */
export async function GET(request: NextRequest) {
  const auth = verifyOperatorAccess(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { error: "Unauthorized. Supply Authorization: Bearer <OPTIFLOW_OPERATOR_KEY>." },
      { status: 401 },
    );
  }

  const clock = new DeterministicClock(Date.now());
  const ledger = new DoubleEntryLedger(clock);
  ledger.createAccount({ accountId: "deribit:cash:BTC", venue: "deribit", currencyCode: "BTC", category: "FREE_CASH" });
  ledger.createAccount({ accountId: "deribit:pnl:BTC", venue: "deribit", currencyCode: "BTC", category: "REALIZED_PNL" });
  ledger.createAccount({ accountId: "deribit:opt:BTC", venue: "deribit", currencyCode: "BTC", category: "OPTION_POSITION" });
  ledger.createAccount({ accountId: "deribit:fut:BTC", venue: "deribit", currencyCode: "BTC", category: "FUTURE_POSITION" });

  const sampleSettlement = ledger.recordDeribitTwoStepItmSettlement({
    settlementId: "shadow-deribit-itm-check",
    effectiveAtMs: Date.parse("2026-12-13T08:00:00Z"),
    currency: "BTC",
    isInverse: true,
    optionType: "call",
    quantity: "1",
    strikeUsd: "100000",
    deliveryTwapUsd: "125000",
    cashAccountId: "deribit:cash:BTC",
    realizedPnlAccountId: "deribit:pnl:BTC",
    futureClearingAccountId: "deribit:fut:BTC",
    optionClearingAccountId: "deribit:opt:BTC",
  });

  const reconciliation = ledger.reconcileVenueBalance({
    venue: "deribit",
    currencyCode: "BTC",
    balanceT0Minor: 0n,
    balanceT1Minor: majorToMinor("0.20000000"),
    netTransfersMinor: 0n,
    tradingPnlMinor: sampleSettlement.payoutMinor,
  });

  return NextResponse.json(
    {
      mode: "SHADOW_DOUBLE_ENTRY",
      bitemporalInvariant: "SUM(debits) == SUM(credits)",
      entriesCount: ledger.getAllEntries().length,
      deribitTwoStepSamplePayoutBtc: sampleSettlement.payoutMajor,
      reconciliation: {
        venue: reconciliation.venue,
        currencyCode: reconciliation.currencyCode,
        discrepancyMajor: reconciliation.discrepancyMajor,
        balanced: reconciliation.balanced,
        executionDirective: reconciliation.executionDirective,
      },
      haltedReduceOnly: ledger.haltedReduceOnly,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
