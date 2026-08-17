import WorkerAttendanceWindow, {
  WORKER_ATTENDANCE_WINDOW_STATUS,
} from "../../models/WorkerAttendanceWindow.js";
import { dispatchWorkerNotification } from "../notifications/workerNotificationOrchestrator.service.js";

const ALERT_TYPE = "CHECKOUT_OVERDUE";
const CLAIM_TTL_MS = Math.max(30_000, Number(process.env.WORKER_ALERT_CLAIM_TTL_MS || 120_000));
const BATCH_SIZE = Math.max(1, Math.min(200, Number(process.env.WORKER_ALERT_SCHEDULER_BATCH_SIZE || 50)));
const DEFAULT_DELAY_MINUTES = Math.max(0, Math.min(720, Number(process.env.WORKER_ALERT_CHECKOUT_OVERDUE_DELAY_MINUTES || 30)));
const DEFAULT_REPEAT_INTERVAL_MINUTES = Math.max(5, Math.min(720, Number(process.env.WORKER_ALERT_CHECKOUT_OVERDUE_REPEAT_INTERVAL_MINUTES || 30)));
const DEFAULT_MAX_REPEAT_COUNT = Math.max(1, Math.min(20, Number(process.env.WORKER_ALERT_CHECKOUT_OVERDUE_MAX_REPEAT_COUNT || 3)));
const DEFAULT_LOOP_SOUND = String(process.env.WORKER_ALERT_CHECKOUT_OVERDUE_LOOP_SOUND || "true").toLowerCase() !== "false";

function cleanId(value) {
  return value == null ? "" : String(value);
}

function addMinutes(value, minutes) {
  const base = new Date(value || 0);
  if (!Number.isFinite(base.getTime())) return null;
  return new Date(base.getTime() + Number(minutes || 0) * 60_000);
}

function boundedNumber(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function resolveSettings(window) {
  const state = window?.alerts?.checkoutOverdue || {};
  return {
    delayMinutes: boundedNumber(state.delayMinutes, DEFAULT_DELAY_MINUTES, 0, 720),
    repeatIntervalMinutes: boundedNumber(state.repeatIntervalMinutes, DEFAULT_REPEAT_INTERVAL_MINUTES, 5, 720),
    maxRepeatCount: boundedNumber(state.maxRepeatCount, DEFAULT_MAX_REPEAT_COUNT, 1, 20),
    repeatCount: boundedNumber(state.repeatCount, 0, 0, 20),
  };
}

function initialTriggerAt(window, delayMinutes) {
  const base = window?.alerts?.checkoutDue?.sentAt || window?.alerts?.checkoutDue?.triggerAt || window?.checkoutOpenAt;
  return addMinutes(base, delayMinutes);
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
      data: { ...common, snoozeMinutes: 10 },
    },
  ];
}

export function buildCheckoutOverdueAlert(window, repeatNumber, now = new Date()) {
  const windowId = cleanId(window?._id);
  const settings = resolveSettings(window);
  return {
    eventId: `checkout-overdue:${windowId}:${repeatNumber}`,
    type: ALERT_TYPE,
    priority: "CRITICAL",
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
      checkoutOverdueTriggerAt: window?.alerts?.checkoutOverdue?.triggerAt || null,
      checkoutOverdueDelayMinutes: settings.delayMinutes,
      checkoutOverdueRepeatIntervalMinutes: settings.repeatIntervalMinutes,
      checkoutOverdueRepeatNumber: repeatNumber,
      checkoutOverdueMaxRepeatCount: settings.maxRepeatCount,
      checkoutOverdueLoopSound: DEFAULT_LOOP_SOUND,
      executionJobId: cleanId(window?.sourceRef?.executionJobId),
      attendanceAuthorizationId: cleanId(window?.sourceRef?.attendanceAuthorizationId),
    },
    actions: buildActions(window),
    presentation: {
      templateKey: "CHECKOUT_OVERDUE_CRITICAL",
      soundPolicyKey: "CHECKOUT_OVERDUE_CRITICAL",
      notificationPolicyKey: "CHECKOUT_OVERDUE",
      loopSound: DEFAULT_LOOP_SOUND,
    },
    metadata: {
      scheduler: "Worker Alert Scheduler",
      attendanceWindowId: windowId,
      source: window?.source || "",
      checkoutOverdueRepeatNumber: repeatNumber,
      checkoutOverdueMaxRepeatCount: settings.maxRepeatCount,
    },
  };
}

async function initializeOverdueState(now) {
  const candidates = await WorkerAttendanceWindow.find({
    status: WORKER_ATTENDANCE_WINDOW_STATUS.CHECKED_IN,
    checkedInAt: { $ne: null },
    checkedOutAt: null,
    checkoutCloseAt: { $gt: now },
    expiresAt: { $gt: now },
    "alerts.checkoutDue.sentAt": { $ne: null },
    $or: [
      { "alerts.checkoutOverdue.triggerAt": null },
      { "alerts.checkoutOverdue.triggerAt": { $exists: false } },
    ],
  }).select("_id checkoutOpenAt alerts.checkoutDue alerts.checkoutOverdue").limit(BATCH_SIZE * 4);

  for (const window of candidates) {
    const settings = resolveSettings(window);
    const triggerAt = initialTriggerAt(window, settings.delayMinutes);
    if (!triggerAt) continue;
    await WorkerAttendanceWindow.updateOne(
      {
        _id: window._id,
        checkedOutAt: null,
        $or: [
          { "alerts.checkoutOverdue.triggerAt": null },
          { "alerts.checkoutOverdue.triggerAt": { $exists: false } },
        ],
      },
      {
        $set: {
          "alerts.checkoutOverdue.triggerAt": triggerAt,
          "alerts.checkoutOverdue.delayMinutes": settings.delayMinutes,
          "alerts.checkoutOverdue.repeatIntervalMinutes": settings.repeatIntervalMinutes,
          "alerts.checkoutOverdue.maxRepeatCount": settings.maxRepeatCount,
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
      "alerts.checkoutDue.sentAt": { $ne: null },
      "alerts.checkoutOverdue.triggerAt": { $lte: now },
      $expr: {
        $lt: [
          { $ifNull: ["$alerts.checkoutOverdue.repeatCount", 0] },
          { $ifNull: ["$alerts.checkoutOverdue.maxRepeatCount", DEFAULT_MAX_REPEAT_COUNT] },
        ],
      },
      $or: [
        { "alerts.checkoutOverdue.claimedAt": null },
        { "alerts.checkoutOverdue.claimedAt": { $exists: false } },
        { "alerts.checkoutOverdue.claimedAt": { $lte: staleBefore } },
      ],
    },
    {
      $set: {
        "alerts.checkoutOverdue.claimedAt": now,
        "alerts.checkoutOverdue.lastAttemptAt": now,
      },
      $inc: { "alerts.checkoutOverdue.attemptCount": 1 },
    },
    { new: true, sort: { "alerts.checkoutOverdue.triggerAt": 1, createdAt: 1 } }
  );
}

export async function processCheckoutOverdueAlerts({ now = new Date(), limit = BATCH_SIZE } = {}) {
  const summary = { claimed: 0, sent: 0, failed: 0, skipped: 0, exhausted: 0, errors: [] };
  await initializeOverdueState(now);

  for (let index = 0; index < limit; index += 1) {
    const window = await claimNextWindow(now);
    if (!window) break;
    summary.claimed += 1;
    try {
      if (!window.checkedInAt || window.checkedOutAt || window.status !== WORKER_ATTENDANCE_WINDOW_STATUS.CHECKED_IN) {
        summary.skipped += 1;
        await WorkerAttendanceWindow.updateOne(
          { _id: window._id },
          { $set: { "alerts.checkoutOverdue.claimedAt": null, "alerts.checkoutOverdue.lastError": "WINDOW_NOT_ELIGIBLE" } }
        );
        continue;
      }

      const settings = resolveSettings(window);
      const repeatNumber = settings.repeatCount + 1;
      const result = await dispatchWorkerNotification({
        workerId: window.workerId,
        event: buildCheckoutOverdueAlert(window, repeatNumber, now),
      });
      const reachedLimit = repeatNumber >= settings.maxRepeatCount;
      const nextTriggerAt = reachedLimit ? null : addMinutes(now, settings.repeatIntervalMinutes);

      const updateResult = await WorkerAttendanceWindow.updateOne(
        { _id: window._id, checkedOutAt: null, status: WORKER_ATTENDANCE_WINDOW_STATUS.CHECKED_IN },
        {
          $set: {
            "alerts.checkoutOverdue.claimedAt": null,
            "alerts.checkoutOverdue.lastSentAt": new Date(),
            "alerts.checkoutOverdue.lastEventId": result.alert.eventId,
            "alerts.checkoutOverdue.lastWorkerAppEventId": result.record?._id || null,
            "alerts.checkoutOverdue.lastError": "",
            "alerts.checkoutOverdue.triggerAt": nextTriggerAt,
          },
          $inc: { "alerts.checkoutOverdue.repeatCount": 1 },
        }
      );
      if (!updateResult.modifiedCount) {
        summary.skipped += 1;
        continue;
      }
      summary.sent += 1;
      if (reachedLimit) summary.exhausted += 1;
    } catch (error) {
      summary.failed += 1;
      const message = error?.message || String(error);
      summary.errors.push({ attendanceWindowId: cleanId(window._id), message });
      await WorkerAttendanceWindow.updateOne(
        { _id: window._id },
        {
          $set: {
            "alerts.checkoutOverdue.claimedAt": null,
            "alerts.checkoutOverdue.lastError": message.slice(0, 500),
          },
        }
      );
    }
  }
  return summary;
}
