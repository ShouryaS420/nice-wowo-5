import crypto from "crypto";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";

const LOCK_MS = 30_000;
const OPEN_STATUSES = ["OFFERED", "VIEWED"];

function error(message, statusCode, code, details = undefined) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  err.details = details;
  return err;
}

export async function acquireWorkerPoolOfferActionLock({
  offerId,
  workerId,
  action,
}) {
  const now = new Date();
  const token = crypto.randomUUID();
  const expiresAt = new Date(now.getTime() + LOCK_MS);
  const normalizedAction = String(action || "").trim().toUpperCase();

  const offer = await WorkerPoolOffer.findOneAndUpdate(
    {
      _id: offerId,
      workerId,
      isActive: true,
      status: { $in: OPEN_STATUSES },
      $and: [
        {
          $or: [
            { "actionLock.expiresAt": null },
            { "actionLock.expiresAt": { $exists: false } },
            { "actionLock.expiresAt": { $lte: now } },
          ],
        },
        {
          $or: [
            { expiresAt: null },
            { expiresAt: { $gt: now } },
          ],
        },
      ],
    },
    {
      $set: {
        actionLock: {
          token,
          action: normalizedAction,
          startedAt: now,
          expiresAt,
        },
      },
    },
    { new: true }
  );

  if (offer) {
    return { offer, token, expiresAt };
  }

  const current = await WorkerPoolOffer.findOne({
    _id: offerId,
    workerId,
  }).lean();

  if (!current) {
    throw error("Offer not found", 404, "OFFER_NOT_FOUND");
  }

  if (
    current.expiresAt &&
    new Date(current.expiresAt).getTime() <= now.getTime()
  ) {
    await WorkerPoolOffer.updateOne(
      {
        _id: current._id,
        status: { $in: OPEN_STATUSES },
      },
      {
        $set: {
          status: "EXPIRED",
          expiredAt: now,
          isActive: false,
        },
      }
    );
    throw error("This work offer has expired.", 410, "OFFER_EXPIRED");
  }

  if (!OPEN_STATUSES.includes(String(current.status || "").toUpperCase())) {
    throw error(
      "This offer is already closed.",
      409,
      "OFFER_ALREADY_CLOSED",
      { status: current.status }
    );
  }

  if (
    current.actionLock?.expiresAt &&
    new Date(current.actionLock.expiresAt).getTime() > now.getTime()
  ) {
    throw error(
      "This offer action is already being processed.",
      409,
      "OFFER_ACTION_IN_PROGRESS",
      {
        action: current.actionLock.action,
        retryAfterMs: Math.max(
          0,
          new Date(current.actionLock.expiresAt).getTime() - now.getTime()
        ),
      }
    );
  }

  throw error(
    "Offer state changed. Please refresh and try again.",
    409,
    "OFFER_STATE_CHANGED"
  );
}

export async function completeWorkerPoolOfferAction({
  offerId,
  workerId,
  token,
  action,
  status,
  code = "",
}) {
  return WorkerPoolOffer.updateOne(
    {
      _id: offerId,
      workerId,
      "actionLock.token": token,
    },
    {
      $set: {
        actionLock: {
          token: "",
          action: "",
          startedAt: null,
          expiresAt: null,
        },
        lastActionResult: {
          action: String(action || "").trim().toUpperCase(),
          status: String(status || "").trim().toUpperCase(),
          code: String(code || "").trim().toUpperCase(),
          completedAt: new Date(),
        },
      },
    }
  );
}

export async function releaseWorkerPoolOfferActionLock({
  offerId,
  workerId,
  token,
  action,
  code = "ACTION_FAILED",
}) {
  return completeWorkerPoolOfferAction({
    offerId,
    workerId,
    token,
    action,
    status: "FAILED",
    code,
  });
}
