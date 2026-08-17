import WorkerAppEvent from "../../models/WorkerAppEvent.js";
import WorkerAttendanceWindow from "../../models/WorkerAttendanceWindow.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";

const ACTIVE_EVENT_STATUSES = ["CREATED", "DELIVERED", "SEEN"];
const OPEN_OFFER_STATUSES = ["OFFERED", "VIEWED"];

function isRoleFilled(role = {}) {
  const required = Number(role.requiredWorkers || 0);
  const accepted = Math.max(
    Number(role.acceptedWorkers || 0),
    Number(role.selectedWorkers || 0),
    Number(role.confirmedWorkers || 0),
    Number(role.lockedWorkers || 0)
  );
  return ["FULL", "FILLED", "LOCKED", "FULL_WITH_STANDBY"].includes(String(role.status || "").toUpperCase()) || (required > 0 && accepted >= required);
}

export async function reconcileWorkerJobAlerts({ now = new Date(), batchSize = 500 } = {}) {
  const result = {
    expiredOffers: 0,
    capacityClosedOffers: 0,
    closedOfferEvents: 0,
    orphanAcceptedAlerts: 0,
    acceptedWithoutAttendanceWindow: 0,
    requeuedOfferAlerts: 0,
  };

  const expiredOffers = await WorkerPoolOffer.find({
    status: { $in: OPEN_OFFER_STATUSES },
    expiresAt: { $ne: null, $lte: now },
  }).select("_id workerId").limit(batchSize).lean();

  if (expiredOffers.length) {
    const ids = expiredOffers.map((row) => row._id);
    const update = await WorkerPoolOffer.updateMany(
      { _id: { $in: ids }, status: { $in: OPEN_OFFER_STATUSES } },
      { $set: { status: "EXPIRED", isActive: false, expiredAt: now } }
    );
    result.expiredOffers = Number(update.modifiedCount || 0);

    const eventIds = ids.map((id) => `worker-pool-offer:${id}`);
    const eventUpdate = await WorkerAppEvent.updateMany(
      { eventId: { $in: eventIds }, status: { $in: ACTIVE_EVENT_STATUSES } },
      { $set: { status: "EXPIRED", expiresAt: now, actionKey: "OFFER_EXPIRED", lastLifecycleStage: "EXPIRED", lastLifecycleAt: now } }
    );
    result.closedOfferEvents += Number(eventUpdate.modifiedCount || 0);
  }

  const pools = await WorkerPool.find({
    isActive: true,
    "roles.0": { $exists: true },
  }).select("_id roles").limit(batchSize).lean();

  for (const pool of pools) {
    for (const role of pool.roles || []) {
      if (!isRoleFilled(role)) continue;
      const roleKey = String(role.roleKey || "");
      if (!roleKey) continue;

      const openOffers = await WorkerPoolOffer.find({
        poolId: pool._id,
        roleKey,
        status: { $in: OPEN_OFFER_STATUSES },
      }).select("_id workerId").lean();

      if (!openOffers.length) continue;
      const ids = openOffers.map((row) => row._id);
      const update = await WorkerPoolOffer.updateMany(
        { _id: { $in: ids }, status: { $in: OPEN_OFFER_STATUSES } },
        { $set: { status: "EXPIRED", isActive: false, expiredAt: now } }
      );
      result.capacityClosedOffers += Number(update.modifiedCount || 0);

      const eventIds = ids.map((id) => `worker-pool-offer:${id}`);
      const eventUpdate = await WorkerAppEvent.updateMany(
        { eventId: { $in: eventIds }, status: { $in: ACTIVE_EVENT_STATUSES } },
        { $set: { status: "EXPIRED", expiresAt: now, actionKey: "OFFER_CAPACITY_FILLED", lastLifecycleStage: "CAPACITY_FILLED", lastLifecycleAt: now } }
      );
      result.closedOfferEvents += Number(eventUpdate.modifiedCount || 0);
    }
  }


  // Recover active offers created by older socket-only publishing code. Those
  // records are visible inside the app but never reached FCM/native overlay.
  // dispatchCount is incremented only by the central priority dispatcher, so a
  // missing/zero value is a safe one-time migration signal.
  const activeOffers = await WorkerPoolOffer.find({
    status: { $in: OPEN_OFFER_STATUSES },
    isActive: true,
    expiresAt: { $gt: now },
  })
    .sort({ offeredAt: -1 })
    .limit(Math.min(batchSize, 100))
    .lean();

  if (activeOffers.length) {
    const poolIds = [...new Set(activeOffers.map((row) => String(row.poolId || "")).filter(Boolean))];
    const offerEventIds = activeOffers.map((row) => `worker-pool-offer:${row._id}`);
    const [offerPools, existingEvents] = await Promise.all([
      WorkerPool.find({ _id: { $in: poolIds } }).lean(),
      WorkerAppEvent.find({ eventId: { $in: offerEventIds } })
        .select("eventId dispatchCount deliveryDiagnostics")
        .lean(),
    ]);
    const poolMap = new Map(offerPools.map((row) => [String(row._id), row]));
    const eventMap = new Map(existingEvents.map((row) => [String(row.eventId), row]));
    const { buildWorkerPoolOfferAppEvent } = await import("./workerAppEvent.service.js");
    const { dispatchWorkerPriorityAlert } = await import(
      "../priorityAlerts/workerPriorityAlertDispatcher.service.js"
    );

    for (const offer of activeOffers) {
      const eventId = `worker-pool-offer:${offer._id}`;
      const existing = eventMap.get(eventId);
      const fcmSuccess = Number(existing?.deliveryDiagnostics?.channels?.fcm?.successCount || 0);
      const wasPriorityDispatched = Number(existing?.dispatchCount || 0) > 0;
      if (wasPriorityDispatched && fcmSuccess > 0) continue;

      const built = buildWorkerPoolOfferAppEvent({
        offer,
        pool: poolMap.get(String(offer.poolId)) || null,
      });
      if (!built?.workerId || !built?.event?.eventId) continue;

      try {
        const dispatched = await dispatchWorkerNotification({
          workerId: built.workerId,
          event: built.event,
          sendSocket: true,
          sendFcm: true,
        });
        if (!dispatched?.skipped) result.requeuedOfferAlerts += 1;
      } catch (error) {
        console.error("[WORKER_JOB_ALERT_RECOVERY][REQUEUE]", {
          offerId: String(offer._id),
          workerId: String(offer.workerId || ""),
          message: error?.message || String(error),
        });
      }
    }
  }

  const acceptedOffers = await WorkerPoolOffer.find({ status: "ACCEPTED", executionJobId: { $ne: null } })
    .select("_id workerId executionJobId")
    .sort({ acceptedAt: -1 })
    .limit(batchSize)
    .lean();

  for (const offer of acceptedOffers) {
    const hasAcceptedEvent = await WorkerAppEvent.exists({
      workerId: offer.workerId,
      eventId: `worker-pool-offer-accepted:${offer._id}`,
    });
    if (!hasAcceptedEvent) result.orphanAcceptedAlerts += 1;

    const hasWindow = await WorkerAttendanceWindow.exists({
      workerId: offer.workerId,
      source: "JOB",
      "sourceRef.executionJobId": offer.executionJobId,
      status: { $nin: ["CANCELLED", "EXPIRED"] },
    });
    if (!hasWindow) result.acceptedWithoutAttendanceWindow += 1;
  }

  return result;
}
