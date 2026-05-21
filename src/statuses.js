import apiStatuses from "./statuses/api.json" assert { type: "json" };
import frStatuses from "./statuses/fr.json" assert { type: "json" };
import ppfStatuses from "./statuses/ppf.json" assert { type: "json" };

/**
 * Status codes that indicate a lifecycle is complete.
 * Once an invoice reaches one of these, no further lifecycle events will arrive.
 */
export const TERMINAL_STATUS_CODES = new Set([
  "fr:209", // Completed
  "fr:210", // Refused
  "fr:212", // Payment received
  "fr:213", // Rejected
  "fr:501", // Inadmissible
]);

/**
 * Human-readable labels for every known status code.
 */
export const STATUS_BY_TYPE = {
  api: apiStatuses,
  fr: frStatuses,
  ppf: ppfStatuses,
};

export const STATUS_LABELS = {
  ...apiStatuses,
  ...frStatuses,
  ...ppfStatuses,
};

export const STATUS_CODES = Object.freeze(Object.keys(STATUS_LABELS));

export const isTerminal = (statusCode) => TERMINAL_STATUS_CODES.has(statusCode);