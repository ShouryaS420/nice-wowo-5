import WorkerAttendanceWindow, {
  WORKER_ATTENDANCE_WINDOW_STATUS,
} from "../../models/WorkerAttendanceWindow.js";
import { dispatchWorkerNotification } from "../notifications/workerNotificationOrchestrator.service.js";

const ALERT_TYPE = "CHECKIN_READINESS_DUE";
const CLAIM_TTL_MS = Math.max(30_000, Number(process.env.WORKER_ALERT_CLAIM_TTL_MS || 120_000));
const BATCH_SIZE = Math.max(1, Math.min(200, Number(process.env.WORKER_ALERT_SCHEDULER_BATCH_SIZE || 50)));

function cleanId(value) {
  return value == null ? "" : String(value);
}

function buildActions(window) {
  const jobId = cleanId(window?.sourceRef?.executionJobId);
  const common = { attendanceWindowId: cleanId(window?._id), source: window?.source || "" };
  return [
    {
      key: "VIEW_JOB",
      labelKey: "primaryCta",
      deepLink: jobId ? `warkr://work/${jobId}` : "warkr://home",
      data: { ...common, executionJobId: jobId },
    },
    {
      key: "IM_READY",
      labelKey: "secondaryCta",
      deepLink: "warkr://attendance/readiness",
      data: common,
    },
    {
      key: "SNOOZE_10_MIN",
      labelKey: "snoozeCta",
      data: { ...common, snoozeMinutes: 10 },
    },
    {
      key: "DISMISS",
      labelKey: "dismissCta",
      data: common,
    },
  ];
}

export function buildCheckInReadinessAlert(window, now = new Date()) {
  const windowId = cleanId(window?._id);
  const snoozeCount = Math.max(
    0,
    Number(window?.alerts?.checkInReadiness?.snoozeCount || 0)
  );
  return {
    eventId:
      snoozeCount > 0
        ? `checkin-readiness:${windowId}:snooze:${snoozeCount}`
        : `checkin-readiness:${windowId}`,
    type: ALERT_TYPE,
    priority: "HIGH",
    occurredAt: now,
    expiresAt: window?.checkInCloseAt || window?.expiresAt || null,
    attendanceWindow: window?.toObject ? window.toObject() : window,
    data: {
      attendanceWindowId: windowId,
      attendanceSource: window?.source || "",
      dateKey: window?.dateKey || "",
      siteName: window?.site?.name || "",
      siteAddress: window?.site?.address || "",
      shiftCode: window?.shift?.code || "",
      shiftStartHHMM: window?.shift?.startHHMM || "",
      shiftEndHHMM: window?.shift?.endHHMM || "",
      checkInOpenAt: window?.checkInOpenAt || null,
      checkInCloseAt: window?.checkInCloseAt || null,
      readinessTriggerAt: window?.readinessTriggerAt || null,
      readinessLeadMinutes: window?.readinessLeadMinutes ?? 15,
      executionJobId: cleanId(window?.sourceRef?.executionJobId),
      attendanceAuthorizationId: cleanId(window?.sourceRef?.attendanceAuthorizationId),
      snoozeMinutes: 10,
      snoozeCount,
    },
    actions: buildActions(window),
    metadata: {
      scheduler: "Worker Alert Scheduler",
      attendanceWindowId: windowId,
      source: window?.source || "",
      snoozeCount,
    },
  };
}

async function claimNextWindow(now) {
  const staleBefore = new Date(now.getTime() - CLAIM_TTL_MS);
  return WorkerAttendanceWindow.findOneAndUpdate(
    {
      status: WORKER_ATTENDANCE_WINDOW_STATUS.SCHEDULED,
      checkedInAt: null,
      checkedOutAt: null,
      readinessTriggerAt: { $lte: now },
      checkInCloseAt: { $gt: now },
      expiresAt: { $gt: now },
      $and: [
        {
          $or: [
            { "alerts.checkInReadiness.sentAt": null },
            { "alerts.checkInReadiness.sentAt": { $exists: false } },
          ],
        },
        {
          $or: [
            { "alerts.checkInReadiness.claimedAt": null },
            { "alerts.checkInReadiness.claimedAt": { $exists: false } },
            { "alerts.checkInReadiness.claimedAt": { $lte: staleBefore } },
          ],
        },
      ],
    },
    {
      $set: {
        "alerts.checkInReadiness.claimedAt": now,
        "alerts.checkInReadiness.lastAttemptAt": now,
      },
      $inc: { "alerts.checkInReadiness.attemptCount": 1 },
    },
    { new: true, sort: { readinessTriggerAt: 1, createdAt: 1 } }
  );
}

export async function processCheckInReadinessAlerts({ now = new Date(), limit = BATCH_SIZE } = {}) {
  const summary = { claimed: 0, sent: 0, failed: 0, skipped: 0, errors: [] };

  for (let index = 0; index < limit; index += 1) {
    const window = await claimNextWindow(now);
    if (!window) break;
    summary.claimed += 1;

    try {
      if (window.checkedInAt || window.checkedOutAt || window.status !== WORKER_ATTENDANCE_WINDOW_STATUS.SCHEDULED) {
        summary.skipped += 1;
        await WorkerAttendanceWindow.updateOne(
          { _id: window._id },
          { $set: { "alerts.checkInReadiness.claimedAt": null, "alerts.checkInReadiness.lastError": "WINDOW_NOT_ELIGIBLE" } }
        );
        continue;
      }

      const result = await dispatchWorkerNotification({
        workerId: window.workerId,
        event: buildCheckInReadinessAlert(window, now),
      });

      await WorkerAttendanceWindow.updateOne(
        { _id: window._id },
        {
          $set: {
            status: WORKER_ATTENDANCE_WINDOW_STATUS.READY_FOR_CHECKIN,
            "alerts.checkInReadiness.claimedAt": null,
            "alerts.checkInReadiness.sentAt": new Date(),
            "alerts.checkInReadiness.eventId": result.alert.eventId,
            "alerts.checkInReadiness.workerAppEventId": result.record?._id || null,
            "alerts.checkInReadiness.lastError": "",
          },
        }
      );
      summary.sent += 1;
    } catch (error) {
      summary.failed += 1;
      const message = error?.message || String(error);
      summary.errors.push({ attendanceWindowId: cleanId(window._id), message });
      await WorkerAttendanceWindow.updateOne(
        { _id: window._id },
        {
          $set: {
            "alerts.checkInReadiness.claimedAt": null,
            "alerts.checkInReadiness.lastError": message.slice(0, 500),
          },
        }
      );
    }
  }

  return summary;
}
