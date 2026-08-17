import { dispatchWorkerNotification } from "../notifications/workerNotificationOrchestrator.service.js";

function commonData(incident) {
  return {
    incidentId: String(incident?._id || ""),
    attendanceSessionId: String(incident?.attendanceSessionId || ""),
    attendanceWindowId: String(incident?.attendanceWindowId || ""),
    siteId: String(incident?.siteId || ""),
    siteName: incident?.siteSnapshot?.name || "Assigned work site",
    siteAddress: incident?.siteSnapshot?.address || "",
    siteLatitude: incident?.siteSnapshot?.latitude ?? null,
    siteLongitude: incident?.siteSnapshot?.longitude ?? null,
    measuredDistanceMeters: incident?.latestDistanceMeters ?? null,
    firstOutsideAt: incident?.firstOutsideAt || null,
    confirmedAt: incident?.confirmedAt || null,
    returnedAt: incident?.returnedAt || null,
    escalationLevel: Number(incident?.escalation?.level || 0),
    escalationAlertCount: Number(incident?.escalation?.alertCount || 0),
    permissionStatus: incident?.permission?.status || "NONE",
    permissionValidUntil: incident?.permission?.validUntil || null,
  };
}

export function buildSiteExitEscalatedEvent(incident, now = new Date()) {
  const level = Math.max(1, Number(incident?.escalation?.level || 1));
  return {
    contractVersion: 1,
    eventId: `site-exit-escalated:${incident._id}:level-${level}`,
    type: "SITE_EXIT_ESCALATED",
    priority: "CRITICAL",
    occurredAt: now,
    expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
    data: commonData(incident),
    actions: [
      { key: "RETURN_TO_SITE", labelKey: "primaryCta", deepLink: "warkr://attendance/site-return" },
      { key: "OPEN_SITE_MAP", labelKey: "secondaryCta", deepLink: "warkr://attendance/site-map" },
      { key: "REQUEST_PERMISSION", label: "Request permission", deepLink: "warkr://attendance/site-exit-permission" },
      { key: "DISMISS", labelKey: "dismissCta" },
    ],
    metadata: { domain: "SITE_PRESENCE", incidentId: String(incident._id), escalationLevel: level },
  };
}

export function buildSiteReturnedEvent(incident, now = new Date()) {
  return {
    contractVersion: 1,
    eventId: `site-returned:${incident.attendanceSessionId}:${incident._id}`,
    type: "SITE_RETURNED",
    priority: "HIGH",
    occurredAt: incident.returnedAt || now,
    expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
    data: commonData(incident),
    actions: [
      { key: "OPEN_WARKR", labelKey: "primaryCta", deepLink: "warkr://home" },
      { key: "DISMISS", labelKey: "dismissCta" },
    ],
    metadata: { domain: "SITE_PRESENCE", incidentId: String(incident._id), resolution: "SITE_RETURNED" },
  };
}

export function buildSiteExitResolvedEvent(incident, now = new Date()) {
  return {
    contractVersion: 1,
    eventId: `site-exit-resolved:${incident.attendanceSessionId}:${incident._id}`,
    type: "SITE_EXIT_RESOLVED",
    priority: "NORMAL",
    occurredAt: incident.resolvedAt || now,
    expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
    data: { ...commonData(incident), resolutionType: incident.resolutionType || "SUPERVISOR_RESOLVED", resolvedAt: incident.resolvedAt || now },
    actions: [
      { key: "OPEN_WARKR", labelKey: "primaryCta", deepLink: "warkr://home" },
      { key: "DISMISS", labelKey: "dismissCta" },
    ],
    metadata: { domain: "SITE_PRESENCE", incidentId: String(incident._id), resolution: incident.resolutionType || "SUPERVISOR_RESOLVED" },
  };
}

export async function dispatchSiteExitEscalatedAlert({ io, incident }) {
  return dispatchWorkerNotification({ io, workerId: incident.workerId, event: buildSiteExitEscalatedEvent(incident), sendSocket: true, sendFcm: true });
}

export async function dispatchSiteReturnedAlert({ io, incident }) {
  return dispatchWorkerNotification({ io, workerId: incident.workerId, event: buildSiteReturnedEvent(incident), sendSocket: true, sendFcm: true });
}

export async function dispatchSiteExitResolvedAlert({ io, incident }) {
  return dispatchWorkerNotification({ io, workerId: incident.workerId, event: buildSiteExitResolvedEvent(incident), sendSocket: true, sendFcm: true });
}
