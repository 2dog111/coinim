import Decimal from "decimal.js";

/**
 * 1e8 minor units per major currency unit (satoshi / 8dp USDC / 8dp ETH).
 * Zero IEEE-754 floating-point math anywhere in the accounting ledger.
 */
export const MINOR_SCALE = 100_000_000n;
const MINOR_SCALE_DEC = new Decimal("100000000");

export function majorToMinor(majorDecimal: string): bigint {
  const d = new Decimal(majorDecimal).mul(MINOR_SCALE_DEC);
  if (!d.isFinite()) {
    throw new Error(`Invalid decimal amount: ${majorDecimal}`);
  }
  return BigInt(d.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toFixed(0));
}

export function minorToMajor(minor: bigint): string {
  return new Decimal(minor.toString()).div(MINOR_SCALE_DEC).toFixed(8);
}

/** Rule 1 of DST: injected deterministic Clock (zero Date.now() inside core ledger) */
export interface LedgerClock {
  nowMs(): number;
}

export type AccountCategory =
  | "FREE_CASH"
  | "PENDING_HOLD"
  | "UNREALIZED_MTM"
  | "REALIZED_PNL"
  | "FEES"
  | "REBATES"
  | "FUNDING"
  | "OPTION_POSITION"
  | "FUTURE_POSITION"
  | "COUNTERPARTY_CLEARING";

export interface LedgerAccount {
  accountId: string;
  venue: string;
  currencyCode: string;
  category: AccountCategory;
}

export interface JournalLegInput {
  accountId: string;
  currencyCode: string;
  /** Signed minor units: positive = debit, negative = credit. Must be !== 0n. */
  amountMinor: bigint;
  memo?: string;
}

export interface JournalEntryRecord {
  entryId: string;
  idempotencyKey: string;
  effectiveAtMs: number;
  recordedAtMs: number;
  description: string;
  legs: JournalLegInput[];
}

export type IdempotencyStatus = "absent" | "in_flight" | "complete";

export interface PostEntryResult {
  status: "COMMITTED" | "REPLAYED" | "CONFLICT_IN_FLIGHT";
  httpStatus: 201 | 200 | 409;
  entry?: JournalEntryRecord;
}

export interface ReconciliationResult {
  venue: string;
  currencyCode: string;
  discrepancyMinor: bigint;
  discrepancyMajor: string;
  balanced: boolean;
  executionDirective: "NORMAL" | "HALT_REDUCE_ONLY";
}

/**
 * Storage-agnostic adapter interface allowing PostgreSQL today and TigerBeetle data-plane migration tomorrow.
 */
export interface LedgerStoreAdapter {
  createAccount(account: LedgerAccount): void;
  getAccount(accountId: string): LedgerAccount | undefined;
  postEntry(params: {
    idempotencyKey: string;
    effectiveAtMs: number;
    description: string;
    legs: JournalLegInput[];
  }): PostEntryResult;
  getBalanceMinor(accountId: string): bigint;
  getAllEntries(): JournalEntryRecord[];
}

/**
 * Deterministic Double-Entry Bitemporal Ledger (PostgreSQL-semantic / TigerBeetle-ready).
 * Enforces:
 * - Composite (accountId, currencyCode) referential integrity
 * - amountMinor !== 0n
 * - SUM(debits) == SUM(credits) per currency in every transaction (SUM(amountMinor) === 0n)
 * - 3-state atomic idempotency (absent | in_flight -> 409 | complete -> replay)
 * - Injected Clock (zero Date.now() for DST determinism)
 */
export class DoubleEntryLedger implements LedgerStoreAdapter {
  private readonly accounts = new Map<string, LedgerAccount>();
  private readonly balances = new Map<string, bigint>();
  private readonly entries: JournalEntryRecord[] = [];
  private readonly idempotencyState = new Map<
    string,
    { status: IdempotencyStatus; entry?: JournalEntryRecord }
  >();
  private seq = 0;
  public haltedReduceOnly = false;
  public haltReason: string | null = null;

  constructor(private readonly clock: LedgerClock) {}

  createAccount(account: LedgerAccount): void {
    const existing = this.accounts.get(account.accountId);
    if (existing) {
      if (existing.currencyCode !== account.currencyCode) {
        throw new Error(
          `Account currency mismatch for ${account.accountId}: ${existing.currencyCode} vs ${account.currencyCode}`,
        );
      }
      return;
    }
    this.accounts.set(account.accountId, { ...account });
    this.balances.set(account.accountId, 0n);
  }

  getAccount(accountId: string): LedgerAccount | undefined {
    return this.accounts.get(accountId);
  }

  /**
   * Mark an idempotency key in-flight (for testing concurrent duplicate retries -> 409 Conflict).
   */
  beginInFlight(idempotencyKey: string): "ACQUIRED" | "CONFLICT_IN_FLIGHT" | "ALREADY_COMPLETE" {
    const state = this.idempotencyState.get(idempotencyKey);
    if (!state || state.status === "absent") {
      this.idempotencyState.set(idempotencyKey, { status: "in_flight" });
      return "ACQUIRED";
    }
    if (state.status === "in_flight") return "CONFLICT_IN_FLIGHT";
    return "ALREADY_COMPLETE";
  }

  postEntry(params: {
    idempotencyKey: string;
    effectiveAtMs: number;
    description: string;
    legs: JournalLegInput[];
    allowInFlightCommit?: boolean;
  }): PostEntryResult {
    const existing = this.idempotencyState.get(params.idempotencyKey);
    if (existing?.status === "complete" && existing.entry) {
      return { status: "REPLAYED", httpStatus: 200, entry: existing.entry };
    }
    if (existing?.status === "in_flight" && !params.allowInFlightCommit) {
      return { status: "CONFLICT_IN_FLIGHT", httpStatus: 409 };
    }

    if (params.legs.length < 2) {
      throw new Error("Double-entry transaction requires at least 2 legs.");
    }

    // Validate composite (accountId, currencyCode), non-zero legs, and per-currency SUM == 0n
    const currencySums = new Map<string, bigint>();
    for (const leg of params.legs) {
      if (leg.amountMinor === 0n) {
        throw new Error(`Zero-amount leg rejected for account ${leg.accountId}`);
      }
      const acc = this.accounts.get(leg.accountId);
      if (!acc) {
        throw new Error(`Unknown ledger account: ${leg.accountId}`);
      }
      if (acc.currencyCode !== leg.currencyCode) {
        throw new Error(
          `Composite FK violation: account ${leg.accountId} holds ${acc.currencyCode}, attempted ${leg.currencyCode}`,
        );
      }
      currencySums.set(
        leg.currencyCode,
        (currencySums.get(leg.currencyCode) ?? 0n) + leg.amountMinor,
      );
    }

    for (const [ccy, sum] of currencySums.entries()) {
      if (sum !== 0n) {
        throw new Error(
          `Double-entry invariant violated for ${ccy}: SUM(amountMinor) = ${sum.toString()} !== 0`,
        );
      }
    }

    // Atomic commit
    this.seq += 1;
    const entry: JournalEntryRecord = {
      entryId: `je_${String(this.seq).padStart(8, "0")}`,
      idempotencyKey: params.idempotencyKey,
      effectiveAtMs: params.effectiveAtMs,
      recordedAtMs: this.clock.nowMs(),
      description: params.description,
      legs: params.legs.map((l) => ({ ...l })),
    };

    for (const leg of entry.legs) {
      this.balances.set(
        leg.accountId,
        (this.balances.get(leg.accountId) ?? 0n) + leg.amountMinor,
      );
    }

    this.entries.push(entry);
    this.idempotencyState.set(params.idempotencyKey, {
      status: "complete",
      entry,
    });

    return { status: "COMMITTED", httpStatus: 201, entry };
  }

  getBalanceMinor(accountId: string): bigint {
    return this.balances.get(accountId) ?? 0n;
  }

  getAllEntries(): JournalEntryRecord[] {
    return [...this.entries];
  }

  /**
   * Deribit 2-Step ITM Settlement (linear Apr 2026, inverse completed Aug 1, 2026):
   * Step 1 (08:00 UTC): ITM option physically converts into temporary strike-price future (0 cash flow).
   * Step 2 (08:00 UTC): Temporary future cash-settles at 30-min TWAP delivery price.
   * For Inverse Call: coin payout = qty * (delivery - strike) / delivery.
   * Example: 1 BTC Call K=100,000, delivery=125,000 => exactly 0.20000000 BTC.
   */
  recordDeribitTwoStepItmSettlement(params: {
    settlementId: string;
    effectiveAtMs: number;
    currency: "BTC" | "ETH" | "USDC";
    isInverse: boolean;
    optionType: "call" | "put";
    quantity: string;
    strikeUsd: string;
    deliveryTwapUsd: string;
    cashAccountId: string;
    realizedPnlAccountId: string;
    futureClearingAccountId: string;
    optionClearingAccountId: string;
  }): {
    step1Entry: JournalEntryRecord;
    step2Entry: JournalEntryRecord;
    payoutMajor: string;
    payoutMinor: bigint;
  } {
    const qty = new Decimal(params.quantity);
    const strike = new Decimal(params.strikeUsd);
    const delivery = new Decimal(params.deliveryTwapUsd);

    const intrinsicUsd =
      params.optionType === "call"
        ? Decimal.max(0, delivery.minus(strike))
        : Decimal.max(0, strike.minus(delivery));

    const payoutMajorDec = params.isInverse
      ? qty.mul(intrinsicUsd).div(delivery)
      : qty.mul(intrinsicUsd);
    const payoutMinor = majorToMinor(payoutMajorDec.toFixed(10));

    if (payoutMinor <= 0n) {
      throw new Error("Contract is not ITM at delivery TWAP.");
    }

    // Step 1: Zero-cash-flow exercise conversion (Option -> Temporary Strike Future)
    const notionalMinor = majorToMinor(
      params.isInverse ? qty.toFixed(10) : qty.mul(strike).toFixed(10),
    );
    const step1 = this.postEntry({
      idempotencyKey: `${params.settlementId}:step1_exercise_to_future`,
      effectiveAtMs: params.effectiveAtMs,
      description: `Deribit ITM Step 1: Option -> Strike Future @ ${params.strikeUsd}`,
      legs: [
        {
          accountId: params.futureClearingAccountId,
          currencyCode: params.currency,
          amountMinor: notionalMinor,
        },
        {
          accountId: params.optionClearingAccountId,
          currencyCode: params.currency,
          amountMinor: -notionalMinor,
        },
      ],
    });

    // Step 2: Cash settlement of temporary future at 30-min TWAP
    const step2 = this.postEntry({
      idempotencyKey: `${params.settlementId}:step2_future_cash_settle`,
      effectiveAtMs: params.effectiveAtMs,
      description: `Deribit ITM Step 2: Strike Future Cash-Settle @ TWAP ${params.deliveryTwapUsd}`,
      legs: [
        {
          accountId: params.cashAccountId,
          currencyCode: params.currency,
          amountMinor: payoutMinor,
        },
        {
          accountId: params.realizedPnlAccountId,
          currencyCode: params.currency,
          amountMinor: -payoutMinor,
        },
      ],
    });

    if (!step1.entry || !step2.entry) {
      throw new Error("Deribit 2-step settlement failed to commit.");
    }

    return {
      step1Entry: step1.entry,
      step2Entry: step2.entry,
      payoutMajor: minorToMajor(payoutMinor),
      payoutMinor,
    };
  }

  /**
   * Continuous Auto-Reconciliation Identity:
   *   ReconciliationFailure = [Balance(T1) - Balance(T0) - NetTransfers(T0,T1)] - TradingPnL(T0,T1)
   * Any deviation > 1 minor unit immediately sets haltedReduceOnly = true.
   */
  reconcileVenueBalance(params: {
    venue: string;
    currencyCode: string;
    balanceT0Minor: bigint;
    balanceT1Minor: bigint;
    netTransfersMinor: bigint;
    tradingPnlMinor: bigint;
  }): ReconciliationResult {
    const observedDelta =
      params.balanceT1Minor - params.balanceT0Minor - params.netTransfersMinor;
    const discrepancyMinor = observedDelta - params.tradingPnlMinor;
    const absDisc = discrepancyMinor < 0n ? -discrepancyMinor : discrepancyMinor;
    const balanced = absDisc <= 1n;

    if (!balanced) {
      this.haltedReduceOnly = true;
      this.haltReason = `Reconciliation failure on ${params.venue} (${params.currencyCode}): drift ${minorToMajor(discrepancyMinor)}`;
    }

    return {
      venue: params.venue,
      currencyCode: params.currencyCode,
      discrepancyMinor,
      discrepancyMajor: minorToMajor(discrepancyMinor),
      balanced,
      executionDirective: balanced ? "NORMAL" : "HALT_REDUCE_ONLY",
    };
  }
}
