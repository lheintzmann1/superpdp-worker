UPDATE invoices
SET    current_status = @status_code,
       is_terminal    = @is_terminal
WHERE  id = @invoice_id;
