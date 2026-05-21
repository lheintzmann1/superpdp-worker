INSERT OR IGNORE INTO invoice_events
  (id, invoice_id, status_code, status_text, details, created_at)
VALUES
  (@id, @invoice_id, @status_code, @status_text, @details, @created_at);
