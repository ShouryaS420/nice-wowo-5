import {
  WORKER_PRIORITY_ALERT_CONTRACT_VERSION,
  WORKER_PRIORITY_ALERT_PRIORITIES,
} from "../../constants/workerPriorityAlerts.js";

function cleanString(value) {
  return value === null || value === undefined ? "" : String(value).trim();
}

function normalizeDate(value, fallback = null) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

export function normalizeWorkerPriorityAlert(event = {}) {
  const eventId = cleanString(event.eventId);
  const type = cleanString(event.type).toUpperCase();
  const priority = cleanString(event.priority || "NORMAL").toUpperCase();

  if (!eventId || !type) {
    const error = new Error("Worker priority alert requires eventId and type");
    error.code = "INVALID_WORKER_PRIORITY_ALERT";
    throw error;
  }

  const validPriorities = Object.values(WORKER_PRIORITY_ALERT_PRIORITIES);
  const occurredAt = normalizeDate(event.occurredAt, new Date().toISOString());
  const expiresAt = normalizeDate(event.expiresAt, null);

  return {
    contractVersion:
      Number(event.contractVersion) || WORKER_PRIORITY_ALERT_CONTRACT_VERSION,
    eventId,
    persistedEventId: cleanString(event.persistedEventId || eventId),
    type,
    priority: validPriorities.includes(priority) ? priority : "NORMAL",
    occurredAt,
    expiresAt,
    data: event.data && typeof event.data === "object" ? event.data : {},
    presentation:
      event.presentation && typeof event.presentation === "object"
        ? event.presentation
        : {},
    attendanceWindow:
      event.attendanceWindow && typeof event.attendanceWindow === "object"
        ? event.attendanceWindow
        : null,
    actions: Array.isArray(event.actions) ? event.actions : [],
    metadata:
      event.metadata && typeof event.metadata === "object"
        ? event.metadata
        : {},
  };
}

export function buildWorkerPriorityAlertPayload(input = {}) {
  return normalizeWorkerPriorityAlert(input);
}
