import {
  countWorkerUnreadNotifications,
  serializeWorkerNotification,
} from "./workerNotification.service.js";
import { getIO } from "../realtime/socket.js";

export const WORKER_NOTIFICATION_REALTIME_EVENT =
  "worker:notification:new";

export const WORKER_NOTIFICATION_REALTIME_CONTRACT_VERSION = 1;

function clean(value) {
  return String(value || "").trim();
}

export async function emitWorkerNotificationRealtime({
  workerId,
  notification,
  operation = "UPDATED",
  io = null,
} = {}) {
  const targetWorkerId = clean(workerId);
  const serialized =
    serializeWorkerNotification(notification);

  if (
    !targetWorkerId ||
    !serialized?.notificationId
  ) {
    return {
      emitted: false,
      reason:
        "INVALID_WORKER_NOTIFICATION_REALTIME_TARGET",
    };
  }

  let socket = io;
  if (!socket) {
    try {
      socket = getIO();
    } catch {
      socket = null;
    }
  }

  if (!socket) {
    return {
      emitted: false,
      reason: "SOCKET_IO_NOT_INITIALIZED",
    };
  }

  const unreadCount =
    await countWorkerUnreadNotifications(
      targetWorkerId
    );

  const envelope = {
    contractVersion:
      WORKER_NOTIFICATION_REALTIME_CONTRACT_VERSION,
    eventName:
      WORKER_NOTIFICATION_REALTIME_EVENT,
    operation:
      clean(operation).toUpperCase() === "CREATED"
        ? "CREATED"
        : "UPDATED",
    notification: serialized,
    unreadCount,
    emittedAt: new Date().toISOString(),
  };

  socket
    .to(`worker:${targetWorkerId}`)
    .emit(
      WORKER_NOTIFICATION_REALTIME_EVENT,
      envelope
    );

  return {
    emitted: true,
    room: `worker:${targetWorkerId}`,
    eventName:
      WORKER_NOTIFICATION_REALTIME_EVENT,
    envelope,
  };
}
