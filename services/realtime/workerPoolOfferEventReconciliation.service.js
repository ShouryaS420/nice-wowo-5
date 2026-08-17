import WorkerAppEvent from "../../models/WorkerAppEvent.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";

const ACTIVE_EVENT_STATUSES = ["CREATED", "DELIVERED"];
const CLOSED_OFFER_STATUSES = [
  "ACCEPTED",
  "DECLINED",
  "EXPIRED",
  "CANCELLED",
];

export async function reconcileWorkerPoolOfferAppEvents(workerId) {
  const rows = await WorkerAppEvent.find({
    workerId,
    type: "WORKER_POOL_OFFER",
    status: { $in: ACTIVE_EVENT_STATUSES },
  })
    .select("_id eventId payload expiresAt")
    .lean();

  if (!rows.length) return { checked: 0, closed: 0 };

  const offerIds = rows
    .map((row) => row?.payload?.data?.offerId)
    .filter(Boolean);

  const offers = await WorkerPoolOffer.find({
    _id: { $in: offerIds },
    workerId,
  })
    .select("_id status isActive expiresAt")
    .lean();

  const offerMap = new Map(
    offers.map((offer) => [String(offer._id), offer])
  );

  const now = Date.now();
  const operations = [];

  for (const row of rows) {
    const offerId = String(row?.payload?.data?.offerId || "");
    const offer = offerMap.get(offerId);
    const offerStatus = String(offer?.status || "").toUpperCase();
    const expired =
      Boolean(offer?.expiresAt) &&
      new Date(offer.expiresAt).getTime() <= now;

    if (!offer || expired || offerStatus === "EXPIRED") {
      operations.push({
        updateOne: {
          filter: { _id: row._id, status: { $in: ACTIVE_EVENT_STATUSES } },
          update: { $set: { status: "EXPIRED" } },
        },
      });
      continue;
    }

    if (
      CLOSED_OFFER_STATUSES.includes(offerStatus) ||
      offer.isActive === false
    ) {
      operations.push({
        updateOne: {
          filter: { _id: row._id, status: { $in: ACTIVE_EVENT_STATUSES } },
          update: offerStatus === "ACCEPTED"
            ? {
                $set: {
                  status: "ACTIONED",
                  actionKey: "OFFER_ACCEPTED",
                  actionedAt: new Date(),
                },
                $unset: { dismissedAt: 1 },
              }
            : {
                $set: {
                  status: "DISMISSED",
                  actionKey: `OFFER_${offerStatus || "CLOSED"}`,
                  dismissedAt: new Date(),
                },
                $unset: { actionedAt: 1 },
              },
        },
      });
    }
  }

  if (operations.length) {
    await WorkerAppEvent.bulkWrite(operations, { ordered: false });
  }

  return { checked: rows.length, closed: operations.length };
}

export async function closeWorkerPoolOfferAppEvent({
  workerId,
  offerId,
  offerStatus,
}) {
  const normalized = String(offerStatus || "").toUpperCase();
  const eventId = `worker-pool-offer:${offerId}`;
  const accepted = normalized === "ACCEPTED";
  const expired = normalized === "EXPIRED";

  return WorkerAppEvent.updateOne(
    {
      workerId,
      eventId,
      status: { $in: ["CREATED", "DELIVERED", "SEEN"] },
    },
    {
      $set: accepted
        ? {
            status: "ACTIONED",
            actionedAt: new Date(),
            actionKey: "OFFER_ACCEPTED",
          }
        : expired
          ? {
              status: "EXPIRED",
              actionKey: "OFFER_EXPIRED",
            }
          : {
              status: "DISMISSED",
              dismissedAt: new Date(),
              actionKey: `OFFER_${normalized || "CLOSED"}`,
            },
    }
  );
}
