import WorkerAppEvent from "../models/WorkerAppEvent.js";
import { reconcileWorkerPoolOfferAppEvents } from "../services/realtime/workerPoolOfferEventReconciliation.service.js";
import { executeWorkerPriorityAlertAction } from "../services/priorityAlerts/workerPriorityAlertAction.service.js";
import { recordWorkerPriorityAlertLifecycle, ALERT_LIFECYCLE_STAGES } from "../services/priorityAlerts/workerPriorityAlertLifecycle.service.js";

const ACTIVE = ["CREATED", "DELIVERED"];

async function expireWorkerEvents(workerId) {
  await WorkerAppEvent.updateMany(
    { workerId, status: { $in: ACTIVE }, expiresAt: { $ne: null, $lte: new Date() } },
    { $set: { status: "EXPIRED" } }
  );
}

function serialize(row) {
  return {
    id: String(row._id),
    eventId: row.eventId,
    type: row.type,
    priority: row.priority,
    status: row.status,
    occurredAt: row.occurredAt,
    expiresAt: row.expiresAt,
    payload: row.payload,
    notification: row.notification || null,
  };
}

export async function listUnreadWorkerAppEvents(req, res) {
  try {
    const workerId = req.vendor._id;
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    await Promise.all([
      expireWorkerEvents(workerId),
      reconcileWorkerPoolOfferAppEvents(workerId),
    ]);
    const rows = await WorkerAppEvent.find({ workerId, status: { $in: ACTIVE } })
      .sort({ priorityWeight: -1, occurredAt: -1, createdAt: -1 })
      .limit(limit)
      .lean();
    return res.json({ success: true, data: rows.map(serialize), count: rows.length, serverTime: new Date().toISOString() });
  } catch (error) {
    return res.status(500).json({ success: false, code: "WORKER_APP_EVENTS_LIST_FAILED", message: "Unable to load app updates" });
  }
}

async function transition(req, res, targetStatus) {
  try {
    const workerId = req.vendor._id;
    const eventId = String(req.params.eventId || "").trim();
    const now = new Date();
    const fields = targetStatus === "SEEN"
      ? { status: "SEEN", seenAt: now }
      : targetStatus === "ACTIONED"
        ? { status: "ACTIONED", actionedAt: now, actionKey: String(req.body?.actionKey || "PRIMARY").trim().toUpperCase() }
        : { status: "DISMISSED", dismissedAt: now, actionKey: String(req.body?.actionKey || "DISMISS").trim().toUpperCase() };

    const allowed = targetStatus === "SEEN" ? ["CREATED", "DELIVERED", "SEEN"] : ["CREATED", "DELIVERED", "SEEN"];
    const row = await WorkerAppEvent.findOneAndUpdate(
      { workerId, eventId, status: { $in: allowed } },
      { $set: fields },
      { new: true }
    ).lean();

    if (!row) {
      const existing = await WorkerAppEvent.findOne({ workerId, eventId }).lean();
      if (existing && ["ACTIONED", "DISMISSED", "EXPIRED"].includes(existing.status)) {
        return res.json({ success: true, data: serialize(existing), idempotent: true });
      }
      return res.status(404).json({ success: false, code: "WORKER_APP_EVENT_NOT_FOUND", message: "App update was not found" });
    }

    return res.json({ success: true, data: serialize(row) });
  } catch (error) {
    return res.status(500).json({ success: false, code: "WORKER_APP_EVENT_UPDATE_FAILED", message: "Unable to update app event" });
  }
}

export const markWorkerAppEventSeen = (req, res) => transition(req, res, "SEEN");
export const actionWorkerAppEvent = (req, res) => transition(req, res, "ACTIONED");
export const dismissWorkerAppEvent = (req, res) => transition(req, res, "DISMISSED");


export async function recordWorkerNotificationLifecycle(req, res) {
  try {
    const workerId = req.vendor._id;
    const eventId = String(req.params.eventId || "").trim();
    const state = String(req.body?.state || "").trim().toUpperCase();
    const allowed = ["SHOWN", "OPENED", "DISMISSED", "ACTIONED"];
    if (!allowed.includes(state)) {
      return res.status(400).json({ success: false, code: "INVALID_NOTIFICATION_STATE", message: "Invalid notification lifecycle state" });
    }
    const now = new Date();
    const actionKey = String(req.body?.actionKey || "").trim().toUpperCase();
    const channelId = String(req.body?.channelId || "").trim();
    const notificationId = String(req.body?.notificationId || "").trim();
    const source = String(req.body?.source || "ANDROID_NOTIFICATION").trim().toUpperCase();
    const set = {
      "notification.channelId": channelId,
      "notification.notificationId": notificationId,
      "notification.source": source,
    };
    if (state === "SHOWN") set["notification.shownAt"] = now;
    if (state === "OPENED") set["notification.openedAt"] = now;
    if (state === "DISMISSED") set["notification.dismissedAt"] = now;
    if (state === "ACTIONED") {
      set["notification.actionedAt"] = now;
      set["notification.actionKey"] = actionKey;
    }
    const row = await WorkerAppEvent.findOneAndUpdate(
      { workerId, eventId },
      {
        $set: set,
        $push: { "notification.history": { state, at: now, actionKey, channelId, notificationId, source } },
      },
      { new: true }
    ).lean();
    if (!row) return res.status(404).json({ success: false, code: "WORKER_APP_EVENT_NOT_FOUND", message: "App update was not found" });
    return res.json({ success: true, data: serialize(row) });
  } catch (error) {
    return res.status(500).json({ success: false, code: "NOTIFICATION_LIFECYCLE_FAILED", message: "Unable to record notification lifecycle" });
  }
}

export async function listWorkerNotificationHistory(req, res) {
  try {
    const workerId = req.vendor._id;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
    const rows = await WorkerAppEvent.find({ workerId, "notification.shownAt": { $ne: null } })
      .sort({ "notification.shownAt": -1 })
      .limit(limit)
      .lean();
    return res.json({ success: true, data: rows.map(serialize), count: rows.length, serverTime: new Date().toISOString() });
  } catch (error) {
    return res.status(500).json({ success: false, code: "NOTIFICATION_HISTORY_FAILED", message: "Unable to load notification history" });
  }
}


export async function performWorkerPriorityAlertAction(req, res) {
  try {
    const result = await executeWorkerPriorityAlertAction({
      workerId: req.vendor._id,
      eventId: String(req.params.eventId || "").trim(),
      actionKey: req.body?.actionKey,
      actionId: req.body?.actionId,
      snoozeMinutes: req.body?.snoozeMinutes,
    });
    if (result.error === "NOT_FOUND") return res.status(404).json({ success: false, code: "WORKER_APP_EVENT_NOT_FOUND", message: "App update was not found" });
    if (result.error === "EXPIRED") return res.status(409).json({ success: false, code: "WORKER_APP_EVENT_EXPIRED", message: "This alert has expired" });
    if (result.error === "INVALID_ACTION") return res.status(400).json({ success: false, code: "INVALID_ALERT_ACTION", message: "This action is not supported for the alert" });
    if (result.error === "WINDOW_NOT_FOUND") return res.status(409).json({ success: false, code: "ATTENDANCE_WINDOW_NOT_FOUND", message: "The attendance window is unavailable" });
    return res.json({ success: true, data: serialize(result.event), deepLink: result.deepLink, idempotent: Boolean(result.idempotent) });
  } catch (error) {
    return res.status(500).json({ success: false, code: "PRIORITY_ALERT_ACTION_FAILED", message: "Unable to complete the alert action" });
  }
}

export async function recordWorkerPriorityAlertLifecycleStage(req, res) {
  try {
    const stage = String(req.body?.stage || "").toUpperCase();
    if (!ALERT_LIFECYCLE_STAGES.includes(stage)) return res.status(400).json({ success: false, code: "INVALID_ALERT_LIFECYCLE_STAGE" });
    const row = await recordWorkerPriorityAlertLifecycle({ eventId: String(req.params.eventId || "").trim(), workerId: req.vendor._id, stage, source: String(req.body?.source || "WORKER_APP").toUpperCase(), details: req.body?.details || {} });
    if (!row) return res.status(404).json({ success: false, code: "WORKER_APP_EVENT_NOT_FOUND" });
    return res.json({ success: true, data: serialize(row) });
  } catch (error) { return res.status(500).json({ success: false, code: "ALERT_LIFECYCLE_FAILED", message: "Unable to record alert lifecycle" }); }
}
