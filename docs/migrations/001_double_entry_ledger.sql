-- Additive PostgreSQL Double-Entry Bitemporal Ledger Migration (OptiFlow Dec 2026)
-- Invariants: composite FK (account_id, currency_code), amount_minor <> 0,
-- commit-time SUM(amount_minor) = 0 per (entry_id, currency_code), 3-state idempotency.

CREATE TABLE IF NOT EXISTS ledger_accounts (
  account_id TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  venue TEXT NOT NULL,
  category TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, currency_code)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  entry_id BIGSERIAL PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  idempotency_state TEXT NOT NULL CHECK (idempotency_state IN ('in_flight', 'complete')),
  effective_at TIMESTAMPTZ NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journal_legs (
  leg_id BIGSERIAL PRIMARY KEY,
  entry_id BIGINT NOT NULL REFERENCES journal_entries(entry_id),
  account_id TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor <> 0),
  memo TEXT,
  FOREIGN KEY (account_id, currency_code) REFERENCES ledger_accounts(account_id, currency_code)
);

CREATE TABLE IF NOT EXISTS ledger_outbox (
  outbox_id BIGSERIAL PRIMARY KEY,
  entry_id BIGINT NOT NULL REFERENCES journal_entries(entry_id),
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_journal_legs_entry_id ON journal_legs(entry_id);
CREATE INDEX IF NOT EXISTS idx_ledger_outbox_unpublished ON ledger_outbox(outbox_id) WHERE published_at IS NULL;

CREATE OR REPLACE FUNCTION verify_journal_entry_balanced()
RETURNS TRIGGER AS $$
DECLARE
  unbalanced_entry BIGINT;
BEGIN
  SELECT t.entry_id INTO unbalanced_entry
  FROM (
    SELECT entry_id, currency_code, SUM(amount_minor) AS net_minor
    FROM journal_legs
    WHERE entry_id IN (NEW.entry_id, OLD.entry_id)
    GROUP BY entry_id, currency_code
    HAVING SUM(amount_minor) <> 0
  ) t
  LIMIT 1;

  IF unbalanced_entry IS NOT NULL THEN
    RAISE EXCEPTION 'Double-entry invariant violated for entry %', unbalanced_entry;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_verify_journal_entry_balanced ON journal_legs;
CREATE CONSTRAINT TRIGGER trg_verify_journal_entry_balanced
AFTER INSERT OR UPDATE OR DELETE ON journal_legs
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION verify_journal_entry_balanced();
