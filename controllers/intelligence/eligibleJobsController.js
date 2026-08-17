import { getEligibleJobsForWorker } from "../../services/intelligence/eligibleJobs.service.js";
import { joinEligibleWorkOrderPool } from "../../services/intelligence/poolParticipation.service.js";

function getWorkerId(req) {
    return (
        req.vendorUser?._id ||
        req.vendorUser?.id ||
        req.user?._id ||
        req.user?.id ||
        req.worker?._id ||
        req.worker?.id ||
        null
    );
}

export async function getEligibleJobsController(req, res) {
    try {
        const workerId = getWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required.",
            });
        }

        const data = await getEligibleJobsForWorker({ workerId });

        return res.json({
            success: true,
            message: "Eligible jobs fetched.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to fetch eligible jobs.",
        });
    }
}

export async function joinEligibleJobController(req, res) {
    try {
        const workerId = getWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required.",
            });
        }

        const { poolId, roleKey } = req.body;

        if (!poolId || !roleKey) {
            return res.status(400).json({
                success: false,
                message: "poolId and roleKey are required.",
            });
        }

        const data = await joinEligibleWorkOrderPool({
            workerId,
            poolId,
            roleKey,
        });

        const io = req.app.get("io");

        if (io && data?.pool?.workOrderId) {
            io.to(`workOrder:${data.pool.workOrderId}`).emit("workerPool:updated", {
                workOrderId: data.pool.workOrderId,
                poolId: data.pool._id,
                status: data.pool.status,
                updatedAt: new Date(),
            });

            io.to(`workOrder:${data.pool.workOrderId}`).emit("workerPool:workerJoined", {
                workOrderId: data.pool.workOrderId,
                poolId: data.pool._id,
                workerId,
                roleKey,
                updatedAt: new Date(),
            });
        }

        return res.status(201).json({
            success: true,
            message: data.alreadyJoined
                ? "You have already joined this job."
                : "You joined this job successfully.",
            data,
        });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Unable to join job.",
        });
    }
}