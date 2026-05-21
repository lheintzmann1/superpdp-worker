SELECT * FROM invoices
WHERE  company_id  = @company_id
  AND  (@direction IS NULL OR direction = @direction)
  AND  (@is_terminal IS NULL OR is_terminal = @is_terminal)
ORDER BY id DESC
LIMIT  @limit OFFSET @offset;
