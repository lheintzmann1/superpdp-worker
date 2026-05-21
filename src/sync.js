/**
 * sync.js
 *
 * Contains the two atomic page-fetching loops:
 *   - syncInvoices  — mirrors GET /v1.beta/invoices
 *   - syncEvents    — mirrors GET /v1.beta/invoice_events
 *
 * Both use the `starting_after_id` cursor strategy documented by SuperPDP,
 * which guarantees exhaustive retrieval with no gaps even under concurrent writes.
 */

const PAGE_LIMIT = 100; // invoices per page (max 1000, keep low to stay responsive)

// ---------------------------------------------------------------------------
// Invoice sync
// ---------------------------------------------------------------------------

/**
 * Fetch all invoice pages whose id > startingAfterId and upsert them into the DB.
 *
 * @param {object} client       superpdp-client instance
 * @param {object} db           openDatabase() result
 * @param {number} companyId
 * @param {number} startingAfterId
 * @param {Function} onInvoice  Called for each new/updated invoice ({ invoice })
 * @returns {Promise<number>}   New max_invoice_id after the sync
 */
export const syncInvoices = async (client, db, companyId, startingAfterId, onInvoice) => {
  let maxId = startingAfterId;
  let afterId = startingAfterId;

  while (true) {
    const response = await client.list_invoices({
      starting_after_id: afterId > 0 ? afterId : undefined,
      limit: PAGE_LIMIT,
      // Ask for embedded events so we can derive current_status without an extra call
      "expand[]": "en_invoice",
    });

    const invoices = Array.isArray(response.data) ? response.data : [];

    db.transaction(() => {
      for (const invoice of invoices) {
        db.upsertInvoice(invoice, companyId);
        if (invoice.id > maxId) maxId = invoice.id;
        onInvoice?.({ invoice });
      }
    });

    afterId = maxId;

    if (!response.has_after) break;
  }

  return maxId;
};

// ---------------------------------------------------------------------------
// Invoice events sync
// ---------------------------------------------------------------------------

/**
 * Fetch all event pages whose id > startingAfterId and persist them.
 *
 * @param {object} client       superpdp-client instance
 * @param {object} db           openDatabase() result
 * @param {number} startingAfterId
 * @param {Function} onEvent    Called for each genuinely new event ({ event, isNew })
 * @returns {Promise<number>}   New max_event_id after the sync
 */
export const syncEvents = async (client, db, startingAfterId, onEvent) => {
  let maxId = startingAfterId;
  let afterId = startingAfterId;

  while (true) {
    const response = await client.list_invoice_events({
      starting_after_id: afterId > 0 ? afterId : undefined,
      limit: PAGE_LIMIT,
    });

    const events = Array.isArray(response.data) ? response.data : [];

    db.transaction(() => {
      for (const event of events) {
        const { isNew } = db.insertEvent(event);
        if (event.id > maxId) maxId = event.id;
        onEvent?.({ event, isNew });
      }
    });

    afterId = maxId;

    if (!response.has_after) break;
  }

  return maxId;
};

// ---------------------------------------------------------------------------
// Full sync cycle (invoices first, then events)
// ---------------------------------------------------------------------------

/**
 * Run one complete sync cycle: invoices → events → persist updated cursors.
 *
 * @param {object} options
 * @param {object} options.client       superpdp-client instance
 * @param {object} options.db           openDatabase() result
 * @param {number} options.companyId
 * @param {Function} [options.onInvoice]  ({ invoice }) => void
 * @param {Function} [options.onEvent]    ({ event, isNew }) => void
 * @param {Function} [options.onError]    (Error) => void
 * @returns {Promise<{ maxInvoiceId, maxEventId, invoiceCount, eventCount }>}
 */
export const runSyncCycle = async ({
  client,
  db,
  companyId,
  onInvoice,
  onEvent,
  onError,
}) => {
  const cursors = db.getCursors(companyId);

  let invoiceCount = 0;
  let eventCount = 0;

  const trackInvoice = (args) => {
    invoiceCount++;
    onInvoice?.(args);
  };

  const trackEvent = (args) => {
    eventCount++;
    onEvent?.(args);
  };

  let maxInvoiceId = cursors.max_invoice_id;
  let maxEventId = cursors.max_event_id;

  try {
    maxInvoiceId = await syncInvoices(
      client,
      db,
      companyId,
      cursors.max_invoice_id,
      trackInvoice,
    );
  } catch (err) {
    err.phase = "invoices";
    onError?.(err);
    // Do not abort — continue to events; a partial sync is still useful
  }

  try {
    maxEventId = await syncEvents(
      client,
      db,
      cursors.max_event_id,
      trackEvent,
    );
  } catch (err) {
    err.phase = "events";
    onError?.(err);
  }

  // Persist cursors only if at least one phase succeeded
  if (maxInvoiceId !== cursors.max_invoice_id || maxEventId !== cursors.max_event_id) {
    db.saveCursors(companyId, maxInvoiceId, maxEventId);
  }

  return { maxInvoiceId, maxEventId, invoiceCount, eventCount };
};