INSERT INTO sync_cursors (company_id, max_invoice_id, max_event_id, last_synced_at)
VALUES (@company_id, @max_invoice_id, @max_event_id, @last_synced_at)
ON CONFLICT(company_id) DO UPDATE SET
  max_invoice_id = excluded.max_invoice_id,
  max_event_id   = excluded.max_event_id,
  last_synced_at = excluded.last_synced_at;
