import { WORKER_PRIORITY_ALERT_CONTRACT_VERSION, WORKER_PRIORITY_ALERT_PRIORITIES, WORKER_PRIORITY_ALERT_TYPES } from "../../constants/workerPriorityAlerts.js";

export const WORKER_SITE_EXIT_EVENT_TYPES = Object.freeze({
  WARNING: WORKER_PRIORITY_ALERT_TYPES.SITE_EXIT_WARNING,
  DETECTED: WORKER_PRIORITY_ALERT_TYPES.SITE_EXIT_DETECTED,
  ESCALATED: WORKER_PRIORITY_ALERT_TYPES.SITE_EXIT_ESCALATED,
  RETURNED: WORKER_PRIORITY_ALERT_TYPES.SITE_RETURNED,
  RESOLVED: WORKER_PRIORITY_ALERT_TYPES.SITE_EXIT_RESOLVED,
});

export const WORKER_SITE_EXIT_ACTIONS = Object.freeze({
  RETURN_TO_SITE: "RETURN_TO_SITE",
  OPEN_SITE_MAP: "OPEN_SITE_MAP",
  REQUEST_PERMISSION: "REQUEST_PERMISSION",
  OPEN_WARKR: "OPEN_WARKR",
  DISMISS: "DISMISS",
});

export function buildWorkerSiteExitEventId(type, attendanceSessionId, incidentId) {
  const prefix = {
    SITE_EXIT_WARNING: "site-exit-warning",
    SITE_EXIT_DETECTED: "site-exit-detected",
    SITE_EXIT_ESCALATED: "site-exit-escalated",
    SITE_RETURNED: "site-returned",
    SITE_EXIT_RESOLVED: "site-exit-resolved",
  }[String(type || "").toUpperCase()] || "site-exit";
  return `${prefix}:${String(attendanceSessionId || "unknown")}:${String(incidentId || "pending")}`;
}

export function buildWorkerSiteExitEvent({ type, workerId, attendanceSessionId, attendanceWindowId = null, siteId = null, incidentId = null, occurredAt = new Date(), expiresAt = null, data = {}, presentation = {}, actions = [], metadata = {} }) {
  const normalizedType = String(type || "").toUpperCase();
  if (!Object.values(WORKER_SITE_EXIT_EVENT_TYPES).includes(normalizedType)) throw new Error(`Unsupported site-exit event type: ${normalizedType}`);
  return {
    contractVersion: WORKER_PRIORITY_ALERT_CONTRACT_VERSION,
    eventId: buildWorkerSiteExitEventId(normalizedType, attendanceSessionId, incidentId),
    type: normalizedType,
    priority: normalizedType === WORKER_SITE_EXIT_EVENT_TYPES.ESCALATED ? WORKER_PRIORITY_ALERT_PRIORITIES.CRITICAL : WORKER_PRIORITY_ALERT_PRIORITIES.HIGH,
    occurredAt: new Date(occurredAt).toISOString(),
    expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    data: { workerId: String(workerId || ""), attendanceSessionId: String(attendanceSessionId || ""), attendanceWindowId: attendanceWindowId ? String(attendanceWindowId) : "", siteId: siteId ? String(siteId) : "", incidentId: incidentId ? String(incidentId) : "", ...data },
    presentation, actions,
    metadata: { domain: "WORKER_SITE_PRESENCE", incidentId: incidentId ? String(incidentId) : "", detectionAuthoritative: "BACKEND", ...metadata },
  };
}
