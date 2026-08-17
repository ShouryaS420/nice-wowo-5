import WorkerAppEvent from "../../models/WorkerAppEvent.js";
import { getIO } from "./socket.js";
import {
  WORKER_JOB_ALERT_ACTIONS,
  WORKER_JOB_ALERT_CONTRACT_VERSION,
  WORKER_JOB_ALERT_TYPES,
  buildWorkerJobAlertEventId,
} from "./workerJobAlertContract.js";

const WORKER_APP_EVENT_NAME = "worker:app-event";

function cleanId(value) {
  if (value === null || value === undefined) return "";
  return String(value);
}

export function emitWorkerAppEvent(io, workerId, event = {}) {
  const targetWorkerId = cleanId(workerId);
  const eventId = cleanId(event.eventId);

  let socket = io;
  if (!socket) {
    try {
      socket = getIO();
    } catch {
      socket = null;
    }
  }

  if (!socket || !targetWorkerId || !eventId) {
    return { emitted: false, reason: "INVALID_EVENT_TARGET" };
  }

  const payload = {
    ...(event.contractVersion ? { contractVersion: event.contractVersion } : {}),
    eventId,
    persistedEventId: cleanId(event.persistedEventId || eventId),
    type: String(event.type || "GENERIC").trim().toUpperCase(),
    priority: event.priority || "NORMAL",
    occurredAt: event.occurredAt || new Date().toISOString(),
    expiresAt: event.expiresAt || null,
    data: event.data && typeof event.data === "object" ? event.data : {},
    presentation: event.presentation && typeof event.presentation === "object" ? event.presentation : {},
    attendanceWindow:
      event.attendanceWindow && typeof event.attendanceWindow === "object"
        ? event.attendanceWindow
        : null,
    actions: Array.isArray(event.actions) ? event.actions : [],
    metadata: event.metadata && typeof event.metadata === "object" ? event.metadata : {},
  };

  socket.to(`worker:${targetWorkerId}`).emit(WORKER_APP_EVENT_NAME, payload);

  return {
    emitted: true,
    room: `worker:${targetWorkerId}`,
    eventName: WORKER_APP_EVENT_NAME,
    payload,
  };
}

function getISTDateKeyForWorkerEvent(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function approvalDateRelation(dateKey, now = new Date()) {
  const current = getISTDateKeyForWorkerEvent(now);
  const target = String(dateKey || "");
  if (!target) return "UNKNOWN";
  if (target < current) return "PAST";
  if (target > current) return "FUTURE";
  return "TODAY";
}

export function buildAttendanceApprovedAppEvent({ request, authorization }) {
  const requestId = cleanId(request?._id);
  const authorizationId = cleanId(authorization?._id);
  const schedule = request?.requestSchedule || {};
  const location = authorization?.approvedLocationSnapshot || {};
  const approvedDateKey =
    authorization?.approvedDateKey ||
    request?.adminReview?.approvedDateKey ||
    schedule?.targetDateKey ||
    request?.requestedDateKey ||
    "";
  const dateRelation = approvalDateRelation(approvedDateKey);
  const checkInCloseAt =
    authorization?.checkInCloseAt || schedule?.checkInCloseAt || null;
  const checkInCloseMs = checkInCloseAt
    ? new Date(checkInCloseAt).getTime()
    : NaN;
  const checkInWindowExpired =
    Number.isFinite(checkInCloseMs) && Date.now() > checkInCloseMs;

  return {
    eventId: `attendance-approved:${requestId}:${authorizationId}`,
    type: "ATTENDANCE_APPROVED",
    priority: "HIGH",
    occurredAt: request?.adminReview?.reviewedAt || new Date().toISOString(),
    expiresAt: authorization?.expiresAt || schedule?.checkoutCloseAt || null,
    data: {
      requestId,
      authorizationId,
      approvedDateKey,
      shiftCode:
        authorization?.shiftCode ||
        request?.adminReview?.shiftCode ||
        schedule?.shiftCode ||
        "",
      checkInOpenAt:
        authorization?.checkInOpenAt || schedule?.checkInOpenAt || null,
      checkInCloseAt,
      checkoutOpenAt:
        authorization?.checkoutOpenAt || schedule?.checkoutOpenAt || null,
      checkoutCloseAt:
        authorization?.checkoutCloseAt || schedule?.checkoutCloseAt || null,
      isNextDay: dateRelation === "FUTURE",
      isToday: dateRelation === "TODAY",
      dateRelation,
      checkInWindowExpired,
      requestTiming: schedule?.requestTiming || "",
      siteName: location?.name || "",
      siteAddress: location?.address || "",
    },
  };
}

export function buildAttendanceRejectedAppEvent({ request, reason = "" }) {
  const requestId = cleanId(request?._id);
  const reviewedAt = request?.adminReview?.reviewedAt || new Date().toISOString();

  return {
    eventId: `attendance-rejected:${requestId}:${new Date(reviewedAt).getTime()}`,
    type: "ATTENDANCE_REJECTED",
    priority: "HIGH",
    occurredAt: reviewedAt,
    expiresAt: request?.expiresAt || null,
    data: {
      requestId,
      requestedDateKey: request?.requestedDateKey || "",
      reason: String(reason || request?.adminReview?.note || "").trim(),
      isNextDay: Boolean(request?.requestSchedule?.isNextDay),
    },
  };
}


function valueOrEmpty(value) {
  return value === null || value === undefined ? "" : value;
}

export function buildWorkerPoolOfferAppEvent({
  offer,
  pool,
  job = null,
  workOrder = null,
} = {}) {
  const offerId = cleanId(offer?._id || offer?.offerId);
  const workerId = cleanId(offer?.workerId);
  const poolId = cleanId(offer?.poolId || pool?._id);
  const executionJobId = cleanId(
    offer?.executionJobId || pool?.executionJobId || job?._id
  );
  const workOrderId = cleanId(
    offer?.workOrderId || pool?.workOrderId || workOrder?._id
  );
  const sourceType = String(
    offer?.sourceType || pool?.sourceType || "WORK_ORDER"
  ).trim().toUpperCase();

  const title =
    pool?.workTitle ||
    job?.title ||
    workOrder?.title ||
    workOrder?.workTitle ||
    "New work available";

  const site = pool?.siteSnapshot || job?.siteSnapshot || {};
  const location =
    site?.area ||
    site?.city ||
    site?.address ||
    job?.workLocation?.locationLabel ||
    job?.geoLocation?.formattedAddress ||
    "";

  const roleName =
    offer?.roleName ||
    (pool?.roles || []).find(
      (role) => cleanId(role?._id) === cleanId(offer?.roleId)
    )?.roleName ||
    "Work role";

  const paymentSnapshot =
    offer?.paymentSnapshot ||
    offer?.workerPaymentSnapshot ||
    {};

  return {
    workerId,
    event: {
      contractVersion: WORKER_JOB_ALERT_CONTRACT_VERSION,
      eventId: buildWorkerJobAlertEventId(WORKER_JOB_ALERT_TYPES.OFFERED, offerId),
      type: WORKER_JOB_ALERT_TYPES.OFFERED,
      priority: "CRITICAL",
      occurredAt: offer?.offeredAt || offer?.createdAt || new Date().toISOString(),
      expiresAt: offer?.expiresAt || null,
      data: {
        offerId,
        poolId,
        sourceType,
        executionJobId,
        workOrderId,
        title,
        workType: title,
        roleName,
        siteName:
          site?.siteName ||
          site?.name ||
          site?.projectName ||
          location,
        siteAddress:
          site?.address ||
          job?.geoLocation?.formattedAddress ||
          "",
        tradeKey: valueOrEmpty(offer?.tradeKey),
        roleKey: valueOrEmpty(offer?.roleKey),
        location,
        address: site?.address || job?.geoLocation?.formattedAddress || "",
        city: site?.city || pool?.cityKey || "",
        distanceKm:
          offer?.distanceSnapshot?.distanceKm ??
          offer?.distanceSnapshot?.km ??
          null,
        targetAmountPerWorker:
          paymentSnapshot?.targetAmountPerWorker ??
          paymentSnapshot?.agreedTargetAmount ??
          offer?.targetAmountPerWorker ??
          null,
        referenceDailyRate:
          paymentSnapshot?.referenceDailyRate ??
          paymentSnapshot?.hajariRate ??
          null,
        startAt:
          pool?.workWindow?.startAt ||
          job?.target?.startAt ||
          null,
        reportAt:
          pool?.workWindow?.reportAt ||
          pool?.workWindow?.startAt ||
          job?.target?.startAt ||
          null,
        endAt:
          pool?.workWindow?.endAt ||
          job?.target?.deadlineAt ||
          null,
        expiresAt: offer?.expiresAt || null,
        canDecline: false,
      },
      presentation: {
        template: "WORKER_POOL_OFFER_OPPORTUNITY",
        title: "A new work opportunity is available",
        message: "This job matches your work profile. Review the role, site, reporting time and earning details before accepting.",
        notification: {
          title: "New work opportunity",
          body: location
            ? `${roleName} work is available at ${location}.`
            : `${roleName} work is available.`,
        },
        primaryCta: "Accept job",
        secondaryCta: "View job",
        dismissCta: "Not now",
      },
      actions: [
        {
          key: WORKER_JOB_ALERT_ACTIONS.ACCEPT_JOB,
          deepLink: `warkr://worker-pool/offers/${offerId}/accept`,
          data: { offerId, poolId, executionJobId, workOrderId },
        },
        {
          key: WORKER_JOB_ALERT_ACTIONS.VIEW_JOB,
          deepLink: `warkr://worker-pool/offers/${offerId}`,
          data: { offerId, poolId, executionJobId, workOrderId },
        },
        {
          key: WORKER_JOB_ALERT_ACTIONS.DISMISS,
          data: { offerId },
        },
      ],
      metadata: {
        domain: "WORKER_JOB_ALERT",
        sourceType,
        overlayTemplate: "WORKER_POOL_OFFER_OPPORTUNITY",
        soundPolicy: "WORKER_POOL_OFFER_OPPORTUNITY",
        notificationPolicy: "WORKER_POOL_OFFER",
        canDecline: false,
        offerStatus: String(offer?.status || "OFFERED").toUpperCase(),
        contractVersion: WORKER_JOB_ALERT_CONTRACT_VERSION,
      },
    },
  };
}



export function buildWorkerPoolOfferAcceptedAppEvent({
  offer,
  pool,
  job = null,
  assignment = null,
} = {}) {
  const offerId = cleanId(offer?._id || offer?.offerId);
  const workerId = cleanId(offer?.workerId);
  const poolId = cleanId(offer?.poolId || pool?._id);
  const executionJobId = cleanId(offer?.executionJobId || pool?.executionJobId || job?._id);
  const acceptedAt = offer?.acceptedAt || new Date().toISOString();
  const site = pool?.siteSnapshot || job?.siteSnapshot || offer?.acceptanceSnapshot?.attendanceLocationSnapshot || {};
  const startAt = pool?.workWindow?.startAt || job?.target?.startAt || offer?.acceptanceSnapshot?.shiftSnapshot?.startAt || null;
  const reportAt = pool?.workWindow?.reportAt || offer?.acceptanceSnapshot?.shiftSnapshot?.reportAt || startAt || null;
  const endAt = pool?.workWindow?.endAt || job?.target?.endAt || offer?.acceptanceSnapshot?.shiftSnapshot?.endAt || null;
  const supervisorName =
    assignment?.supervisorSnapshot?.name ||
    assignment?.supervisorName ||
    job?.supervisorSnapshot?.name ||
    "";

  return {
    workerId,
    event: {
      contractVersion: WORKER_JOB_ALERT_CONTRACT_VERSION,
      eventId: buildWorkerJobAlertEventId(WORKER_JOB_ALERT_TYPES.ACCEPTED, offerId),
      type: WORKER_JOB_ALERT_TYPES.ACCEPTED,
      priority: "HIGH",
      occurredAt: acceptedAt,
      expiresAt: startAt || null,
      data: {
        offerId,
        poolId,
        executionJobId,
        assignmentId: cleanId(assignment?._id),
        title: pool?.workTitle || job?.title || "Job accepted",
        roleName: offer?.roleName || "",
        siteName: site?.name || site?.area || "",
        siteAddress: site?.address || job?.geoLocation?.formattedAddress || "",
        startAt,
        reportAt,
        endAt,
        supervisorName,
        acceptedAt,
      },
      presentation: {
        template: "WORKER_POOL_OFFER_ACCEPTED_CONFIRMED",
        title: "Your work is confirmed",
        message: "Your job has been accepted and confirmed. Review the site, reporting time and supervisor details.",
        primaryCta: "View job",
        secondaryCta: "Open Warkr",
        dismissCta: "Close",
        notification: {
          title: "Work confirmed",
          body: site?.name
            ? `Your Warkr job at ${site.name} is confirmed.`
            : "Your Warkr job is confirmed.",
        },
      },
      actions: [
        {
          key: WORKER_JOB_ALERT_ACTIONS.VIEW_JOB,
          deepLink: `warkr://jobs/${executionJobId}`,
          data: { offerId, poolId, executionJobId },
        },
        {
          key: WORKER_JOB_ALERT_ACTIONS.OPEN_WARKR,
          deepLink: "warkr://home",
          data: { offerId, executionJobId },
        },
        { key: WORKER_JOB_ALERT_ACTIONS.DISMISS, data: { offerId } },
      ],
      metadata: {
        domain: "WORKER_JOB_ALERT",
        overlayTemplate: "WORKER_POOL_OFFER_ACCEPTED_CONFIRMED",
        soundPolicy: "WORKER_POOL_OFFER_ACCEPTED_CONFIRMED",
        notificationPolicy: "WORKER_POOL_OFFER_ACCEPTED",
        canDecline: false,
        offerStatus: "ACCEPTED",
        contractVersion: WORKER_JOB_ALERT_CONTRACT_VERSION,
      },
    },
  };
}

export async function publishWorkerPoolOfferAcceptedAppEvent({
  io = null,
  offer,
  pool,
  job = null,
  assignment = null,
} = {}) {
  const built = buildWorkerPoolOfferAcceptedAppEvent({
    offer,
    pool,
    job,
    assignment,
  });

  if (!built.workerId || !built.event.data.offerId) {
    return {
      published: false,
      reason: "INVALID_WORKER_POOL_OFFER_ACCEPTED_EVENT",
    };
  }

  const result = await publishWorkerAppEvent(io, built.workerId, built.event);
  return { published: true, ...result };
}

export async function publishWorkerPoolOfferAppEvent({
  io = null,
  offer,
  pool,
  job = null,
  workOrder = null,
} = {}) {
  const built = buildWorkerPoolOfferAppEvent({
    offer,
    pool,
    job,
    workOrder,
  });

  if (!built.workerId || !built.event.data.offerId) {
    return {
      published: false,
      reason: "INVALID_WORKER_POOL_OFFER_EVENT",
    };
  }

  const result = await publishWorkerAppEvent(
    io,
    built.workerId,
    built.event
  );

  return {
    published: true,
    ...result,
  };
}

export async function publishWorkerPoolOfferBatch({
  io = null,
  offers = [],
  pool,
  job = null,
  workOrder = null,
} = {}) {
  const results = await Promise.allSettled(
    (offers || []).map((offer) =>
      publishWorkerPoolOfferAppEvent({
        io,
        offer,
        pool,
        job,
        workOrder,
      })
    )
  );

  return {
    attempted: results.length,
    published: results.filter(
      (result) =>
        result.status === "fulfilled" &&
        result.value?.published
    ).length,
    failed: results.filter(
      (result) => result.status === "rejected"
    ).length,
  };
}

export async function persistWorkerAppEvent(workerId, event = {}) {
  const targetWorkerId = cleanId(workerId);
  const eventId = cleanId(event.eventId);
  if (!targetWorkerId || !eventId) {
    const error = new Error("Worker app event target is invalid");
    error.code = "INVALID_WORKER_APP_EVENT";
    throw error;
  }

  const payload = {
    ...(event.contractVersion ? { contractVersion: event.contractVersion } : {}),
    eventId,
    persistedEventId: cleanId(event.persistedEventId || eventId),
    type: String(event.type || "GENERIC").trim().toUpperCase(),
    priority: String(event.priority || "NORMAL").trim().toUpperCase(),
    occurredAt: event.occurredAt || new Date().toISOString(),
    expiresAt: event.expiresAt || null,
    data: event.data && typeof event.data === "object" ? event.data : {},
    presentation: event.presentation && typeof event.presentation === "object" ? event.presentation : {},
    actions: Array.isArray(event.actions) ? event.actions : [],
    metadata: event.metadata && typeof event.metadata === "object" ? event.metadata : {},
  };

  const priorityWeight = { LOW: 10, NORMAL: 20, HIGH: 40, CRITICAL: 80 }[payload.priority] || 20;

  return WorkerAppEvent.findOneAndUpdate(
    { eventId },
    {
      $setOnInsert: {
        workerId: targetWorkerId,
        eventId,
        type: payload.type,
        priority: payload.priority,
        priorityWeight,
        payload,
        occurredAt: new Date(payload.occurredAt),
        expiresAt: payload.expiresAt ? new Date(payload.expiresAt) : null,
        status: "CREATED",
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
}

export async function publishWorkerAppEvent(io, workerId, event = {}) {
  const record = await persistWorkerAppEvent(workerId, event);
  const emission = emitWorkerAppEvent(io, workerId, record.payload);

  if (emission.emitted) {
    await WorkerAppEvent.updateOne(
      { _id: record._id, status: { $in: ["CREATED", "DELIVERED"] } },
      { $set: { status: "DELIVERED", deliveredAt: new Date(), deliverySource: "SOCKET" } }
    );
  }

  return { record, emission };
}
