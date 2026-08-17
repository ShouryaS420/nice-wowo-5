import {
    getWalkingDispatchTasks,
    markWalkingWorkerLeftStation,
    startWalkingDispatch,
} from "../../services/operations/walkingDispatch.service.js";
import { getStaffContext } from "../../services/operations/operationRbac.service.js";

function getActorStaffId(req) {
    return req.staff?._id || req.staff?.id || req.user?._id || req.body?.actorStaffId || null;
}

export const listWalkingDispatchTasks = async (req, res) => {
    try {
        const data = await getWalkingDispatchTasks({
            workOrderId: req.query?.workOrderId,
            poolId: req.query?.poolId,
            stationId: req.query?.stationId,
            labourInchargeId: req.query?.labourInchargeId,
            status: req.query?.status,
            staffContext: getStaffContext(req),
        });

        return res.json(data);
    } catch (error) {
        console.error("[WALKING_DISPATCH][LIST]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load walking dispatch tasks",
            details: error.details || undefined,
        });
    }
};

export const startWalkingDispatchTask = async (req, res) => {
    try {
        const data = await startWalkingDispatch({
            taskId: req.params.taskId,
            actorStaffId: getActorStaffId(req),
            note: req.body?.note || "",
            staffContext: getStaffContext(req),
        });

        return res.json(data);
    } catch (error) {
        console.error("[WALKING_DISPATCH][START]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to start walking dispatch",
            details: error.details || undefined,
        });
    }
};

export const markWalkingWorkerLeft = async (req, res) => {
    try {
        const data = await markWalkingWorkerLeftStation({
            taskId: req.params.taskId,
            workerJobId: req.params.workerJobId,
            actorStaffId: getActorStaffId(req),
            note: req.body?.note || "",
            staffContext: getStaffContext(req),
        });

        return res.json(data);
    } catch (error) {
        console.error("[WALKING_DISPATCH][WORKER_LEFT]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to mark worker left station",
            details: error.details || undefined,
        });
    }
};
