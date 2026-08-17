import mongoose from "mongoose";
import WorkerAppEvent from "../../models/WorkerAppEvent.js";
import WorkerAttendanceWindow from "../../models/WorkerAttendanceWindow.js";
import { requestSiteExitPermissionForWorker } from "../sitePresence/workerSiteExitIncident.service.js";

export const WORKER_ALERT_ACTIONS = Object.freeze({
  OPEN_WARKR: "OPEN_WARKR",
  VIEW_JOB: "VIEW_JOB",
  IM_READY: "IM_READY",
  CHECK_IN: "CHECK_IN",
  CHECK_OUT_NOW: "CHECK_OUT_NOW",
  VIEW_WORK: "VIEW_WORK",
  REMIND_LATER: "REMIND_LATER",
  DISMISS: "DISMISS",
  RETURN_TO_SITE: "RETURN_TO_SITE",
  OPEN_SITE_MAP: "OPEN_SITE_MAP",
  REQUEST_PERMISSION: "REQUEST_PERMISSION",
  SNOOZE_10_MIN: "SNOOZE_10_MIN",
});

const ACTIONS_BY_TYPE = Object.freeze({
  ATTENDANCE_APPROVED: ["OPEN_WARKR", "CHECK_IN", "DISMISS"],
  CHECKIN_READINESS_DUE: ["VIEW_JOB", "IM_READY", "CHECK_IN", "SNOOZE_10_MIN", "DISMISS"],
  CHECKOUT_DUE: ["CHECK_OUT_NOW", "VIEW_WORK", "REMIND_LATER", "DISMISS"],
  CHECKOUT_OVERDUE: ["CHECK_OUT_NOW", "VIEW_WORK", "REMIND_LATER", "DISMISS"],
  SITE_EXIT_DETECTED: ["RETURN_TO_SITE", "OPEN_SITE_MAP", "REQUEST_PERMISSION", "DISMISS"],
  SITE_EXIT_ESCALATED: ["RETURN_TO_SITE", "OPEN_SITE_MAP", "REQUEST_PERMISSION", "DISMISS"],
  SITE_RETURNED: ["OPEN_WARKR", "DISMISS"],
  SITE_EXIT_RESOLVED: ["OPEN_WARKR", "DISMISS"],
});

function asId(value) {
  return mongoose.Types.ObjectId.isValid(value) ? new mongoose.Types.ObjectId(value) : null;
}

export function resolveAlertDeepLink(event) {
  const data = event?.payload?.data || event?.payload?.attendanceWindow?.data || {};
  const source = String(data.attendanceSource || "").toUpperCase();
  const executionJobId = String(data.executionJobId || "").trim();
  const actionKey = String(event?.actionKey || "").toUpperCase();
  if (["RETURN_TO_SITE", "OPEN_SITE_MAP"].includes(actionKey)) {
    return { route: "AppTabsNavigator", params: { screen: "Home", priorityAction: actionKey, siteId: data.siteId || "", latitude: data.siteLatitude || null, longitude: data.siteLongitude || null }, source: "SITE_EXIT" };
  }
  if (actionKey === "REQUEST_PERMISSION") {
    return { route: "AppTabsNavigator", params: { screen: "Home", priorityAction: actionKey, incidentId: data.incidentId || "" }, source: "SITE_EXIT" };
  }
  if (["VIEW_JOB", "VIEW_WORK"].includes(actionKey) && executionJobId) {
    return { route: "AvailableJobDetails", params: { executionJobId }, source };
  }
  return { route: "AppTabsNavigator", params: { screen: "Home", priorityAction: actionKey }, source };
}

export async function executeWorkerPriorityAlertAction({ workerId, eventId, actionKey, actionId, snoozeMinutes }) {
  const normalizedAction = String(actionKey || "").trim().toUpperCase();
  const normalizedActionId = String(actionId || `${eventId}:${normalizedAction}`).trim();
  const event = await WorkerAppEvent.findOne({ workerId, eventId });
  if (!event) return { error: "NOT_FOUND" };
  if (event.expiresAt && event.expiresAt <= new Date()) return { error: "EXPIRED", event };
  const allowed = ACTIONS_BY_TYPE[event.type] || [];
  if (!allowed.includes(normalizedAction)) return { error: "INVALID_ACTION", event };
  if (event.actionHistory?.some((item) => item.actionId === normalizedActionId)) {
    return { event, idempotent: true, deepLink: resolveAlertDeepLink({ ...event.toObject(), actionKey: normalizedAction }) };
  }

  const now = new Date();
  const entry = { actionId: normalizedActionId, actionKey: normalizedAction, at: now, source: "WORKER_APP", status: "COMPLETED" };
  event.actionHistory = Array.isArray(event.actionHistory) ? event.actionHistory : [];
  event.status = normalizedAction === "DISMISS" ? "DISMISSED" : "ACTIONED";
  event.actionKey = normalizedAction;
  if (normalizedAction === "DISMISS") event.dismissedAt = now;
  else event.actionedAt = now;
  event.actionHistory.push(entry);

  if (normalizedAction === "IM_READY") {
    event.actionState = { ...(event.actionState || {}), readyAcknowledgedAt: now };
  }

  if (normalizedAction === "SNOOZE_10_MIN") {
    const windowId = asId(event.payload?.data?.attendanceWindowId);
    if (!windowId) return { error: "WINDOW_NOT_FOUND", event };

    const window = await WorkerAttendanceWindow.findOne({
      _id: windowId,
      workerId,
      checkedInAt: null,
      checkedOutAt: null,
      status: { $in: ["SCHEDULED", "READY_FOR_CHECKIN"] },
    });

    if (!window) return { error: "WINDOW_NOT_FOUND", event };

    const checkInCloseAt = window.checkInCloseAt
      ? new Date(window.checkInCloseAt)
      : null;
    if (
      !checkInCloseAt ||
      Number.isNaN(checkInCloseAt.getTime()) ||
      checkInCloseAt <= now
    ) {
      return { error: "CHECKIN_WINDOW_EXPIRED", event };
    }

    const requestedTriggerAt = new Date(now.getTime() + 10 * 60_000);
    const latestUsefulTriggerAt = new Date(checkInCloseAt.getTime() - 15_000);
    const triggerAt =
      requestedTriggerAt < latestUsefulTriggerAt
        ? requestedTriggerAt
        : latestUsefulTriggerAt;

    if (triggerAt <= now) {
      return { error: "CHECKIN_WINDOW_TOO_CLOSE_TO_SNOOZE", event };
    }

    await WorkerAttendanceWindow.updateOne(
      { _id: window._id, workerId },
      {
        $set: {
          status: "SCHEDULED",
          readinessTriggerAt: triggerAt,
          "alerts.checkInReadiness.claimedAt": null,
          "alerts.checkInReadiness.sentAt": null,
          "alerts.checkInReadiness.eventId": "",
          "alerts.checkInReadiness.workerAppEventId": null,
          "alerts.checkInReadiness.lastError": "",
          "alerts.checkInReadiness.snoozedAt": now,
          "alerts.checkInReadiness.snoozeUntil": triggerAt,
        },
        $inc: {
          "alerts.checkInReadiness.snoozeCount": 1,
        },
      }
    );

    event.actionState = {
      ...(event.actionState || {}),
      snoozedAt: now,
      snoozeUntil: triggerAt,
      snoozeMinutes: 10,
    };
  }

  if (normalizedAction === "REQUEST_PERMISSION") {
    const incidentId = String(event.payload?.data?.incidentId || "").trim();
    const permission = await requestSiteExitPermissionForWorker({
      workerId,
      incidentId,
      reason: "Requested from Warkr priority alert",
    });
    if (permission?.error) return { error: permission.error, event };
    event.actionState = {
      ...(event.actionState || {}),
      permissionRequestedAt: now,
      siteExitIncidentId: incidentId,
    };
  }

  if (normalizedAction === "REMIND_LATER") {
    const minutes = Math.min(60, Math.max(5, Number(snoozeMinutes || 10)));
    const windowId = asId(event.payload?.data?.attendanceWindowId);
    if (!windowId) return { error: "WINDOW_NOT_FOUND", event };
    const triggerAt = new Date(now.getTime() + minutes * 60_000);
    await WorkerAttendanceWindow.updateOne(
      { _id: windowId, workerId, checkedOutAt: null, status: "CHECKED_IN", expiresAt: { $gt: triggerAt } },
      { $set: { "alerts.checkoutOverdue.triggerAt": triggerAt }, $inc: { "alerts.checkoutOverdue.snoozeCount": 1 } }
    );
    event.actionState = { ...(event.actionState || {}), snoozedAt: now, snoozeUntil: triggerAt, snoozeMinutes: minutes };
  }

  await event.save();
  return { event, deepLink: resolveAlertDeepLink({ ...event.toObject(), actionKey: normalizedAction }) };
}
