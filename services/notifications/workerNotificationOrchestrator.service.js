import {
  dispatchWorkerPriorityAlert,
} from "../priorityAlerts/workerPriorityAlertDispatcher.service.js";
import {
  dispatchWorkerInAppNotification,
} from "./workerInAppNotificationDispatch.service.js";

export async function dispatchWorkerNotification({
  io = null,
  workerId,
  event,
  sendSocket = true,
  sendFcm = true,
  source = "NOTIFICATION_ORCHESTRATOR",
} = {}) {
  let inAppNotification = {
    created: false,
    deduplicated: false,
    skipped: true,
    reason:
      "IN_APP_NOTIFICATION_NOT_ATTEMPTED",
  };

  try {
    inAppNotification =
      await dispatchWorkerInAppNotification({
        io,
        workerId,
        event,
        source,
      });
  } catch (error) {
    inAppNotification = {
      created: false,
      deduplicated: false,
      skipped: true,
      reason:
        "IN_APP_NOTIFICATION_PERSIST_FAILED",
      errorCode:
        error?.code ||
        "IN_APP_NOTIFICATION_PERSIST_FAILED",
      errorMessage:
        error?.message ||
        String(error),
    };

    console.error(
      "[WorkerNotificationOrchestrator] in-app dispatch failed:",
      {
        workerId:
          String(workerId || ""),
        eventId:
          String(event?.eventId || ""),
        type:
          String(event?.type || ""),
        error:
          inAppNotification.errorMessage,
      }
    );
  }

  const priority =
    await dispatchWorkerPriorityAlert({
      io,
      workerId,
      event,
      sendSocket,
      sendFcm,
      skipInApp: true,
    });

  return {
    ...priority,
    inAppNotification,
    inAppRealtime:
      inAppNotification?.realtime || {
        emitted: false,
        reason:
          "IN_APP_NOTIFICATION_NOT_PERSISTED",
      },
    deliveryContract:
      "IN_APP_THEN_PUSH_PRIORITY_V1",
  };
}
