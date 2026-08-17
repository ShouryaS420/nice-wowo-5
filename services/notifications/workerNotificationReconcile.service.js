import WorkerAppEvent from "../../models/WorkerAppEvent.js";
import WorkerNotification from "../../models/WorkerNotification.js";
import {
  upsertWorkerNotificationFromPriorityEvent,
} from "./workerNotification.service.js";

const DEFAULT_RECONCILE_LIMIT = 100;
const MAX_RECONCILE_LIMIT = 250;

function clean(value) {
  return String(value || "").trim();
}

function boundedLimit(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_RECONCILE_LIMIT;
  }

  return Math.min(
    MAX_RECONCILE_LIMIT,
    Math.max(
      1,
      Math.floor(parsed)
    )
  );
}

function shouldMarkReadFromAppEvent(
  status
) {
  return new Set([
    "SEEN",
    "ACTIONED",
    "DISMISSED",
    "EXPIRED",
  ]).has(
    clean(status).toUpperCase()
  );
}

export async function reconcileWorkerNotificationsFromAppEvents({
  workerId,
  limit = DEFAULT_RECONCILE_LIMIT,
} = {}) {
  const targetWorkerId =
    clean(workerId);

  if (!targetWorkerId) {
    return {
      checked: 0,
      created: 0,
      repaired: 0,
      skipped: 0,
      failures: 0,
    };
  }

  const rows =
    await WorkerAppEvent.find({
      workerId: targetWorkerId,
    })
      .sort({
        occurredAt: -1,
        _id: -1,
      })
      .limit(
        boundedLimit(limit)
      )
      .lean();

  const summary = {
    checked: rows.length,
    created: 0,
    repaired: 0,
    skipped: 0,
    failures: 0,
  };

  for (const row of rows) {
    const event =
      row?.payload &&
      typeof row.payload === "object"
        ? {
            ...row.payload,
            eventId:
              clean(
                row.payload.eventId
              ) ||
              clean(row.eventId),
            type:
              clean(
                row.payload.type
              ) ||
              clean(row.type),
            priority:
              clean(
                row.payload.priority
              ) ||
              clean(row.priority),
            occurredAt:
              row.payload.occurredAt ||
              row.occurredAt ||
              row.createdAt,
            expiresAt:
              row.payload.expiresAt ||
              row.expiresAt ||
              null,
          }
        : null;

    if (
      !event?.eventId ||
      !event?.type
    ) {
      summary.skipped += 1;
      continue;
    }

    try {
      const result =
        await upsertWorkerNotificationFromPriorityEvent({
          workerId:
            targetWorkerId,
          event,
          sourceRecordId:
            row._id,
        });

      if (
        result?.notification?.notificationId
      ) {
        if (result.created) {
          summary.created += 1;
        } else {
          summary.repaired += 1;
        }

        if (
          shouldMarkReadFromAppEvent(
            row.status
          ) &&
          !result.notification.isRead
        ) {
          await WorkerNotification.updateOne(
            {
              notificationId:
                result.notification.notificationId,
              workerId:
                targetWorkerId,
              isRead: false,
            },
            {
              $set: {
                isRead: true,
                readAt:
                  row.seenAt ||
                  row.actionedAt ||
                  row.dismissedAt ||
                  row.updatedAt ||
                  new Date(),
              },
            }
          );
        }
      } else {
        summary.skipped += 1;
      }
    } catch (error) {
      summary.failures += 1;

      console.error(
        "[WorkerNotification] reconciliation failed:",
        {
          workerId:
            targetWorkerId,
          eventId:
            clean(
              row?.eventId
            ),
          type:
            clean(
              row?.type
            ),
          error:
            error?.message ||
            String(error),
        }
      );
    }
  }

  return summary;
}
