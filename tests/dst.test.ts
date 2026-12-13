import test from "node:test";
import assert from "node:assert/strict";
import { runDeterministicChaosTrial } from "@/packages/execution-engine";

test("DST Chaos Suite: 500 seeded deterministic fault-injection trials pass 100%", () => {
  const RUNS = 500;
  let passedCount = 0;

  for (let seed = 1; seed <= RUNS; seed++) {
    const res = runDeterministicChaosTrial(seed);
    assert.equal(res.sequenceGapHandled, true, `Seed ${seed}: L2 WS sequence gap not handled`);
    assert.equal(res.idempotencyConflict409, true, `Seed ${seed}: 3-state idempotency 409 failed`);
    assert.equal(res.timeoutReconciledNoDuplicate, true, `Seed ${seed}: timeout UNKNOWN caused duplicate`);
    assert.equal(res.cancelVsFillNoDoublePosition, true, `Seed ${seed}: cancel-vs-fill doubled position`);
    assert.equal(res.phantomFillRollbackProtected, true, `Seed ${seed}: Polymarket phantom fill unprotected`);
    assert.equal(res.deribitTwoStepSettlementExact, true, `Seed ${seed}: Deribit 2-step ITM settlement drift`);
    assert.equal(res.ledgerBalanced, true, `Seed ${seed}: Ledger reconciliation mismatch`);
    assert.equal(res.passed, true, `Seed ${seed} failed`);
    passedCount += 1;
  }

  assert.equal(passedCount, RUNS);

  // Reproducibility check: identical seed produces byte-identical outcome
  const a = runDeterministicChaosTrial(4242);
  const b = runDeterministicChaosTrial(4242);
  assert.deepEqual(a, b);
});
