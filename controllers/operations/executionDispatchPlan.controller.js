import {
    buildExecutionDispatchPlans,
    createDispatchPlansForExecutionPlan,
    getExecutionDispatchPlans,
} from "../../services/operations/executionDispatchPlan.service.js";

export async function previewExecutionDispatchPlans(req, res) {
    try {
        const result = await buildExecutionDispatchPlans({
            workOrderId: req.query.workOrderId,
            poolId: req.query.poolId,
            persist: false,
            source: "preview",
        });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_DISPATCH_PLAN][PREVIEW]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to preview dispatch plans",
        });
    }
}

export async function createExecutionDispatchPlans(req, res) {
    try {
        const result = await buildExecutionDispatchPlans({
            workOrderId: req.body?.workOrderId,
            poolId: req.body?.poolId,
            persist: true,
            source: "manual-create",
        });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_DISPATCH_PLAN][CREATE]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to create dispatch plans",
        });
    }
}

export async function createExecutionDispatchPlansForPlan(req, res) {
    try {
        const result = await createDispatchPlansForExecutionPlan({
            planId: req.params.planId,
            source: "manual-plan-run",
        });
        return res.json(result);
    } catch (error) {
        console.error("[OPS_DISPATCH_PLAN][CREATE_FOR_PLAN]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to create dispatch plans for execution plan",
        });
    }
}

export async function listExecutionDispatchPlans(req, res) {
    try {
        const result = await getExecutionDispatchPlans(req.query || {});
        return res.json(result);
    } catch (error) {
        console.error("[OPS_DISPATCH_PLAN][LIST]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load dispatch plans",
        });
    }
}
