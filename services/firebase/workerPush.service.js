import WorkerDevice from "../../models/WorkerDevice.js";
import { getFirebaseMessaging } from "./firebaseAdmin.js";

const INVALID_TOKEN_CODES = new Set([
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token",
]);

function maskToken(token = "") {
    if (token.length < 20) return "***";

    return `${token.slice(0, 10)}...${token.slice(-8)}`;
}

async function disableInvalidDevice(device, error) {
    const errorCode = error?.code || "";

    if (!INVALID_TOKEN_CODES.has(errorCode)) {
        return;
    }

    await WorkerDevice.updateOne(
        { _id: device._id },
        {
            $set: {
                isActive: false,
                disabledAt: new Date(),
                disabledReason: errorCode,
            },
        }
    );
}

export async function sendWorkerTestPush(workerId) {
    const devices = await WorkerDevice.find({
        workerId,
        platform: "android",
        isActive: true,
    });

    if (!devices.length) {
        return {
            successCount: 0,
            failureCount: 0,
            message: "No active worker devices found.",
            results: [],
        };
    }

    const firebaseMessaging = getFirebaseMessaging();
    const results = [];

    for (const device of devices) {
        try {
            const messageId = await firebaseMessaging.send({
                token: device.token,

                /*
                 * This makes Android display a system notification
                 * when Warkr is in the background or closed normally.
                 */
                notification: {
                    title: "Warkr connected",
                    body: "Firebase test notification received successfully.",
                },

                /*
                 * Phase 2 will use these values to decide whether to
                 * show the custom overlay or notification fallback.
                 */
                data: {
                    type: "PHASE_1_VISIBLE_TEST",
                    title: "Warkr connected",
                    message:
                        "Firebase test notification received successfully.",
                    sentAt: new Date().toISOString(),
                },

                android: {
                    priority: "high",

                    /*
                     * Do not add channelId during this first test unless
                     * the channel has already been created on the phone.
                     */
                    notification: {
                        sound: "default",
                        visibility: "public",
                        notificationCount: 1,
                    },
                },
            });

            console.log("[FCM] Test notification accepted:", {
                workerId: String(workerId),
                deviceId: String(device._id),
                token: maskToken(device.token),
                messageId,
            });

            results.push({
                deviceId: String(device._id),
                token: maskToken(device.token),
                success: true,
                messageId,
            });
        } catch (error) {
            console.error("[FCM] Test notification failed:", {
                workerId: String(workerId),
                deviceId: String(device._id),
                token: maskToken(device.token),
                code: error?.code,
                message: error?.message,
            });

            await disableInvalidDevice(device, error);

            results.push({
                deviceId: String(device._id),
                token: maskToken(device.token),
                success: false,
                errorCode: error?.code || null,
                errorMessage:
                    error?.message || "FCM notification failed.",
            });
        }
    }

    return {
        successCount: results.filter(
            (result) => result.success
        ).length,

        failureCount: results.filter(
            (result) => !result.success
        ).length,

        results,
    };
}

function stringifyDataValue(value) {
    if (value === null || value === undefined) return "";
    return typeof value === "string" ? value : JSON.stringify(value);
}

export async function sendWorkerAppEventPush(workerId, event = {}) {
    const eventId = String(event?.eventId || "").trim();
    const type = String(event?.type || "").trim().toUpperCase();

    if (!workerId || !eventId || !type) {
        return {
            successCount: 0,
            failureCount: 0,
            skipped: true,
            reason: "INVALID_WORKER_APP_EVENT",
            results: [],
        };
    }

    const devices = await WorkerDevice.find({
        workerId,
        platform: "android",
        isActive: true,
    });

    if (!devices.length) {
        return {
            successCount: 0,
            failureCount: 0,
            skipped: true,
            reason: "NO_ACTIVE_WORKER_DEVICES",
            results: [],
        };
    }

    const uniqueDevices = [
        ...new Map(
            devices.map((device) => [device.token, device])
        ).values(),
    ];

    const tokens = uniqueDevices.map((device) => device.token);
    const firebaseMessaging = getFirebaseMessaging();

    const notificationTitle = String(event?.presentation?.notification?.title || event?.presentation?.title || "Warkr");
    const notificationBody = String(event?.presentation?.notification?.body || event?.presentation?.message || "Open Warkr for details.");

    const response = await firebaseMessaging.sendEachForMulticast({
        tokens,
        data: {
            type,
            eventId,
            contractVersion: stringifyDataValue(event?.contractVersion || 1),
            persistedEventId: eventId,
            priority: String(event?.priority || "HIGH"),
            occurredAt: stringifyDataValue(
                event?.occurredAt || new Date().toISOString()
            ),
            expiresAt: stringifyDataValue(event?.expiresAt),
            eventData: stringifyDataValue(event?.data || {}),
            language: stringifyDataValue(event?.presentation?.language || event?.data?.language || "en"),
            title: notificationTitle,
            message: notificationBody,
            eventJson: stringifyDataValue({
                ...event,
                eventId,
                type,
                persistedEventId: eventId,
            }),
        },
        android: {
            priority: "high",
            ttl: 5 * 60 * 1000,
        },
    });

    const now = new Date();
    const results = [];

    for (
        let index = 0;
        index < response.responses.length;
        index += 1
    ) {
        const item = response.responses[index];
        const device = uniqueDevices[index];
        const errorCode = item.error?.code || null;

        results.push({
            deviceId: String(device._id),
            token: maskToken(device.token),
            success: item.success,
            messageId: item.messageId || null,
            errorCode,
            errorMessage: item.error?.message || null,
        });

        if (item.success) {
            await WorkerDevice.updateOne(
                { _id: device._id },
                {
                    $set: {
                        lastPushAcceptedAt: now,
                        lastPushMessageId: item.messageId || null,
                        lastPushErrorAt: null,
                        lastPushErrorCode: null,
                    },
                }
            );
            continue;
        }

        await WorkerDevice.updateOne(
            { _id: device._id },
            {
                $set: {
                    lastPushErrorAt: now,
                    lastPushErrorCode: errorCode,
                },
            }
        );

        if (INVALID_TOKEN_CODES.has(errorCode)) {
            await WorkerDevice.updateOne(
                { _id: device._id },
                {
                    $set: {
                        isActive: false,
                        disabledAt: now,
                        disabledReason: errorCode,
                    },
                }
            );
        }
    }

    console.log("[FCM] Worker app event multicast result:", {
        workerId: String(workerId),
        eventId,
        type,
        successCount: response.successCount,
        failureCount: response.failureCount,
    });

    return {
        successCount: response.successCount,
        failureCount: response.failureCount,
        results,
    };
}

