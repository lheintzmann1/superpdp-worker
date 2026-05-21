CREATE TABLE IF NOT EXISTS invoices (
  -- SuperPDP primary key (bigint stored as INTEGER — SQLite handles up to 2^63)
  id              INTEGER PRIMARY KEY,
  company_id      INTEGER NOT NULL,
  external_id     TEXT,

  -- Core invoice header fields (denormalised for easy querying)
  number          TEXT,
  issue_date      TEXT,
  payment_due_date TEXT,
  direction       TEXT CHECK(direction IN ('in','out')),
  buyer_name      TEXT,
  seller_name     TEXT,
  currency_code   TEXT DEFAULT 'EUR',
  amount_due      REAL,
  total_with_vat  REAL,
  total_without_vat REAL,

  -- Lifecycle
  current_status  TEXT,
  is_terminal     INTEGER NOT NULL DEFAULT 0,   -- 0=false, 1=true

  -- Full payload for anything not extracted above
  raw_json        TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
