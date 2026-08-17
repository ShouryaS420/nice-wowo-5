import {
    createLabourReadinessTasksForDispatchPlans,
    createLabourReadinessTasksForExecutionPlan,
    getLabourReadinessTasks,
    startLabourReadinessDispatch,
    updateLabourReadinessWorkerStatus,
} from "../../services/operations/labourReadinessTask.service.js";
import { getStaffContext } from "../../services/operations/operationRbac.service.js";

function getActorStaffId(req) {
    return req.staff?._id || req.admin?._id || req.user?._id || req.body?.actorStaffId || null;
}

export async function createLabourReadinessTasks(req, res) {
    try {
        const result = await createLabourReadinessTasksForDispatchPlans({
            workOrderId: req.body?.workOrderId,
            poolId: req.body?.poolId,
            executionPlanId: req.body?.executionPlanId,
            source: "manual-create",
        });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_LABOUR_READINESS][CREATE]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to create labour readiness tasks",
        });
    }
}

export async function createLabourReadinessTasksForPlan(req, res) {
    try {
        const result = await createLabourReadinessTasksForExecutionPlan({
            planId: req.params.planId,
            source: "manual-plan-run",
        });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_LABOUR_READINESS][CREATE_FOR_PLAN]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to create labour readiness tasks for execution plan",
        });
    }
}

export async function listLabourReadinessTasks(req, res) {
    try {
        const result = await getLabourReadinessTasks({ ...(req.query || {}), staffContext: getStaffContext(req) });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_LABOUR_READINESS][LIST]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load labour readiness tasks",
        });
    }
}

export async function updateReadinessWorkerStatus(req, res) {
    try {
        const result = await updateLabourReadinessWorkerStatus({
            taskId: req.params.taskId,
            workerJobId: req.params.workerJobId,
            status: req.body?.status,
            note: req.body?.note || "",
            actorStaffId: getActorStaffId(req),
            staffContext: getStaffContext(req),
        });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_LABOUR_READINESS][WORKER_STATUS]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to update worker readiness status",
        });
    }
}

export async function startReadinessDispatch(req, res) {
    try {
        const result = await startLabourReadinessDispatch({
            taskId: req.params.taskId,
            actorStaffId: getActorStaffId(req),
            note: req.body?.note || "",
            staffContext: getStaffContext(req),
        });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_LABOUR_READINESS][START_DISPATCH]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to start readiness dispatch",
        });
    }
}
