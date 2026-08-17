export const WORKER_NOTIFICATION_CATEGORIES = Object.freeze({
  ATTENDANCE: "ATTENDANCE",
  WORK: "WORK",
  CHECKOUT: "CHECKOUT",
  SITE_SAFETY: "SITE_SAFETY",
  SYSTEM: "SYSTEM",
});

export const WORKER_NOTIFICATION_PRIORITIES = Object.freeze({
  LOW: "LOW",
  NORMAL: "NORMAL",
  HIGH: "HIGH",
  CRITICAL: "CRITICAL",
});

const TYPE_CONFIG = Object.freeze({
  ATTENDANCE_APPROVED: { category: WORKER_NOTIFICATION_CATEGORIES.ATTENDANCE, iconKey: "attendance-approved", accentKey: "success" },
  ATTENDANCE_REJECTED: { category: WORKER_NOTIFICATION_CATEGORIES.ATTENDANCE, iconKey: "attendance-rejected", accentKey: "danger" },
  CHECKIN_READINESS_DUE: { category: WORKER_NOTIFICATION_CATEGORIES.ATTENDANCE, iconKey: "checkin-readiness", accentKey: "info" },
  CHECKOUT_DUE: { category: WORKER_NOTIFICATION_CATEGORIES.CHECKOUT, iconKey: "checkout-due", accentKey: "warning" },
  CHECKOUT_OVERDUE: { category: WORKER_NOTIFICATION_CATEGORIES.CHECKOUT, iconKey: "checkout-overdue", accentKey: "danger" },
  WORKER_POOL_OFFER: { category: WORKER_NOTIFICATION_CATEGORIES.WORK, iconKey: "work-offer", accentKey: "opportunity" },
  WORKER_POOL_OFFER_ACCEPTED: { category: WORKER_NOTIFICATION_CATEGORIES.WORK, iconKey: "work-accepted", accentKey: "success" },
  SITE_EXIT_WARNING: { category: WORKER_NOTIFICATION_CATEGORIES.SITE_SAFETY, iconKey: "site-boundary-warning", accentKey: "warning" },
  SITE_EXIT_DETECTED: { category: WORKER_NOTIFICATION_CATEGORIES.SITE_SAFETY, iconKey: "site-exit-detected", accentKey: "danger" },
  SITE_EXIT_ESCALATED: { category: WORKER_NOTIFICATION_CATEGORIES.SITE_SAFETY, iconKey: "site-exit-escalated", accentKey: "critical" },
  SITE_RETURNED: { category: WORKER_NOTIFICATION_CATEGORIES.SITE_SAFETY, iconKey: "site-returned", accentKey: "success" },
  SITE_EXIT_RESOLVED: { category: WORKER_NOTIFICATION_CATEGORIES.SITE_SAFETY, iconKey: "site-exit-resolved", accentKey: "neutral" },
});

export function normalizeWorkerNotificationType(value) {
  return String(value || "GENERIC").trim().toUpperCase();
}

export function getWorkerNotificationTypeConfig(type) {
  const normalized = normalizeWorkerNotificationType(type);
  return {
    type: normalized,
    category: TYPE_CONFIG[normalized]?.category || WORKER_NOTIFICATION_CATEGORIES.SYSTEM,
    iconKey: TYPE_CONFIG[normalized]?.iconKey || "notification",
    accentKey: TYPE_CONFIG[normalized]?.accentKey || "neutral",
  };
}

function clean(value) { return String(value || "").trim(); }

export function deriveWorkerNotificationThreadKey(type, data = {}, metadata = {}) {
  const normalized = normalizeWorkerNotificationType(type);
  if (normalized.startsWith("ATTENDANCE_") || normalized === "CHECKIN_READINESS_DUE") {
    const requestId = clean(data.requestId || data.authorizationId);
    return requestId ? `ATTENDANCE:${requestId}` : `ATTENDANCE:${normalized}`;
  }
  if (normalized === "CHECKOUT_DUE" || normalized === "CHECKOUT_OVERDUE") {
    const sessionId = clean(data.attendanceSessionId || data.sessionId || data.attendanceWindowId);
    return sessionId ? `CHECKOUT:${sessionId}` : `CHECKOUT:${normalized}`;
  }
  if (normalized.startsWith("WORKER_POOL_")) {
    const offerId = clean(data.offerId || data.poolId || data.executionJobId);
    return offerId ? `WORK:${offerId}` : `WORK:${normalized}`;
  }
  if (normalized.startsWith("SITE_EXIT_") || normalized === "SITE_RETURNED") {
    const incidentId = clean(metadata.incidentId || data.incidentId);
    return incidentId ? `SITE_EXIT:${incidentId}` : `SITE_EXIT:${normalized}`;
  }
  return `SYSTEM:${normalized}`;
}

export function deriveWorkerNotificationTargetDateKey(data = {}) {
  return clean(data.approvedDateKey || data.requestedDateKey || data.targetDateKey || data.dateKey);
}
