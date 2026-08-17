import WorkerAppEvent from "../../models/WorkerAppEvent.js";
export const ALERT_LIFECYCLE_STAGES = Object.freeze(["SCHEDULED","CLAIMED","QUEUED","PERSISTED","FCM_SENT","DEVICE_RECEIVED","OVERLAY_SHOWN","NOTIFICATION_SHOWN","OPENED","DISMISSED","SNOOZED","ACTION_TAPPED","EXPIRED","FAILED","RECOVERED"]);
export async function recordWorkerPriorityAlertLifecycle({ eventId, workerId = null, stage, source = "SYSTEM", details = {}, at = new Date() }) {
  const normalized = String(stage || "").toUpperCase();
  if (!ALERT_LIFECYCLE_STAGES.includes(normalized)) throw new Error("INVALID_ALERT_LIFECYCLE_STAGE");
  const query = { eventId }; if (workerId) query.workerId = workerId;
  return WorkerAppEvent.findOneAndUpdate(query, { $push: { lifecycle: { stage: normalized, at, source, details } }, $set: { lastLifecycleStage: normalized, lastLifecycleAt: at } }, { new: true }).lean();
}
