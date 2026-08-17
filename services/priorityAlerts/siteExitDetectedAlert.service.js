import { dispatchWorkerNotification } from "../notifications/workerNotificationOrchestrator.service.js";

export function buildSiteExitDetectedEvent({ session, attendanceWindow, site, state, evaluation, incident = null }) {
  const incidentId = String(incident?._id || state?._id || session?._id || "");
  const sessionId = String(session?._id || "");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);
  return {
    contractVersion: 1,
    eventId: `site-exit-detected:${sessionId}:${incidentId}`,
    type: "SITE_EXIT_DETECTED",
    priority: "CRITICAL",
    occurredAt: evaluation?.confirmedOutsideAt || now,
    expiresAt,
    data: {
      incidentId, attendanceSessionId: sessionId, attendanceWindowId: String(attendanceWindow?._id || ""),
      siteId: String(site?._id || ""), siteName: site?.name || "Assigned work site", siteAddress: site?.address || "",
      siteLatitude: Number.isFinite(Number(site?.lat)) ? Number(site.lat) : null, siteLongitude: Number.isFinite(Number(site?.lng)) ? Number(site.lng) : null,
      allowedRadiusMeters: Number(site?.radiusM || 0) || null, measuredDistanceMeters: evaluation?.distanceMeters ?? null,
      locationAccuracyMeters: evaluation?.accuracyMeters ?? null, outsideSince: evaluation?.firstOutsideAt || state?.firstOutsideAt || null,
      confirmedAt: evaluation?.confirmedOutsideAt || state?.confirmedOutsideAt || now, consecutiveOutsideReadings: evaluation?.consecutiveOutsideReadings || 0,
      checkedInAt: session?.checkInAt || null, executionJobId: session?.executionJob?.executionJobId || null,
    },
    actions: [
      { key: "RETURN_TO_SITE", labelKey: "primaryCta", deepLink: "warkr://attendance/site-return" },
      { key: "OPEN_SITE_MAP", labelKey: "secondaryCta", deepLink: "warkr://attendance/site-map" },
      { key: "REQUEST_PERMISSION", label: "Request permission", deepLink: "warkr://attendance/site-exit-permission" },
      { key: "DISMISS", labelKey: "dismissCta" },
    ],
    metadata: { domain: "SITE_PRESENCE", detectionVersion: "SITE_EXIT_DETECTION_V1", incidentId, attendanceSessionId: sessionId },
  };
}

export async function dispatchSiteExitDetectedAlert({ io, workerId, session, attendanceWindow, site, state, evaluation, incident = null }) {
  return dispatchWorkerNotification({ io, workerId, event: buildSiteExitDetectedEvent({ session, attendanceWindow, site, state, evaluation, incident }), sendSocket: true, sendFcm: true });
}
