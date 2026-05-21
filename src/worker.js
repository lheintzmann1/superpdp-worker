import { EventEmitter } from "node:events";
import { openDatabase } from "./db.js";
import { runSyncCycle } from "./sync.js";

/**
 * SuperPdpWorker
 *
 * A self-contained background worker that:
 *   1. Opens (or creates) a local SQLite database.
 *   2. Runs a sync cycle immediately on start().
 *   3. Re-runs at a configurable interval.
 *   4. Emits typed events so the host application can react without polling.
 *
 * Events emitted:
 *   "sync:start"    ()                            — a cycle is beginning
 *   "sync:done"     ({ maxInvoiceId, maxEventId, invoiceCount, eventCount, durationMs })
 *   "sync:error"    (Error)                       — non-fatal error in one phase
 *   "invoice:new"   ({ invoice })                 — a brand-new invoice was seen
 *   "event:new"     ({ event, invoice })          — a new lifecycle event (isNew=true)
 *   "invoice:terminal" ({ invoice, event })       — invoice reached a terminal status
 *
 * Usage:
 *   const worker = new SuperPdpWorker({ client, companyId, dbPath });
 *   worker.on("event:new", ({ event, invoice }) => { ... });
 *   await worker.start();
 *   // later...
 *   await worker.stop();
 */
export class SuperPdpWorker extends EventEmitter {
  /**
   * @param {object} options
   * @param {object}  options.client        superpdp-client instance (createClient())
   * @param {number}  options.companyId     The SuperPDP company_id for this token
   * @param {string}  [options.dbPath]      Path to the SQLite file (default: ./superpdp.db)
   * @param {number}  [options.intervalMs]  Polling interval in ms (default: 5 minutes)
   * @param {object}  [options.logger]      Object with .info() / .warn() / .error() (default: console)
   */
  constructor({
    client,
    companyId,
    dbPath = "./superpdp.db",
    intervalMs = 5 * 60 * 1000,
    logger = console,
  } = {}) {
    super();

    if (!client) throw new Error("client is required");
    if (!companyId) throw new Error("companyId is required");

    this._client = client;
    this._companyId = companyId;
    this._dbPath = dbPath;
    this._intervalMs = intervalMs;
    this._logger = logger;

    this._db = null;
    this._timer = null;
    this._running = false;
    this._syncing = false;
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /**
   * Open the database, run an initial sync, then start the polling interval.
   */
  async start() {
    if (this._running) return;
    this._running = true;

    this._db = openDatabase(this._dbPath);
    this._logger.info(`[superpdp-worker] DB opened at ${this._dbPath}`);

    await this._tick();

    this._timer = setInterval(() => this._tick(), this._intervalMs);
    this._logger.info(
      `[superpdp-worker] Polling every ${this._intervalMs / 1000}s`
    );
  }

  /**
   * Stop the interval and close the database cleanly.
   * Safe to call multiple times.
   */
  async stop() {
    if (!this._running) return;
    this._running = false;

    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }

    // If a sync is in-flight, wait for it to finish before closing the DB
    await this._waitForSync();

    this._db?.close();
    this._db = null;
    this._logger.info("[superpdp-worker] Stopped.");
  }

  /**
   * Trigger a sync cycle immediately (outside the regular interval).
   * Returns the same stats object as a normal cycle.
   */
  async syncNow() {
    return this._tick();
  }

  // ---------------------------------------------------------------------------
  // Internal
  // ---------------------------------------------------------------------------

  async _tick() {
    // Prevent overlapping syncs (e.g. if the API is slow and the interval fires again)
    if (this._syncing) {
      this._logger.warn("[superpdp-worker] Previous sync still running, skipping tick.");
      return;
    }
    this._syncing = true;
    const started = Date.now();

    this.emit("sync:start");

    // Keep a local cache of invoice ids we saw as new this cycle — to avoid
    // a DB lookup on every event just to fire "invoice:new" at the right moment.
    const newInvoiceIds = new Set();

    try {
      const stats = await runSyncCycle({
        client: this._client,
        db: this._db,
        companyId: this._companyId,

        onInvoice: ({ invoice }) => {
          newInvoiceIds.add(invoice.id);
          this.emit("invoice:new", { invoice });
        },

        onEvent: ({ event, isNew }) => {
          if (!isNew) return;

          // Re-read the invoice from DB to get its latest state
          const invoice = this._db.getInvoice(event.invoice_id);

          this.emit("event:new", { event, invoice });

          if (invoice?.is_terminal) {
            this.emit("invoice:terminal", { invoice, event });
          }
        },

        onError: (err) => {
          this._logger.error(
            `[superpdp-worker] Sync error (phase: ${err.phase}): ${err.message}`
          );
          this.emit("sync:error", err);
        },
      });

      const durationMs = Date.now() - started;
      const summary = { ...stats, durationMs };

      this._logger.info(
        `[superpdp-worker] Sync done in ${durationMs}ms — ` +
        `${stats.invoiceCount} invoices, ${stats.eventCount} events`
      );

      this.emit("sync:done", summary);
      return summary;
    } finally {
      this._syncing = false;
    }
  }

  _waitForSync(pollMs = 50, timeoutMs = 30_000) {
    if (!this._syncing) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const deadline = Date.now() + timeoutMs;
      const iv = setInterval(() => {
        if (!this._syncing) {
          clearInterval(iv);
          resolve();
        } else if (Date.now() > deadline) {
          clearInterval(iv);
          reject(new Error("Timed out waiting for sync to finish"));
        }
      }, pollMs);
    });
  }
}