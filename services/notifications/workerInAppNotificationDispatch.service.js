import {
  normalizeWorkerPriorityAlert,
} from "../priorityAlerts/workerPriorityAlertContract.service.js";
import {
  localizeWorkerPriorityAlert,
  resolveWorkerPreferredLanguage,
} from "../priorityAlerts/workerAlertLocalization.service.js";
import {
  getWorkerPriorityAlertPolicy,
} from "../priorityAlerts/workerPriorityAlertPolicies.service.js";
import {
  recordWorkerNotificationDelivery,
  upsertWorkerNotificationFromPriorityEvent,
} from "./workerNotification.service.js";
import {
  emitWorkerNotificationRealtime,
} from "./workerNotificationRealtime.service.js";

export async function dispatchWorkerInAppNotification({
  io = null,
  workerId,
  event,
  source = "IN_APP_DISPATCH",
  sourceRecordId = null,
} = {}) {
  const normalized =
    normalizeWorkerPriorityAlert(event);

  const language =
    await resolveWorkerPreferredLanguage(workerId);

  const localized =
    localizeWorkerPriorityAlert(
      normalized,
      language
    );

  const policy =
    getWorkerPriorityAlertPolicy(
      localized.type
    );

  const inboxEvent = {
    ...localized,
    metadata: {
      ...localized.metadata,
      policy,
      inAppSource: source,
      inAppDeliveryContract:
        "IN_APP_INDEPENDENT_V3",
    },
  };

  const persisted =
    await upsertWorkerNotificationFromPriorityEvent({
      workerId,
      event: inboxEvent,
      sourceRecordId,
    });

  let realtime = {
    emitted: false,
    reason:
      "IN_APP_NOTIFICATION_NOT_PERSISTED",
  };

  if (persisted?.notification) {
    try {
      realtime =
        await emitWorkerNotificationRealtime({
          workerId,
          notification:
            persisted.notification,
          operation:
            persisted.created
              ? "CREATED"
              : "UPDATED",
          io,
        });
    } catch (error) {
      realtime = {
        emitted: false,
        reason:
          "IN_APP_NOTIFICATION_REALTIME_FAILED",
        errorMessage:
          error?.message ||
          String(error),
      };
    }

    await recordWorkerNotificationDelivery({
      notificationId:
        persisted.notification.notificationId,
      channel: "realtime",
      attempted: true,
      emitted:
        Boolean(realtime?.emitted),
      reason:
        realtime?.reason || "",
    }).catch(() => {});
  }

  return {
    ...persisted,
    realtime,
  };
}
