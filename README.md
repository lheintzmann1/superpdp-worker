# superpdp-worker

Background sync worker for the [SuperPDP](https://superpdp.tech) API.

Keeps a local SQLite mirror of all invoices and invoice events for a given company,
using SuperPDP's `starting_after_id` cursor strategy to guarantee exhaustive,
gap-free retrieval.

## How it works

SuperPDP is a **pull** API — there are no webhooks.  
The worker runs a sync cycle at a configurable interval (default 5 min):

```
GET /v1.beta/invoices?starting_after_id={max_invoice_id}   → upsert rows
GET /v1.beta/invoice_events?starting_after_id={max_event_id} → insert rows + update invoice status
```

Both loops page until `has_after = false`, then save the new cursors to the DB.

## Installation

```bash
npm install
# peer dep — your own checkout / local path / GitHub:
npm install github:lheintzmann1/superpdp-client
```

## Usage

### As a standalone daemon

```bash
cp .env.example .env
# fill in credentials
node bin/run.js
```

### Embedded in your app

```js
import { createClient } from "superpdp-client";
import { SuperPdpWorker } from "superpdp-worker";

const client = createClient({
  baseUrl:      process.env.SUPERPDP_ENDPOINT,
  clientId:     process.env.SUPERPDP_CLIENT_ID,
  clientSecret: process.env.SUPERPDP_CLIENT_SECRET,
});

const worker = new SuperPdpWorker({
  client,
  companyId:  Number(process.env.SUPERPDP_COMPANY_ID),
  dbPath:     "./data/superpdp.db",
  intervalMs: 5 * 60 * 1000,   // 5 minutes
});

// React to lifecycle changes
worker.on("event:new", ({ event, invoice }) => {
  myApp.notifyUser(invoice.external_id, event.status_code);
});

worker.on("invoice:terminal", ({ invoice, event }) => {
  myApp.markInvoiceDone(invoice.external_id, event.status_code);
});

await worker.start();

// Graceful shutdown
process.on("SIGTERM", () => worker.stop());
```

## Events

| Event | Payload | When |
| --- | --- | --- |
| `sync:start` | — | A cycle begins |
| `sync:done` | `{ maxInvoiceId, maxEventId, invoiceCount, eventCount, durationMs }` | Cycle complete |
| `sync:error` | `Error` (with `.phase = "invoices"│"events"`) | Non-fatal API error |
| `invoice:new` | `{ invoice }` | First time an invoice is seen |
| `event:new` | `{ event, invoice }` | A genuinely new lifecycle event |
| `invoice:terminal` | `{ invoice, event }` | Invoice reached a terminal status |

## Terminal statuses

| Code | Meaning |
| --- | --- |
| `fr:204` | Refusée (buyer refused) |
| `fr:209` | Rejetée (platform/technical rejection) |
| `fr:212` | Encaissée (fully collected) |

## Database schema

Three tables in the SQLite file:

- **`sync_cursors`** — one row per company; stores `max_invoice_id` and `max_event_id`
- **`invoices`** — mirror of SuperPDP invoices with key fields denormalised + full `raw_json`
- **`invoice_events`** — append-only mirror of all lifecycle events

## Querying the mirror from your app

```js
import { openDatabase } from "superpdp-worker";

const db = openDatabase("./data/superpdp.db");

// Pending invoices (not yet terminal)
const pending = db.listInvoices({ companyId: 7482, isTerminal: false });

// Full event history for one invoice
const events = db.getEventsForInvoice(54864);

// Raw invoice object (as stored by SuperPDP)
const inv = db.getInvoice(54864);
const parsed = JSON.parse(inv.raw_json);
```

## Environment variables

| Variable | Required | Default |
| --- | --- | --- |
| `SUPERPDP_CLIENT_ID` | ✅ | — |
| `SUPERPDP_CLIENT_SECRET` | ✅ | — |
| `SUPERPDP_COMPANY_ID` | ✅ | — |
| `SUPERPDP_ENDPOINT` | — | `https://api.superpdp.tech` |
| `SUPERPDP_DB_PATH` | — | `./superpdp.db` |
| `SUPERPDP_INTERVAL_MS` | — | `300000` (5 min) |
