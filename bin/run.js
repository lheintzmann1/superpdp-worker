#!/usr/bin/env node
/**
 * bin/run.js
 *
 * Standalone runner.  Start with:
 *   npx superpdp-worker
 *   # or, after npm link / npm install -g:
 *   superpdp-worker
 *
 * Required env vars (via .env or shell):
 *   SUPERPDP_CLIENT_ID
 *   SUPERPDP_CLIENT_SECRET
 *   SUPERPDP_COMPANY_ID
 *
 * Optional:
 *   SUPERPDP_ENDPOINT      (default: https://api.superpdp.tech)
 *   SUPERPDP_DB_PATH       (default: ./superpdp.db)
 *   SUPERPDP_INTERVAL_MS   (default: 300000 — 5 minutes)
 */

import "dotenv/config";
import { createClient } from "superpdp-client";
import { SuperPdpWorker } from "../src/index.js";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const {
  SUPERPDP_ENDPOINT = "https://api.superpdp.tech",
  SUPERPDP_CLIENT_ID,
  SUPERPDP_CLIENT_SECRET,
  SUPERPDP_COMPANY_ID,
  SUPERPDP_DB_PATH = "./superpdp.db",
  SUPERPDP_INTERVAL_MS = "300000",
} = process.env;

if (!SUPERPDP_CLIENT_ID || !SUPERPDP_CLIENT_SECRET) {
  console.error(
    "[superpdp-worker] SUPERPDP_CLIENT_ID and SUPERPDP_CLIENT_SECRET are required."
  );
  process.exit(1);
}

if (!SUPERPDP_COMPANY_ID) {
  console.error("[superpdp-worker] SUPERPDP_COMPANY_ID is required.");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
const client = createClient({
  baseUrl: SUPERPDP_ENDPOINT,
  clientId: SUPERPDP_CLIENT_ID,
  clientSecret: SUPERPDP_CLIENT_SECRET,
});

const worker = new SuperPdpWorker({
  client,
  companyId: Number(SUPERPDP_COMPANY_ID),
  dbPath: SUPERPDP_DB_PATH,
  intervalMs: Number(SUPERPDP_INTERVAL_MS),
});

// ---------------------------------------------------------------------------
// Event logging
// (Replace / extend these handlers in your own integration)
// ---------------------------------------------------------------------------

worker.on("sync:start", () => {
  console.log(`[${new Date().toISOString()}] Sync starting…`);
});

worker.on("sync:done", ({ invoiceCount, eventCount, durationMs }) => {
  console.log(
    `[${new Date().toISOString()}] Sync done — ` +
    `${invoiceCount} invoices, ${eventCount} events (${durationMs}ms)`
  );
});

worker.on("sync:error", (err) => {
  console.error(`[${new Date().toISOString()}] Sync error (${err.phase}): ${err.message}`);
});

worker.on("invoice:new", ({ invoice }) => {
  console.log(`New invoice #${invoice.id}  ${invoice.number ?? ""}  ${invoice.direction}`);
});

worker.on("event:new", ({ event, invoice }) => {
  console.log(
    `Event on invoice #${event.invoice_id}` +
    `${event.status_code}  "${event.status_text ?? ""}"`
  );
});

worker.on("invoice:terminal", ({ invoice, event }) => {
  console.log(`Invoice #${invoice.id} reached terminal status: ${event.status_code}`);
});

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

const shutdown = async (signal) => {
  console.log(`\n[superpdp-worker] ${signal} received — shutting down…`);
  await worker.stop();
  process.exit(0);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
worker.start().catch((err) => {
  console.error("[superpdp-worker] Fatal error:", err);
  process.exit(1);
});