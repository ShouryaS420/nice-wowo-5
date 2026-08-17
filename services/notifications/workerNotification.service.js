import mongoose from "mongoose";
import WorkerNotification from "../../models/WorkerNotification.js";
import {
  deriveWorkerNotificationTargetDateKey,
  deriveWorkerNotificationThreadKey,
  getWorkerNotificationTypeConfig,
  normalizeWorkerNotificationType,
} from "./workerNotificationTaxonomy.service.js";

function clean(value) { return String(value || "").trim(); }
function normalizePriority(value) {
  const priority = clean(value).toUpperCase();
  return ["LOW", "NORMAL", "HIGH", "CRITICAL"].includes(priority) ? priority : "NORMAL";
}
function safeDate(value, fallback = new Date()) {
  if (!value) return fallback;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : fallback;
}
function sanitizeActions(actions = []) {
  if (!Array.isArray(actions)) return [];
  return actions
    .filter((action) => action && typeof action === "object")
    .map((action) => ({
      key: clean(action.key).toUpperCase(),
      labelKey: clean(action.labelKey),
      label: clean(action.label),
      deepLink: clean(action.deepLink),
      data: action.data && typeof action.data === "object" ? action.data : {},
    }))
    .filter((action) => action.key || action.deepLink)
    .slice(0, 4);
}
function notificationCopyFromEvent(event = {}) {
  const presentation = event.presentation && typeof event.presentation === "object" ? event.presentation : {};
  const data = event.data && typeof event.data === "object" ? event.data : {};
  const notification = presentation.notification && typeof presentation.notification === "object" ? presentation.notification : {};
  return {
    title: clean(presentation.title) || clean(data.localizedTitle) || clean(notification.title) || "Warkr update",
    message: clean(presentation.message) || clean(data.localizedMessage) || clean(notification.body) || "",
    status: clean(presentation.status) || clean(data.localizedStatus),
    template: clean(presentation.template) || clean(event.metadata?.overlayTemplate),
  };
}
function sourceRecordObjectId(value) {
  if (!value) return null;
  return mongoose.isValidObjectId(value) ? new mongoose.Types.ObjectId(value) : null;
}


export function serializeWorkerNotification(row) {
  if (!row) return null;

  const source =
    typeof row.toObject === "function"
      ? row.toObject()
      : row;

  return {
    id: clean(source._id),
    notificationId: clean(source.notificationId),
    businessKey: clean(source.businessKey),
    threadKey: clean(source.threadKey),
    source:
      source.source && typeof source.source === "object"
        ? source.source
        : {},
    delivery:
      source.delivery && typeof source.delivery === "object"
        ? source.delivery
        : {},
    type: clean(source.type).toUpperCase(),
    category: clean(source.category).toUpperCase(),
    priority: normalizePriority(source.priority),
    title: clean(source.title),
    message: clean(source.message),
    iconKey: clean(source.iconKey) || "notification",
    accentKey: clean(source.accentKey) || "neutral",
    presentation:
      source.presentation &&
      typeof source.presentation === "object"
        ? source.presentation
        : {},
    actions: Array.isArray(source.actions)
      ? source.actions
      : [],
    data:
      source.data && typeof source.data === "object"
        ? source.data
        : {},
    metadata:
      source.metadata &&
      typeof source.metadata === "object"
        ? source.metadata
        : {},
    targetDateKey: clean(source.targetDateKey),
    occurredAt: source.occurredAt || null,
    expiresAt: source.expiresAt || null,
    isRead: Boolean(source.isRead),
    readAt: source.readAt || null,
    isArchived: Boolean(source.isArchived),
    archivedAt: source.archivedAt || null,
    createdAt: source.createdAt || null,
    updatedAt: source.updatedAt || null,
  };
}

export function buildWorkerNotificationFromPriorityEvent({ workerId, event, sourceRecordId = null } = {}) {
  const targetWorkerId = clean(workerId);
  const eventId = clean(event?.eventId);
  if (!targetWorkerId || !eventId) {
    const error = new Error("Worker notification priority source is invalid");
    error.code = "INVALID_WORKER_NOTIFICATION_SOURCE";
    throw error;
  }
  const type = normalizeWorkerNotificationType(event?.type);
  const config = getWorkerNotificationTypeConfig(type);
  const data = event?.data && typeof event.data === "object" ? event.data : {};
  const metadata = event?.metadata && typeof event.metadata === "object" ? event.metadata : {};
  const copy = notificationCopyFromEvent(event);
  return {
    notificationId: `worker-notification:${eventId}`,
    workerId: targetWorkerId,
    businessKey: `PRIORITY:${eventId}`,
    threadKey: deriveWorkerNotificationThreadKey(type, data, metadata),
    source: {
      kind: "PRIORITY_EVENT",
      eventId,
      recordId: sourceRecordObjectId(sourceRecordId),
      sourceType: type,
      transportGroup: "PRIORITY",
      origin: "WORKER_PRIORITY_ALERT_DISPATCHER",
    },
    type,
    category: config.category,
    priority: normalizePriority(event?.priority),
    title: copy.title,
    message: copy.message,
    iconKey: config.iconKey,
    accentKey: config.accentKey,
    presentation: { status: copy.status, template: copy.template, imageUrl: clean(event?.presentation?.imageUrl) },
    actions: sanitizeActions(event?.actions),
    data,
    metadata,
    delivery: {
      desiredPresentations: [
        "PRIORITY_OVERLAY",
        "ANDROID_NOTIFICATION",
        "IN_APP_NOTIFICATION",
      ],
      channels: {
        inApp: {
          persisted: true,
          persistedAt: new Date(),
        },
      },
    },
    targetDateKey: deriveWorkerNotificationTargetDateKey(data),
    occurredAt: safeDate(event?.occurredAt),
    expiresAt: event?.expiresAt ? safeDate(event.expiresAt, null) : null,
    lastSyncedAt: new Date(),
  };
}

export async function upsertWorkerNotificationFromPriorityEvent({ workerId, event, sourceRecordId = null } = {}) {
  const snapshot = buildWorkerNotificationFromPriorityEvent({ workerId, event, sourceRecordId });
  const filter = { workerId: snapshot.workerId, businessKey: snapshot.businessKey };
  const result = await WorkerNotification.updateOne(
    filter,
    {
      $set: {
        source: snapshot.source,
        type: snapshot.type,
        category: snapshot.category,
        priority: snapshot.priority,
        title: snapshot.title,
        message: snapshot.message,
        iconKey: snapshot.iconKey,
        accentKey: snapshot.accentKey,
        presentation: snapshot.presentation,
        actions: snapshot.actions,
        data: snapshot.data,
        metadata: snapshot.metadata,
        delivery: snapshot.delivery,
        targetDateKey: snapshot.targetDateKey,
        occurredAt: snapshot.occurredAt,
        expiresAt: snapshot.expiresAt,
        lastSyncedAt: snapshot.lastSyncedAt,
      },
      $setOnInsert: {
        notificationId: snapshot.notificationId,
        workerId: snapshot.workerId,
        businessKey: snapshot.businessKey,
        threadKey: snapshot.threadKey,
        isRead: false,
        readAt: null,
        isArchived: false,
        archivedAt: null,
      },
    },
    { upsert: true }
  );
  const notification = await WorkerNotification.findOne(filter);
  return { created: Boolean(result.upsertedCount), deduplicated: !result.upsertedCount, notification };
}


function safeBusinessToken(value) {
  return clean(value)
    .toUpperCase()
    .replace(/[^A-Z0-9:_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function deriveNormalPushEntityKey(data = {}) {
  const candidates = [
    data.notificationKey,
    data.businessKey,
    data.offerId,
    data.executionJobId,
    data.attendanceWindowId,
    data.attendanceSessionId,
    data.requestId,
    data.authorizationId,
    data.incidentId,
    data.siteId,
  ];

  for (const candidate of candidates) {
    const value = safeBusinessToken(candidate);
    if (value) return value;
  }

  return "";
}

export function buildWorkerNotificationFromNormalPush({
  workerId,
  type,
  title,
  body,
  data = {},
  dateKey = "",
  dispatchOrdinal = 1,
  occurredAt = new Date(),
  sourceOrigin = "VENDOR_NOTIFICATION_SERVICE",
} = {}) {
  const targetWorkerId = clean(workerId);
  const normalizedType = normalizeWorkerNotificationType(type);

  if (!targetWorkerId || !normalizedType) {
    const error = new Error("Worker normal notification source is invalid");
    error.code = "INVALID_WORKER_NORMAL_NOTIFICATION_SOURCE";
    throw error;
  }

  const config = getWorkerNotificationTypeConfig(normalizedType);
  const entityKey = deriveNormalPushEntityKey(data);
  const normalizedDateKey =
    safeBusinessToken(dateKey) ||
    new Date().toISOString().slice(0, 10);
  const ordinal = Math.max(1, Number(dispatchOrdinal || 1));

  const businessKey = [
    "NORMAL",
    safeBusinessToken(normalizedType),
    normalizedDateKey,
    entityKey || "GENERAL",
    String(ordinal),
  ].join(":");

  return {
    notificationId: `worker-notification:${businessKey.toLowerCase()}`,
    workerId: targetWorkerId,
    businessKey,
    threadKey: deriveWorkerNotificationThreadKey(normalizedType, data, {}),
    source: {
      kind: "NORMAL_PUSH",
      eventId: "",
      recordId: null,
      sourceType: normalizedType,
      transportGroup: "NORMAL",
      origin: clean(sourceOrigin),
    },
    type: normalizedType,
    category: config.category,
    priority: normalizePriority(data.priority || "NORMAL"),
    title: clean(title) || "Warkr update",
    message: clean(body),
    iconKey: config.iconKey,
    accentKey: config.accentKey,
    presentation: {
      status: clean(data.status),
      template: clean(data.template),
      imageUrl: clean(data.imageUrl),
    },
    actions: sanitizeActions(data.actions),
    data: data && typeof data === "object" ? data : {},
    metadata: {
      sourceNotificationType: normalizedType,
      transportOrigin: clean(sourceOrigin),
    },
    delivery: {
      desiredPresentations: [
        "ANDROID_NOTIFICATION",
        "IN_APP_NOTIFICATION",
      ],
      channels: {
        inApp: {
          persisted: true,
          persistedAt: new Date(),
        },
      },
    },
    targetDateKey: deriveWorkerNotificationTargetDateKey(data),
    occurredAt: safeDate(occurredAt),
    expiresAt: data.expiresAt ? safeDate(data.expiresAt, null) : null,
    lastSyncedAt: new Date(),
  };
}

export async function upsertWorkerNotificationFromNormalPush(input = {}) {
  const snapshot = buildWorkerNotificationFromNormalPush(input);
  const filter = {
    workerId: snapshot.workerId,
    businessKey: snapshot.businessKey,
  };

  const result = await WorkerNotification.updateOne(
    filter,
    {
      $set: {
        source: snapshot.source,
        type: snapshot.type,
        category: snapshot.category,
        priority: snapshot.priority,
        title: snapshot.title,
        message: snapshot.message,
        iconKey: snapshot.iconKey,
        accentKey: snapshot.accentKey,
        presentation: snapshot.presentation,
        actions: snapshot.actions,
        data: snapshot.data,
        metadata: snapshot.metadata,
        delivery: snapshot.delivery,
        targetDateKey: snapshot.targetDateKey,
        occurredAt: snapshot.occurredAt,
        expiresAt: snapshot.expiresAt,
        lastSyncedAt: snapshot.lastSyncedAt,
      },
      $setOnInsert: {
        notificationId: snapshot.notificationId,
        workerId: snapshot.workerId,
        businessKey: snapshot.businessKey,
        threadKey: snapshot.threadKey,
        isRead: false,
        readAt: null,
        isArchived: false,
        archivedAt: null,
      },
    },
    { upsert: true }
  );

  const notification = await WorkerNotification.findOne(filter);

  return {
    created: Boolean(result.upsertedCount),
    deduplicated: !result.upsertedCount,
    notification,
  };
}

export async function recordWorkerNotificationDelivery({
  notificationId,
  channel,
  attempted = true,
  success = false,
  emitted = false,
  sent = false,
  successCount = 0,
  failureCount = 0,
  reason = "",
  errorCode = "",
  at = new Date(),
} = {}) {
  const id = clean(notificationId);
  const normalizedChannel = clean(channel);
  const allowed = new Set(["realtime", "socket", "fcm", "normalPush"]);

  if (!id || !allowed.has(normalizedChannel)) {
    return { updated: false, reason: "INVALID_NOTIFICATION_DELIVERY_CHANNEL" };
  }

  const prefix = `delivery.channels.${normalizedChannel}`;
  const set = {
    "delivery.lastAttemptAt": at,
    [`${prefix}.attempted`]: Boolean(attempted),
    [`${prefix}.attemptedAt`]: at,
  };

  if (normalizedChannel === "realtime") {
    set[`${prefix}.emitted`] = Boolean(emitted);
    set[`${prefix}.emittedAt`] = emitted ? at : null;
    set[`${prefix}.reason`] = clean(reason);
  }
  if (normalizedChannel === "socket") {
    set[`${prefix}.success`] = Boolean(success);
  }
  if (normalizedChannel === "fcm") {
    set[`${prefix}.successCount`] = Math.max(0, Number(successCount || 0));
    set[`${prefix}.failureCount`] = Math.max(0, Number(failureCount || 0));
    set[`${prefix}.errorCode`] = clean(errorCode);
  }
  if (normalizedChannel === "normalPush") {
    set[`${prefix}.sent`] = Boolean(sent);
    set[`${prefix}.errorCode`] = clean(errorCode);
  }

  const result = await WorkerNotification.updateOne(
    { notificationId: id },
    { $set: set }
  );

  return { updated: Number(result.matchedCount || 0) > 0 };
}


export async function countWorkerUnreadNotifications(workerId) {
  const targetWorkerId = clean(workerId);
  if (!targetWorkerId) return 0;
  return WorkerNotification.countDocuments({ workerId: targetWorkerId, isRead: false, isArchived: false });
}
