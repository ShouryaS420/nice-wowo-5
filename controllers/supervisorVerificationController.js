import WorkOrder from "../models/workOrder/WorkOrder.js";
import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import SupervisorVerification from "../models/workOrder/SupervisorVerification.js";

const DEFAULT_REACHED_RADIUS_METERS = 150;

function getSupervisorId(req) {
    return (
        req.staff?._id ||
        req.staffUser?._id ||
        req.user?._id
    );
}

function sendControllerError(res, error, fallback = "Something went wrong") {
    const statusCode = error?.statusCode || 500;

    return res.status(statusCode).json({
        success: false,
        message: error?.message || fallback,
    });
}

function toNumber(value, fallback = null) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function haversineMeters(pointA, pointB) {
    if (!pointA || !pointB) return null;

    const latA = toNumber(pointA.latitude);
    const lngA = toNumber(pointA.longitude);
    const latB = toNumber(pointB.latitude);
    const lngB = toNumber(pointB.longitude);

    if (
        latA === null ||
        lngA === null ||
        latB === null ||
        lngB === null
    ) {
        return null;
    }

    const toRad = (value) => (value * Math.PI) / 180;

    const earthRadius = 6371000;
    const lat1 = toRad(latA);
    const lat2 = toRad(latB);
    const deltaLat = toRad(latB - latA);
    const deltaLng = toRad(lngB - lngA);

    const a =
        Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
        Math.cos(lat1) *
        Math.cos(lat2) *
        Math.sin(deltaLng / 2) *
        Math.sin(deltaLng / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return Math.round(earthRadius * c);
}

function normalizeLocation(body = {}) {
    return {
        latitude: toNumber(body.latitude),
        longitude: toNumber(body.longitude),
        accuracy: toNumber(body.accuracy, null),
        capturedAt: body.capturedAt ? new Date(body.capturedAt) : new Date(),
    };
}

function validateLocation(location) {
    if (location.latitude === null || location.longitude === null) {
        const error = new Error("Valid latitude and longitude are required");
        error.statusCode = 400;
        throw error;
    }
}

/**
 * POST /api/supervisor/verifications/tasks/:taskId/reached
 */
export async function markSupervisorReachedSite(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const task = await SupervisorTask.findOne({
            _id: taskId,
            supervisorId,
            isActive: true,
        });

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found",
            });
        }

        const workOrder = await WorkOrder.findById(task.workOrderId);

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Linked work order not found",
            });
        }

        const supervisorLocation = normalizeLocation(req.body);
        validateLocation(supervisorLocation);

        const siteLocation = {
            latitude: toNumber(workOrder.addressSnapshot?.latitude),
            longitude: toNumber(workOrder.addressSnapshot?.longitude),
            accuracy: null,
            capturedAt: null,
        };

        validateLocation(siteLocation);

        const allowedRadiusMeters =
            toNumber(req.body.allowedRadiusMeters, DEFAULT_REACHED_RADIUS_METERS) ||
            DEFAULT_REACHED_RADIUS_METERS;

        const distanceMeters = haversineMeters(supervisorLocation, siteLocation);

        if (distanceMeters === null) {
            return res.status(400).json({
                success: false,
                message: "Unable to calculate distance from site",
            });
        }

        const isWithinRadius = distanceMeters <= allowedRadiusMeters;

        const verification = await SupervisorVerification.findOneAndUpdate(
            {
                supervisorTaskId: task._id,
            },
            {
                $setOnInsert: {
                    supervisorTaskId: task._id,
                    workOrderId: workOrder._id,
                    supervisorId,
                },
                $set: {
                    reached: {
                        isReached: isWithinRadius,
                        reachedAt: isWithinRadius ? new Date() : null,
                        supervisorLocation,
                        siteLocation,
                        distanceMeters,
                        allowedRadiusMeters,
                        verificationStatus: isWithinRadius ? "PASSED" : "FAILED",
                        failureReason: isWithinRadius
                            ? ""
                            : `Supervisor is ${distanceMeters} meters away from site`,
                    },
                    status: isWithinRadius ? "REACHED_VERIFIED" : "STARTED",
                },
            },
            {
                new: true,
                upsert: true,
                runValidators: true,
            }
        );

        if (!isWithinRadius) {
            return res.status(400).json({
                success: false,
                message: `You are ${distanceMeters} meters away from the assigned site. Please reach within ${allowedRadiusMeters} meters.`,
                data: {
                    verification,
                    distanceMeters,
                    allowedRadiusMeters,
                    isWithinRadius: false,
                },
            });
        }

        task.status = "REACHED_SITE";
        await task.save();

        workOrder.status = "SUPERVISOR_VERIFICATION_IN_PROGRESS";
        await workOrder.save();

        return res.json({
            success: true,
            message: "Reached site verified successfully",
            data: {
                verification,
                taskStatus: task.status,
                workOrderStatus: workOrder.status,
                distanceMeters,
                allowedRadiusMeters,
                isWithinRadius: true,
            },
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to mark reached site");
    }
}

/**
 * GET /api/supervisor/verifications/tasks/:taskId
 */
export async function getSupervisorVerification(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const task = await SupervisorTask.findOne({
            _id: taskId,
            supervisorId,
            isActive: true,
        }).lean();

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found",
            });
        }

        const verification = await SupervisorVerification.findOne({
            supervisorTaskId: task._id,
            supervisorId,
        }).lean();

        return res.json({
            success: true,
            data: verification || null,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch verification");
    }
}