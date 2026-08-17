import WorkerDevice from "../models/WorkerDevice.js";
import VendorUsers from "../models/VendorUsers.js";
import { normalizeWorkerLanguage } from "../services/priorityAlerts/workerAlertLocalization.service.js";
import { sendWorkerTestPush } from "../services/firebase/workerPush.service.js";

function resolveAuthenticatedWorkerId(req) {
    return (
        req.user?._id ||
        req.user?.id ||
        req.vendorUser?._id ||
        req.vendorUser?.id ||
        null
    );
}

export async function registerWorkerDevice(
    req,
    res,
    next
) {
    try {
        const workerId =
            resolveAuthenticatedWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication is required.",
            });
        }

        const {
            token,
            platform = "android",
            deviceId = null,
            appVersion = null,
            manufacturer = null,
            model = null,
            preferredLanguage = "en",
        } = req.body || {};

        const normalizedLanguage = normalizeWorkerLanguage(preferredLanguage);

        if (!token || typeof token !== "string") {
            return res.status(400).json({
                success: false,
                message: "FCM token is required.",
            });
        }

        const normalizedToken = token.trim();

        const device = await WorkerDevice.findOneAndUpdate(
            {
                token: normalizedToken,
            },
            {
                $set: {
                    workerId,
                    platform,
                    deviceId,
                    appVersion,
                    manufacturer,
                    model,
                    preferredLanguage: normalizedLanguage,
                    isActive: true,
                    disabledAt: null,
                    disabledReason: null,
                    lastRegisteredAt: new Date(),
                    lastSeenAt: new Date(),
                },
            },
            {
                new: true,
                upsert: true,
                setDefaultsOnInsert: true,
            }
        );

        await VendorUsers.updateOne(
            { _id: workerId },
            { $set: { "profile.preferredLanguage": normalizedLanguage } }
        );

        return res.status(200).json({
            success: true,
            message: "Worker device registered.",
            data: {
                id: device._id,
                platform: device.platform,
                isActive: device.isActive,
                lastRegisteredAt:
                    device.lastRegisteredAt,
                preferredLanguage: device.preferredLanguage,
            },
        });
    } catch (error) {
        next(error);
    }
}

export async function unregisterWorkerDevice(
    req,
    res,
    next
) {
    try {
        const workerId =
            resolveAuthenticatedWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication is required.",
            });
        }

        const { token } = req.body || {};

        if (!token) {
            return res.status(400).json({
                success: false,
                message: "FCM token is required.",
            });
        }

        await WorkerDevice.updateOne(
            {
                token: token.trim(),
                workerId,
            },
            {
                $set: {
                    isActive: false,
                    disabledAt: new Date(),
                    disabledReason: "WORKER_LOGOUT",
                },
            }
        );

        return res.status(200).json({
            success: true,
            message: "Worker device unregistered.",
        });
    } catch (error) {
        next(error);
    }
}

export async function sendTestPush(
    req,
    res,
    next
) {
    try {
        const workerId =
            resolveAuthenticatedWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication is required.",
            });
        }

        const result =
            await sendWorkerTestPush(workerId);

        return res.status(200).json({
            success: true,
            message: "Test push processed.",
            data: result,
        });
    } catch (error) {
        next(error);
    }
}
