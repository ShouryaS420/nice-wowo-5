import WorkerNotification from "../../models/WorkerNotification.js";

export const WORKER_NOTIFICATION_RETENTION_POLICY_VERSION =
  "2026.08.phase11.v1";

export const WORKER_NOTIFICATION_RETENTION_POLICY =
  Object.freeze({
    activeReadRetentionDays: 180,
    expiredGraceDays: 30,
    archiveBatchSize: 500,
    hardDeleteEnabled: false,
  });

function subtractDays(date, days) {
  const copy = new Date(date);
  copy.setUTCDate(
    copy.getUTCDate() -
      Math.max(0, Number(days || 0))
  );
  return copy;
}

export function buildWorkerNotificationRetentionQuery({
  now = new Date(),
} = {}) {
  const readCutoff = subtractDays(
    now,
    WORKER_NOTIFICATION_RETENTION_POLICY.activeReadRetentionDays
  );

  const expiredCutoff = subtractDays(
    now,
    WORKER_NOTIFICATION_RETENTION_POLICY.expiredGraceDays
  );

  return {
    isArchived: false,
    $or: [
      {
        isRead: true,
        occurredAt: { $lt: readCutoff },
      },
      {
        expiresAt: {
          $ne: null,
          $lt: expiredCutoff,
        },
      },
    ],
  };
}

export async function previewWorkerNotificationRetention({
  now = new Date(),
} = {}) {
  const query =
    buildWorkerNotificationRetentionQuery({ now });

  const eligibleCount =
    await WorkerNotification.countDocuments(query);

  return {
    policyVersion:
      WORKER_NOTIFICATION_RETENTION_POLICY_VERSION,
    hardDeleteEnabled: false,
    eligibleCount,
  };
}

export async function archiveWorkerNotificationsByRetention({
  now = new Date(),
  limit =
    WORKER_NOTIFICATION_RETENTION_POLICY.archiveBatchSize,
  dryRun = true,
} = {}) {
  const query =
    buildWorkerNotificationRetentionQuery({ now });

  const safeLimit = Math.min(
    2000,
    Math.max(1, Number(limit || 1))
  );

  const rows =
    await WorkerNotification.find(query)
      .sort({ occurredAt: 1, _id: 1 })
      .select("_id")
      .limit(safeLimit)
      .lean();

  const ids = rows.map((row) => row._id);

  if (dryRun || ids.length === 0) {
    return {
      policyVersion:
        WORKER_NOTIFICATION_RETENTION_POLICY_VERSION,
      dryRun: Boolean(dryRun),
      eligibleInBatch: ids.length,
      archivedCount: 0,
      hardDeleteEnabled: false,
    };
  }

  const result =
    await WorkerNotification.updateMany(
      {
        _id: { $in: ids },
        isArchived: false,
      },
      {
        $set: {
          isArchived: true,
          archivedAt: now,
          isRead: true,
          readAt: now,
        },
      }
    );

  return {
    policyVersion:
      WORKER_NOTIFICATION_RETENTION_POLICY_VERSION,
    dryRun: false,
    eligibleInBatch: ids.length,
    archivedCount:
      Number(result.modifiedCount || 0),
    hardDeleteEnabled: false,
  };
}
