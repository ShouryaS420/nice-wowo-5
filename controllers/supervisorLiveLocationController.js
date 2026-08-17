import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import WorkOrderVerificationTask from "../models/WorkOrderVerificationTask.js";

function getSupervisorId(req) {
    return req.vendorUser?._id || req.staff?._id || req.staffUser?._id || req.user?._id || null;
}

function toNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

export async function updateSupervisorLiveLocation(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const latitude = toNumber(req.body.latitude);
        const longitude = toNumber(req.body.longitude);

        if (latitude === null || longitude === null) {
            return res.status(400).json({
                success: false,
                message: "Valid latitude and longitude are required.",
            });
        }

        const liveLocation = {
            latitude,
            longitude,
            accuracy: Number(req.body.accuracy || 0),
            heading: Number(req.body.heading || 0),
            speed: Number(req.body.speed || 0),
            distanceMeters: Number(req.body.distanceMeters || 0),
            recordedAt: new Date(),
        };

        const supervisorTask = await SupervisorTask.findOneAndUpdate(
            {
                _id: taskId,
                supervisorId,
                isActive: true,
            },
            {
                $set: {
                    liveLocation,
                    status: "REACHED_SITE" === req.body.status ? "REACHED_SITE" : "ACCEPTED",
                    activeStep: "route",
                },
            },
            { new: true }
        );

        if (!supervisorTask) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found.",
            });
        }

        await WorkOrderVerificationTask.findOneAndUpdate(
            {
                workOrderId: supervisorTask.workOrderId,
                assignedSupervisorId: supervisorId,
                isActive: true,
            },
            {
                $set: {
                    liveLocation,
                    activeStep: "route",
                    status: "IN_PROGRESS",
                    "timing.startedAt": new Date(),
                },
            }
        );

        const io = req.app.get("io");

        if (io) {
            io.to(`workOrder:${supervisorTask.workOrderId}`).emit(
                "workOrder:supervisor-location",
                {
                    workOrderId: supervisorTask.workOrderId,
                    taskId: supervisorTask._id,
                    supervisorId,
                    location: liveLocation,
                    updatedAt: new Date(),
                }
            );
        }

        return res.json({
            success: true,
            message: "Live location updated.",
            data: {
                taskId: supervisorTask._id,
                workOrderId: supervisorTask.workOrderId,
                liveLocation,
            },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to update live location.",
        });
    }
}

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

        const now = new Date();

        const task = await SupervisorTask.findOneAndUpdate(
            {
                _id: taskId,
                supervisorId,
                isActive: true,
            },
            {
                $set: {
                    status: "REACHED_SITE",
                    activeStep: "proof",
                    reachedAt: now,
                },
            },
            { new: true }
        );

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found.",
            });
        }

        await WorkOrderVerificationTask.findOneAndUpdate(
            {
                workOrderId: task.workOrderId,
                assignedSupervisorId: supervisorId,
                isActive: true,
            },
            {
                $set: {
                    status: "IN_PROGRESS",
                    activeStep: "proof",
                    "routeVerification.reachedMarked": true,
                    "routeVerification.reachedAt": now,
                    "timing.reachedAt": now,
                },
            }
        );

        const io = req.app.get("io");

        if (io) {
            io.to(`workOrder:${task.workOrderId}`).emit("workOrder:supervisor-reached", {
                workOrderId: task.workOrderId,
                taskId: task._id,
                supervisorId,
                status: "REACHED_SITE",
                activeStep: "proof",
                reachedAt: now,
            });

            io.to(`workOrder:${task.workOrderId}`).emit("workOrder:updated", {
                workOrderId: task.workOrderId,
                status: "SUPERVISOR_VERIFICATION_IN_PROGRESS",
                activeStep: "proof",
            });
        }

        return res.json({
            success: true,
            message: "Reached site marked.",
            data: task,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to mark reached site.",
        });
    }
}
