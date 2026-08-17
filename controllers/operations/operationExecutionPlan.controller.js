import {
    getOperationExecutionPlans,
    runPendingExecutionPlanJob,
    startExecutionAfterRemainingPayment,
    tryCreateStationGroupsForExecutionPlan,
} from "../../services/operations/operationExecutionPlan.service.js";
import {
    ensureExecutionPlanRoleTasks,
    runTodayExecutionTaskGuaranteeJob,
} from "../../services/operations/executionTaskGuarantee.service.js";
import OperationExecutionPlan from "../../models/operations/OperationExecutionPlan.js";

export async function listOperationExecutionPlans(req, res) {
    try {
        const result = await getOperationExecutionPlans(req.query || {});
        return res.json(result);
    } catch (error) {
        console.error("[OPS_EXECUTION_PLAN][LIST]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load operation execution plans",
        });
    }
}

export async function startOperationExecutionPlan(req, res) {
    try {
        const result = await startExecutionAfterRemainingPayment(req.body || {});
        return res.json(result);
    } catch (error) {
        console.error("[OPS_EXECUTION_PLAN][START]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to start execution plan",
        });
    }
}

export async function retryOperationExecutionPlan(req, res) {
    try {
        const plan = await OperationExecutionPlan.findById(req.params.planId);
        if (!plan) {
            return res.status(404).json({ success: false, message: "Execution plan not found" });
        }

        plan.nextRetryAt = new Date();
        plan.meta.lastError = "";
        await plan.save();

        const result = await tryCreateStationGroupsForExecutionPlan({
            planId: plan._id,
            source: "manual-retry",
        });

        return res.json({ success: true, result });
    } catch (error) {
        console.error("[OPS_EXECUTION_PLAN][RETRY]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to retry execution plan",
        });
    }
}

export async function runOperationExecutionPlanJobNow(req, res) {
    try {
        const result = await runPendingExecutionPlanJob({ source: "manual", limit: Number(req.body?.limit || 25) });
        return res.json({ success: true, ...result });
    } catch (error) {
        console.error("[OPS_EXECUTION_PLAN][RUN_NOW]", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to run execution plan job",
        });
    }
}


export async function ensureExecutionPlanTasksNow(req, res) {
    try {
        const result = await ensureExecutionPlanRoleTasks({
            planId: req.params.planId || req.body?.planId || req.query?.planId,
            workOrderId: req.params.workOrderId || req.body?.workOrderId || req.query?.workOrderId,
            source: req.body?.source || "manual-api",
            actorStaffId: req.staff?._id || null,
            forceCrewLock: req.body?.forceCrewLock === true,
        });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_EXECUTION_PLAN][ENSURE_TASKS]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to ensure execution role tasks",
        });
    }
}

export async function runExecutionTaskGuaranteeNow(req, res) {
    try {
        const result = await runTodayExecutionTaskGuaranteeJob({
            source: req.body?.source || "manual-api-run-now",
            limit: Number(req.body?.limit || 25),
        });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_EXECUTION_PLAN][ENSURE_TASKS_RUN_NOW]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to run execution task guarantee job",
        });
    }
}
