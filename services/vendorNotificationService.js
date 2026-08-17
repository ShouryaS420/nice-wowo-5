import NotificationLog from "../models/NotificationLog.js";
import WorkerAppEvent from "../models/WorkerAppEvent.js";
import WorkerNotification from "../models/WorkerNotification.js";
import { sendPushToVendor } from "./pushNotificationService.js";
import {
    recordWorkerNotificationDelivery,
    upsertWorkerNotificationFromNormalPush,
} from "./notifications/workerNotification.service.js";
import { emitWorkerNotificationRealtime } from "./notifications/workerNotificationRealtime.service.js";

// IST dateKey helper
export function getISTDateKey(d = new Date()) {
    return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

const PRIORITY_OVERLAP_BY_NOTIFICATION_TYPE = Object.freeze({
    ATTENDANCE_APPROVAL_APPROVED: "ATTENDANCE_APPROVED",
    ATTENDANCE_APPROVAL_REJECTED: "ATTENDANCE_REJECTED",
    EXECUTION_JOB_OFFERED: "WORKER_POOL_OFFER",
    OUT_OF_RANGE_DURING_SHIFT: "SITE_EXIT_WARNING",
});

const PRIORITY_OVERLAP_BY_DATA_TYPE = Object.freeze({
    CHECKIN_REMINDER: "CHECKIN_READINESS_DUE",
    CHECKOUT_REMINDER: "CHECKOUT_DUE",
    CHECKOUT_OVERDUE: "CHECKOUT_OVERDUE",
    OUT_OF_RANGE: "SITE_EXIT_WARNING",
});

export async function resolvePriorityNotificationOverlap({
    vendorId,
    type,
    data = {},
} = {}) {
    const normalizedType = String(type || "").trim().toUpperCase();
    const normalizedDataType = String(data?.type || "").trim().toUpperCase();

    const priorityType =
        PRIORITY_OVERLAP_BY_NOTIFICATION_TYPE[normalizedType] ||
        PRIORITY_OVERLAP_BY_DATA_TYPE[normalizedDataType] ||
        "";

    if (!priorityType || !vendorId) {
        return {
            suppressLegacyPush: false,
            priorityType,
            reason: priorityType ? "MISSING_VENDOR_ID" : "NO_PRIORITY_OVERLAP",
        };
    }

    try {
        const recentSince = new Date(Date.now() - 10 * 60 * 1000);

        const deliveredPriorityEvent = await WorkerAppEvent.findOne({
            workerId: vendorId,
            type: priorityType,
            createdAt: { $gte: recentSince },
            dispatchCount: { $gt: 0 },
            "deliveryDiagnostics.channels.fcm.successCount": { $gt: 0 },
        })
            .sort({ createdAt: -1 })
            .select("_id eventId createdAt deliveryDiagnostics")
            .lean();

        if (!deliveredPriorityEvent) {
            return {
                suppressLegacyPush: false,
                priorityType,
                reason: "NO_RECENT_PRIORITY_FCM_SUCCESS",
            };
        }

        const priorityEventId = String(
            deliveredPriorityEvent.eventId || ""
        );

        const persistentInbox = priorityEventId
            ? await WorkerNotification.findOne({
                workerId: vendorId,
                businessKey: `PRIORITY:${priorityEventId}`,
                isArchived: false,
            })
                .select("_id notificationId")
                .lean()
            : null;

        if (!persistentInbox) {
            return {
                suppressLegacyPush: false,
                priorityType,
                priorityEventId,
                reason: "PRIORITY_INBOX_MISSING",
            };
        }

        return {
            suppressLegacyPush: true,
            priorityType,
            priorityEventId,
            priorityNotificationId: String(
                persistentInbox.notificationId || ""
            ),
            reason: "RECENT_PRIORITY_FCM_AND_INBOX_SUCCESS",
        };
    } catch (error) {
        console.error(
            "[notification-overlap] priority delivery gate failed:",
            priorityType,
            error?.message || error
        );

        return {
            suppressLegacyPush: false,
            priorityType,
            reason: "PRIORITY_GATE_FAILED",
        };
    }
}

export async function sendVendorNotification({
    vendorId,
    type,
    title,
    body,
    data = {},
    dateKey,
    cooldownMinutes = 30,
    maxPerDay = 3,
}) {
    const now = new Date();

    const overlap = await resolvePriorityNotificationOverlap({
        vendorId,
        type,
        data,
    });
    if (overlap.suppressLegacyPush) {
        console.log(
            "[notification-overlap] skipped legacy push",
            { vendorId: String(vendorId || ""), type, priorityType: overlap.priorityType }
        );
        return {
            skipped: true,
            reason: "PRIORITY_ALERT_AUTHORITATIVE",
            priorityType: overlap.priorityType,
        };
    }

    let dispatchOrdinal = 1;

    const existing = await NotificationLog.findOne({
        vendorId,
        type,
        dateKey,
    });

    if (existing) {
        const diffMin =
            (now.getTime() - new Date(existing.lastSentAt).getTime()) / 60000;

        if (diffMin < cooldownMinutes) {
            return { skipped: true, reason: "COOLDOWN_ACTIVE" };
        }

        if (existing.count >= maxPerDay) {
            return { skipped: true, reason: "MAX_PER_DAY_REACHED" };
        }

        existing.count += 1;
        existing.lastSentAt = now;
        dispatchOrdinal = existing.count;
        await existing.save();
    } else {
        await NotificationLog.create({
            vendorId,
            type,
            dateKey,
            lastSentAt: now,
            count: 1,
        });
    }

    let inAppNotification = null;
    let inAppRealtime = {
        emitted: false,
        reason: "IN_APP_NOTIFICATION_NOT_PERSISTED",
    };

    try {
        inAppNotification =
            await upsertWorkerNotificationFromNormalPush({
                workerId: vendorId,
                type:
                    overlap.priorityType ||
                    type,
                title,
                body,
                data: {
                    ...(data || {}),
                    ...(overlap.priorityType
                        ? {
                            priorityFallbackFor:
                                overlap.priorityType,
                            priorityEventId:
                                overlap.priorityEventId || "",
                        }
                        : {}),
                },
                dateKey,
                dispatchOrdinal,
                occurredAt: now,
            });

        if (inAppNotification?.notification) {
            inAppRealtime =
                await emitWorkerNotificationRealtime({
                    workerId: vendorId,
                    notification: inAppNotification.notification,
                    operation: inAppNotification.created ? "CREATED" : "UPDATED",
                });

            await recordWorkerNotificationDelivery({
                notificationId: inAppNotification.notification.notificationId,
                channel: "realtime",
                attempted: true,
                emitted: Boolean(inAppRealtime?.emitted),
                reason: inAppRealtime?.reason || "",
            });
        }
    } catch (error) {
        console.error(
            "[WorkerNotification] normal notification inbox persistence/realtime failed:",
            {
                vendorId: String(vendorId || ""),
                type: String(type || ""),
                error: error?.message || String(error),
            }
        );
    }

    let pushResult = null;

    try {
        pushResult = await sendPushToVendor({
            vendorId,
            title,
            body,
            data,
        });

        if (inAppNotification?.notification?.notificationId) {
            await recordWorkerNotificationDelivery({
                notificationId: inAppNotification.notification.notificationId,
                channel: "normalPush",
                attempted: true,
                sent: true,
            }).catch(() => {});
        }
    } catch (error) {
        if (inAppNotification?.notification?.notificationId) {
            await recordWorkerNotificationDelivery({
                notificationId: inAppNotification.notification.notificationId,
                channel: "normalPush",
                attempted: true,
                sent: false,
                errorCode: error?.code || "NORMAL_PUSH_FAILED",
            }).catch(() => {});
        }

        throw error;
    }

    return {
        skipped: false,
        sent: true,
        pushResult,
        inAppNotification: inAppNotification
            ? {
                notificationId:
                    inAppNotification.notification?.notificationId || "",
                created: Boolean(inAppNotification.created),
                deduplicated: Boolean(inAppNotification.deduplicated),
            }
            : null,
        inAppRealtime,
    };
}