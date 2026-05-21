SELECT max_invoice_id, max_event_id, last_synced_at
FROM   sync_cursors
WHERE  company_id = ?;
