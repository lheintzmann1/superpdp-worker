INSERT INTO invoices (
  id, company_id, external_id, number, issue_date, payment_due_date,
  direction, buyer_name, seller_name, currency_code,
  amount_due, total_with_vat, total_without_vat,
  current_status, is_terminal, raw_json, created_at
) VALUES (
  @id, @company_id, @external_id, @number, @issue_date, @payment_due_date,
  @direction, @buyer_name, @seller_name, @currency_code,
  @amount_due, @total_with_vat, @total_without_vat,
  @current_status, @is_terminal, @raw_json, @created_at
)
ON CONFLICT(id) DO UPDATE SET
  external_id       = excluded.external_id,
  current_status    = excluded.current_status,
  is_terminal       = excluded.is_terminal,
  raw_json          = excluded.raw_json;
