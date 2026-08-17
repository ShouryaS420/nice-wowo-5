import WorkerAppEvent from "../../models/WorkerAppEvent.js";
import { sendWorkerAppEventPush } from "../firebase/workerPush.service.js";
import {
  emitWorkerAppEvent,
  persistWorkerAppEvent,
} from "../realtime/workerAppEvent.service.js";
import { normalizeWorkerPriorityAlert } from "./workerPriorityAlertContract.service.js";
import {
  createPriorityAlertDiagnostics,
  logPriorityAlertDiagnostics,
  recordPriorityAlertChannel,
} from "./workerPriorityAlertDiagnostics.service.js";
import { getWorkerPriorityAlertPolicy } from "./workerPriorityAlertPolicies.service.js";
import { localizeWorkerPriorityAlert, resolveWorkerPreferredLanguage } from "./workerAlertLocalization.service.js";
import { isWorkerPriorityAlertEnabled } from "./workerPriorityAlertSettings.service.js";
import { recordWorkerPriorityAlertLifecycle } from "./workerPriorityAlertLifecycle.service.js";
import {
  recordWorkerNotificationDelivery,
} from "../notifications/workerNotification.service.js";
import {
  dispatchWorkerInAppNotification,
} from "../notifications/workerInAppNotificationDispatch.service.js";

export async function dispatchWorkerPriorityAlert({
  io = null,
  workerId,
  event,
  sendSocket = true,
  sendFcm = true,
  skipInApp = false,
} = {}) {
  const normalized = normalizeWorkerPriorityAlert(event);

  /*
   * Durable delivery and interruptive presentation are independent.
   * Every supported business event must continue through WorkerAppEvent,
   * WorkerNotification and FCM. Priority/overlay enablement must never make
   * a notification disappear from the persistent in-app inbox.
   */
  const priorityPresentationEnabled =
    await isWorkerPriorityAlertEnabled(normalized.type);

  const language = await resolveWorkerPreferredLanguage(workerId);
  const localized = localizeWorkerPriorityAlert(normalized, language);
  const policy = getWorkerPriorityAlertPolicy(localized.type);
  const alert = {
    ...localized,
    metadata: {
      ...localized.metadata,
      policy,
      priorityPresentationEnabled:
        Boolean(priorityPresentationEnabled),
      deliveryContract:
        "PUSH_AND_INBOX_ALWAYS_PRIORITY_BACKGROUND_ONLY_V2",
    },
  };

  const record = await persistWorkerAppEvent(workerId, alert);
  await recordWorkerPriorityAlertLifecycle({ eventId: alert.eventId, workerId, stage: "PERSISTED", source: "DISPATCHER" });

  let inAppNotification = {
    created: false,
    deduplicated: false,
    skipped:
      Boolean(skipInApp),
    reason:
      skipInApp
        ? "IN_APP_HANDLED_BY_ORCHESTRATOR"
        : "",
  };

  let inAppRealtime = {
    emitted: false,
    skipped:
      Boolean(skipInApp),
    reason:
      skipInApp
        ? "IN_APP_HANDLED_BY_ORCHESTRATOR"
        : "IN_APP_NOTIFICATION_NOT_PERSISTED",
  };

  if (!skipInApp) {
    try {
      const result =
        await dispatchWorkerInAppNotification({
          io,
          workerId,
          event:
            record.payload,
          source:
            "PRIORITY_DISPATCHER_FALLBACK",
          sourceRecordId:
            record._id,
        });

      inAppNotification =
        result;

      inAppRealtime =
        result?.realtime ||
        inAppRealtime;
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
        "[WorkerNotification] priority inbox persistence failed:",
        {
          workerId:
            String(workerId || ""),
          eventId:
            String(alert?.eventId || ""),
          type:
            String(alert?.type || ""),
          error:
            inAppNotification.errorMessage,
        }
      );
    }

    if (
      inAppRealtime?.reason ===
      "IN_APP_NOTIFICATION_REALTIME_FAILED"
    ) {
      console.error(
        "[WorkerNotification] realtime emit failed:",
        {
          workerId:
            String(workerId || ""),
          eventId:
            String(alert?.eventId || ""),
          error:
            inAppRealtime?.errorMessage ||
            "IN_APP_NOTIFICATION_REALTIME_FAILED",
        }
      );
    }
  }

  const inAppNotificationId =
    String(
      inAppNotification?.notification?.notificationId ||
      ""
    );

  if (
    inAppNotificationId &&
    !skipInApp
  ) {
    await recordWorkerNotificationDelivery({
      notificationId:
        inAppNotificationId,
      channel: "realtime",
      attempted: true,
      emitted:
        Boolean(inAppRealtime?.emitted),
      reason:
        inAppRealtime?.reason || "",
    }).catch(() => {});
  }

  const diagnostics = createPriorityAlertDiagnostics({
    alert,
    workerId,
    persistedRecord: record,
  });

  let emission = { emitted: false, reason: "SOCKET_DISABLED" };
  if (sendSocket) {
    emission = emitWorkerAppEvent(io, workerId, record.payload);
    recordPriorityAlertChannel(diagnostics, "socket", emission);
    if (emission.emitted) {
      await WorkerAppEvent.updateOne(
        { _id: record._id, status: { $in: ["CREATED", "DELIVERED"] } },
        {
          $set: {
            status: "DELIVERED",
            deliveredAt: new Date(),
            deliverySource: "SOCKET",
          },
        }
      );
    }
  } else {
    recordPriorityAlertChannel(diagnostics, "socket", emission);
  }

  if (inAppNotificationId) {
    await recordWorkerNotificationDelivery({
      notificationId: inAppNotificationId,
      channel: "socket",
      attempted: Boolean(sendSocket),
      success: Boolean(emission?.emitted),
    }).catch(() => {});
  }

  let push = { skipped: true, reason: "FCM_DISABLED", results: [] };
  if (sendFcm) {
    try {
      push = await sendWorkerAppEventPush(workerId, record.payload);
      await recordWorkerPriorityAlertLifecycle({ eventId: alert.eventId, workerId, stage: "FCM_SENT", source: "DISPATCHER", details: { successCount: push.successCount || 0, failureCount: push.failureCount || 0 } });
      recordPriorityAlertChannel(diagnostics, "fcm", push);
    } catch (error) {
      push = {
        successCount: 0,
        failureCount: 1,
        errorCode: error?.code || "FCM_DISPATCH_FAILED",
        errorMessage: error?.message || String(error),
        results: [],
      };
      recordPriorityAlertChannel(diagnostics, "fcm", push);
      await recordWorkerPriorityAlertLifecycle({ eventId: alert.eventId, workerId, stage: "FAILED", source: "DISPATCHER", details: push });
    }
  } else {
    recordPriorityAlertChannel(diagnostics, "fcm", push);
  }

  if (inAppNotificationId) {
    await recordWorkerNotificationDelivery({
      notificationId: inAppNotificationId,
      channel: "fcm",
      attempted: Boolean(sendFcm),
      successCount: push?.successCount || 0,
      failureCount: push?.failureCount || 0,
      errorCode: push?.errorCode || "",
    }).catch(() => {});
  }

  await WorkerAppEvent.updateOne(
    { _id: record._id },
    {
      $set: { deliveryDiagnostics: diagnostics },
      $inc: { dispatchCount: 1 },
    }
  );

  logPriorityAlertDiagnostics(diagnostics);
  return {
    record,
    alert,
    policy,
    priorityPresentationEnabled,
    emission,
    push,
    diagnostics,
    inAppNotification,
    inAppRealtime,
  };
}
