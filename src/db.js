import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isTerminal } from "./statuses.js";

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const loadSql = (relativePath) =>
  fs.readFileSync(path.join(__dirname, relativePath), "utf8");

const MIGRATIONS = [
  loadSql("sql/migrations/001_create_sync_cursors.sql"),
  loadSql("sql/migrations/002_create_invoices.sql"),
  loadSql("sql/migrations/003_index_invoices_company.sql"),
  loadSql("sql/migrations/004_index_invoices_status.sql"),
  loadSql("sql/migrations/005_index_invoices_terminal.sql"),
  loadSql("sql/migrations/006_create_invoice_events.sql"),
  loadSql("sql/migrations/007_index_events_invoice.sql"),
];

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Opens (or creates) the SQLite database at `dbPath`, runs migrations,
 * and returns a small query API used by the worker.
 *
 * @param {string} dbPath  Path to the .db file, e.g. "./data/superpdp.db"
 * @returns {object}
 */
export const openDatabase = (dbPath) => {
  const db = Database(dbPath);

  // WAL mode: better concurrent read performance
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  // Run every migration statement (all use CREATE … IF NOT EXISTS / CREATE INDEX IF NOT EXISTS)
  for (const sql of MIGRATIONS) {
    db.exec(sql);
  }

  // -------------------------------------------------------------------------
  // Prepared statements
  // -------------------------------------------------------------------------

  const stmts = {
    getCursors: db.prepare(loadSql("sql/statements/get_cursors.sql")),
    upsertCursors: db.prepare(loadSql("sql/statements/upsert_cursors.sql")),
    upsertInvoice: db.prepare(loadSql("sql/statements/upsert_invoice.sql")),
    updateInvoiceStatus: db.prepare(
      loadSql("sql/statements/update_invoice_status.sql")
    ),
    insertEvent: db.prepare(loadSql("sql/statements/insert_event.sql")),
    getInvoice: db.prepare(loadSql("sql/statements/get_invoice.sql")),
    listInvoices: db.prepare(loadSql("sql/statements/list_invoices.sql")),
    getEventsForInvoice: db.prepare(
      loadSql("sql/statements/get_events_for_invoice.sql")
    ),
  };

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Return the sync cursors for a company (or sensible defaults if first run).
   */
  const getCursors = (companyId) => {
    const row = stmts.getCursors.get(companyId);
    return row ?? { max_invoice_id: 0, max_event_id: 0, last_synced_at: null };
  };

  /**
   * Persist updated cursors after a successful sync cycle.
   */
  const saveCursors = (companyId, maxInvoiceId, maxEventId) => {
    stmts.upsertCursors.run({
      company_id: companyId,
      max_invoice_id: maxInvoiceId,
      max_event_id: maxEventId,
      last_synced_at: new Date().toISOString(),
    });
  };

  /**
   * Upsert an invoice returned from the API.
   * Extracts the most useful fields; stores the full payload in raw_json.
   *
   * @param {object} invoice  Raw invoice object from SuperPDP
   * @param {number} companyId
   */
  const upsertInvoice = (invoice, companyId) => {
    const inv = invoice.en_invoice ?? {};
    const totals = inv.totals ?? {};

    // Derive current status from the last event in the embedded events array
    const events = Array.isArray(invoice.events) ? invoice.events : [];
    const lastEvent = events[events.length - 1];
    const currentStatus = lastEvent?.status_code ?? null;

    stmts.upsertInvoice.run({
      id: invoice.id,
      company_id: companyId,
      external_id: invoice.external_id ?? null,
      number: inv.number ?? null,
      issue_date: inv.issue_date ?? null,
      payment_due_date: inv.payment_due_date ?? null,
      direction: invoice.direction ?? null,
      buyer_name: inv.buyer?.name ?? null,
      seller_name: inv.seller?.name ?? null,
      currency_code: inv.currency_code ?? "EUR",
      amount_due: totals.amount_due_for_payment
        ? parseFloat(totals.amount_due_for_payment)
        : null,
      total_with_vat: totals.total_with_vat
        ? parseFloat(totals.total_with_vat)
        : null,
      total_without_vat: totals.total_without_vat
        ? parseFloat(totals.total_without_vat)
        : null,
      current_status: currentStatus,
      is_terminal: currentStatus && isTerminal(currentStatus) ? 1 : 0,
      raw_json: JSON.stringify(invoice),
      created_at: invoice.created_at,
    });
  };

  /**
   * Insert a new invoice_event and update its parent invoice's status.
   *
   * @param {object} event  Raw invoice_event object from SuperPDP
   * @returns {{ isNew: boolean }}  Whether this event was actually new
   */
  const insertEvent = (event) => {
    const result = stmts.insertEvent.run({
      id: event.id,
      invoice_id: event.invoice_id,
      status_code: event.status_code,
      status_text: event.status_text ?? null,
      details: event.details ? JSON.stringify(event.details) : null,
      created_at: event.created_at,
    });

    const isNew = result.changes > 0;

    if (isNew) {
      stmts.updateInvoiceStatus.run({
        invoice_id: event.invoice_id,
        status_code: event.status_code,
        is_terminal: isTerminal(event.status_code) ? 1 : 0,
      });
    }

    return { isNew };
  };

  /**
   * Wrap multiple writes in a single SQLite transaction (faster bulk inserts).
   *
   * @param {Function} fn  Callback that receives no arguments; its return value is forwarded.
   */
  const transaction = (fn) => db.transaction(fn)();

  // Convenience read helpers (optional — useful for the host app to query the mirror)
  const getInvoice = (id) => stmts.getInvoice.get(id) ?? null;

  const listInvoices = ({ companyId, direction = null, isTerminal = null, limit = 100, offset = 0 } = {}) =>
    stmts.listInvoices.all({
      company_id: companyId,
      direction,
      is_terminal: isTerminal === null ? null : isTerminal ? 1 : 0,
      limit,
      offset,
    });

  const getEventsForInvoice = (invoiceId) =>
    stmts.getEventsForInvoice.all(invoiceId);

  const close = () => db.close();

  return {
    getCursors,
    saveCursors,
    upsertInvoice,
    insertEvent,
    transaction,
    getInvoice,
    listInvoices,
    getEventsForInvoice,
    close,
    /** Underlying better-sqlite3 instance (escape hatch for custom queries). */
    raw: db,
  };
};