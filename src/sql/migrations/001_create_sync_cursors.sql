CREATE TABLE IF NOT EXISTS sync_cursors (
  company_id    INTEGER PRIMARY KEY,
  max_invoice_id  INTEGER NOT NULL DEFAULT 0,
  max_event_id    INTEGER NOT NULL DEFAULT 0,
  last_synced_at  TEXT
);
