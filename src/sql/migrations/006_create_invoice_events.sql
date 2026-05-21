CREATE TABLE IF NOT EXISTS invoice_events (
  id          INTEGER PRIMARY KEY,
  invoice_id  INTEGER NOT NULL REFERENCES invoices(id),
  status_code TEXT NOT NULL,
  status_text TEXT,
  details     TEXT,            -- JSON blob
  created_at  TEXT NOT NULL
);
