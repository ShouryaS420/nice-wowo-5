import mongoose from "mongoose";
import WorkerNotification from "../models/WorkerNotification.js";
import { serializeWorkerNotification } from "../services/notifications/workerNotification.service.js";
import { reconcileWorkerNotificationsFromAppEvents } from "../services/notifications/workerNotificationReconcile.service.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function clean(value) {
  return String(value || "").trim();
}

function boundedLimit(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(parsed)));
}

function encodeCursor(row) {
  if (!row?._id || !row?.occurredAt) return null;

  return Buffer.from(
    JSON.stringify({
      occurredAt: new Date(row.occurredAt).toISOString(),
      id: String(row._id),
    }),
    "utf8"
  ).toString("base64url");
}

function decodeCursor(value) {
  const raw = clean(value);
  if (!raw) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    );

    const occurredAt = new Date(decoded?.occurredAt);
    const id = clean(decoded?.id);

    if (
      !Number.isFinite(occurredAt.getTime()) ||
      !mongoose.isValidObjectId(id)
    ) {
      return null;
    }

    return {
      occurredAt,
      id: new mongoose.Types.ObjectId(id),
    };
  } catch {
    return null;
  }
}

function cursorFilter(cursor) {
  if (!cursor) return {};

  return {
    $or: [
      {
        occurredAt: { $lt: cursor.occurredAt },
      },
      {
        occurredAt: cursor.occurredAt,
        _id: { $lt: cursor.id },
      },
    ],
  };
}

async function unreadCount(workerId) {
  return WorkerNotification.countDocuments({
    workerId,
    isRead: false,
    isArchived: false,
  });
}

export async function listWorkerNotifications(req, res) {
  try {
    const workerId = req.vendor._id;
    const limit = boundedLimit(req.query.limit);

    /*
     * Self-heal the persistent inbox from WorkerAppEvent history before
     * reading the page. Push/overlay delivery can therefore never leave the
     * Notification Center permanently empty if an earlier WorkerNotification
     * write/realtime emit was missed.
     */
    const reconciliation =
      await reconcileWorkerNotificationsFromAppEvents({
        workerId,
        limit: 100,
      });

    const rawCursor = clean(req.query.cursor);
    const cursor = decodeCursor(rawCursor);

    if (rawCursor && !cursor) {
      return res.status(400).json({
        success: false,
        code: "INVALID_NOTIFICATION_CURSOR",
        message: "Notification cursor is invalid.",
      });
    }

    const query = {
      workerId,
      isArchived: false,
      ...cursorFilter(cursor),
    };

    const rows = await WorkerNotification.find(query)
      .sort({
        occurredAt: -1,
        _id: -1,
      })
      .limit(limit + 1)
      .lean();

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const lastRow = pageRows[pageRows.length - 1] || null;

    const count = await unreadCount(workerId);

    return res.json({
      success: true,
      data: pageRows.map(serializeWorkerNotification),
      unreadCount: count,
      pageInfo: {
        limit,
        hasMore,
        nextCursor:
          hasMore && lastRow
            ? encodeCursor(lastRow)
            : null,
      },
      reconciliation,
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    console.error(
      "[WorkerNotification] list failed:",
      error?.message || error
    );

    return res.status(500).json({
      success: false,
      code: "WORKER_NOTIFICATIONS_LIST_FAILED",
      message: "Unable to load notifications.",
    });
  }
}

export async function getWorkerNotificationUnreadCount(req, res) {
  try {
    const workerId = req.vendor._id;

    await reconcileWorkerNotificationsFromAppEvents({
      workerId,
      limit: 100,
    });

    const count = await unreadCount(workerId);

    return res.json({
      success: true,
      data: {
        unreadCount: count,
      },
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    console.error(
      "[WorkerNotification] unread count failed:",
      error?.message || error
    );

    return res.status(500).json({
      success: false,
      code: "WORKER_NOTIFICATION_UNREAD_COUNT_FAILED",
      message: "Unable to load unread notification count.",
    });
  }
}

export async function markWorkerNotificationRead(req, res) {
  try {
    const workerId = req.vendor._id;
    const notificationId = clean(req.params.notificationId);

    if (!notificationId) {
      return res.status(400).json({
        success: false,
        code: "NOTIFICATION_ID_REQUIRED",
        message: "Notification id is required.",
      });
    }

    const now = new Date();

    const row = await WorkerNotification.findOneAndUpdate(
      {
        workerId,
        notificationId,
        isArchived: false,
      },
      {
        $set: {
          isRead: true,
          readAt: now,
        },
      },
      {
        new: true,
      }
    ).lean();

    if (!row) {
      return res.status(404).json({
        success: false,
        code: "WORKER_NOTIFICATION_NOT_FOUND",
        message: "Notification was not found.",
      });
    }

    return res.json({
      success: true,
      data: serializeWorkerNotification(row),
      unreadCount: await unreadCount(workerId),
    });
  } catch (error) {
    console.error(
      "[WorkerNotification] mark read failed:",
      error?.message || error
    );

    return res.status(500).json({
      success: false,
      code: "WORKER_NOTIFICATION_MARK_READ_FAILED",
      message: "Unable to update notification.",
    });
  }
}

export async function markAllWorkerNotificationsRead(req, res) {
  try {
    const workerId = req.vendor._id;
    const now = new Date();

    const result = await WorkerNotification.updateMany(
      {
        workerId,
        isArchived: false,
        isRead: false,
      },
      {
        $set: {
          isRead: true,
          readAt: now,
        },
      }
    );

    return res.json({
      success: true,
      data: {
        matchedCount: Number(result.matchedCount || 0),
        modifiedCount: Number(result.modifiedCount || 0),
        unreadCount: 0,
      },
      serverTime: now.toISOString(),
    });
  } catch (error) {
    console.error(
      "[WorkerNotification] mark all read failed:",
      error?.message || error
    );

    return res.status(500).json({
      success: false,
      code: "WORKER_NOTIFICATION_MARK_ALL_READ_FAILED",
      message: "Unable to update notifications.",
    });
  }
}

export async function archiveWorkerNotification(req, res) {
  try {
    const workerId = req.vendor._id;
    const notificationId = clean(req.params.notificationId);
    const now = new Date();

    if (!notificationId) {
      return res.status(400).json({
        success: false,
        code: "NOTIFICATION_ID_REQUIRED",
        message: "Notification id is required.",
      });
    }

    const row = await WorkerNotification.findOneAndUpdate(
      {
        workerId,
        notificationId,
        isArchived: false,
      },
      {
        $set: {
          isArchived: true,
          archivedAt: now,
          isRead: true,
          readAt: now,
        },
      },
      {
        new: true,
      }
    ).lean();

    if (!row) {
      return res.status(404).json({
        success: false,
        code: "WORKER_NOTIFICATION_NOT_FOUND",
        message: "Notification was not found.",
      });
    }

    return res.json({
      success: true,
      data: serializeWorkerNotification(row),
      unreadCount: await unreadCount(workerId),
    });
  } catch (error) {
    console.error(
      "[WorkerNotification] archive failed:",
      error?.message || error
    );

    return res.status(500).json({
      success: false,
      code: "WORKER_NOTIFICATION_ARCHIVE_FAILED",
      message: "Unable to archive notification.",
    });
  }
}
