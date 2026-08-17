import WorkerAttendanceWindow, {
  WORKER_ATTENDANCE_WINDOW_STATUS,
} from "../../models/WorkerAttendanceWindow.js";
import { dispatchWorkerNotification } from "../notifications/workerNotificationOrchestrator.service.js";

const ALERT_TYPE = "CHECKOUT_DUE";
const CLAIM_TTL_MS = Math.max(30_000, Number(process.env.WORKER_ALERT_CLAIM_TTL_MS || 120_000));
const BATCH_SIZE = Math.max(1, Math.min(200, Number(process.env.WORKER_ALERT_SCHEDULER_BATCH_SIZE || 50)));
const DEFAULT_DELAY_MINUTES = Math.max(0, Math.min(240, Number(process.env.WORKER_ALERT_CHECKOUT_DUE_DELAY_MINUTES || 0)));

function cleanId(value) {
  return value == null ? "" : String(value);
}

function dateWithDelay(value, delayMinutes) {
  const base = new Date(value || 0);
  if (!Number.isFinite(base.getTime())) return null;
  return new Date(base.getTime() + delayMinutes * 60_000);
}

function resolveTriggerAt(window) {
  const stored = window?.alerts?.checkoutDue?.triggerAt;
  if (stored && Number.isFinite(new Date(stored).getTime())) return new Date(stored);
  const delayMinutes = Number.isFinite(Number(window?.alerts?.checkoutDue?.delayMinutes))
    ? Number(window.alerts.checkoutDue.delayMinutes)
    : DEFAULT_DELAY_MINUTES;
  return dateWithDelay(window?.checkoutOpenAt, delayMinutes);
}

function buildActions(window) {
  const jobId = cleanId(window?.sourceRef?.executionJobId);
  const common = { attendanceWindowId: cleanId(window?._id), source: window?.source || "" };
  return [
    {
      key: "CHECK_OUT_NOW",
      labelKey: "primaryCta",
      deepLink: "warkr://attendance/checkout",
      data: { ...common, executionJobId: jobId },
    },
    {
      key: "VIEW_WORK",
      labelKey: "secondaryCta",
      deepLink: jobId ? `warkr://work/${jobId}` : "warkr://home",
      data: { ...common, executionJobId: jobId },
    },
    {
      key: "REMIND_LATER",
      labelKey: "dismissCta",
      data: common,
    },
  ];
}

export function buildCheckoutDueAlert(window, now = new Date()) {
  const windowId = cleanId(window?._id);
  const delayMinutes = Number(window?.alerts?.checkoutDue?.delayMinutes ?? DEFAULT_DELAY_MINUTES);
  const triggerAt = resolveTriggerAt(window);
  return {
    eventId: `checkout-due:${windowId}`,
    type: ALERT_TYPE,
    priority: "HIGH",
    occurredAt: now,
    expiresAt: window?.checkoutCloseAt || window?.expiresAt || null,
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
      checkedInAt: window?.checkedInAt || null,
      checkoutOpenAt: window?.checkoutOpenAt || null,
      checkoutCloseAt: window?.checkoutCloseAt || null,
      checkoutDueTriggerAt: triggerAt,
      checkoutDueDelayMinutes: delayMinutes,
      executionJobId: cleanId(window?.sourceRef?.executionJobId),
      attendanceAuthorizationId: cleanId(window?.sourceRef?.attendanceAuthorizationId),
    },
    actions: buildActions(window),
    metadata: {
      scheduler: "Worker Alert Scheduler",
      attendanceWindowId: windowId,
      source: window?.source || "",
      checkoutDueDelayMinutes: delayMinutes,
    },
  };
}

async function initializeTriggerTimes(now) {
  const cutoff = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const candidates = await WorkerAttendanceWindow.find({
    status: WORKER_ATTENDANCE_WINDOW_STATUS.CHECKED_IN,
    checkedInAt: { $ne: null },
    checkedOutAt: null,
    checkoutOpenAt: { $lte: cutoff },
    expiresAt: { $gt: now },
    $or: [
      { "alerts.checkoutDue.triggerAt": null },
      { "alerts.checkoutDue.triggerAt": { $exists: false } },
    ],
  }).select("_id checkoutOpenAt alerts.checkoutDue.delayMinutes").limit(BATCH_SIZE * 4);

  for (const window of candidates) {
    const delayMinutes = Number.isFinite(Number(window?.alerts?.checkoutDue?.delayMinutes))
      ? Number(window.alerts.checkoutDue.delayMinutes)
      : DEFAULT_DELAY_MINUTES;
    const triggerAt = dateWithDelay(window.checkoutOpenAt, delayMinutes);
    if (!triggerAt) continue;
    await WorkerAttendanceWindow.updateOne(
      {
        _id: window._id,
        $or: [
          { "alerts.checkoutDue.triggerAt": null },
          { "alerts.checkoutDue.triggerAt": { $exists: false } },
        ],
      },
      {
        $set: {
          "alerts.checkoutDue.triggerAt": triggerAt,
          "alerts.checkoutDue.delayMinutes": delayMinutes,
        },
      }
    );
  }
}

async function claimNextWindow(now) {
  const staleBefore = new Date(now.getTime() - CLAIM_TTL_MS);
  return WorkerAttendanceWindow.findOneAndUpdate(
    {
      status: WORKER_ATTENDANCE_WINDOW_STATUS.CHECKED_IN,
      checkedInAt: { $ne: null },
      checkedOutAt: null,
      checkoutCloseAt: { $gt: now },
      expiresAt: { $gt: now },
      "alerts.checkoutDue.triggerAt": { $lte: now },
      $and: [
        {
          $or: [
            { "alerts.checkoutDue.sentAt": null },
            { "alerts.checkoutDue.sentAt": { $exists: false } },
          ],
        },
        {
          $or: [
            { "alerts.checkoutDue.claimedAt": null },
            { "alerts.checkoutDue.claimedAt": { $exists: false } },
            { "alerts.checkoutDue.claimedAt": { $lte: staleBefore } },
          ],
        },
      ],
    },
    {
      $set: {
        "alerts.checkoutDue.claimedAt": now,
        "alerts.checkoutDue.lastAttemptAt": now,
      },
      $inc: { "alerts.checkoutDue.attemptCount": 1 },
    },
    { new: true, sort: { "alerts.checkoutDue.triggerAt": 1, createdAt: 1 } }
  );
}

export async function processCheckoutDueAlerts({ now = new Date(), limit = BATCH_SIZE } = {}) {
  const summary = { initialized: 0, claimed: 0, sent: 0, failed: 0, skipped: 0, errors: [] };
  await initializeTriggerTimes(now);

  for (let index = 0; index < limit; index += 1) {
    const window = await claimNextWindow(now);
    if (!window) break;
    summary.claimed += 1;
    try {
      if (!window.checkedInAt || window.checkedOutAt || window.status !== WORKER_ATTENDANCE_WINDOW_STATUS.CHECKED_IN) {
        summary.skipped += 1;
        await WorkerAttendanceWindow.updateOne(
          { _id: window._id },
          { $set: { "alerts.checkoutDue.claimedAt": null, "alerts.checkoutDue.lastError": "WINDOW_NOT_ELIGIBLE" } }
        );
        continue;
      }
      const result = await dispatchWorkerNotification({
        workerId: window.workerId,
        event: buildCheckoutDueAlert(window, now),
      });
      await WorkerAttendanceWindow.updateOne(
        { _id: window._id, checkedOutAt: null },
        {
          $set: {
            "alerts.checkoutDue.claimedAt": null,
            "alerts.checkoutDue.sentAt": new Date(),
            "alerts.checkoutDue.eventId": result.alert.eventId,
            "alerts.checkoutDue.workerAppEventId": result.record?._id || null,
            "alerts.checkoutDue.lastError": "",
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
            "alerts.checkoutDue.claimedAt": null,
            "alerts.checkoutDue.lastError": message.slice(0, 500),
          },
        }
      );
    }
  }
  return summary;
}
