import {
    ensureExecutionSupervisorAssigned,
    listExecutionSupervisorAssignments,
    markExecutionSupervisorReachedSite,
    refreshExecutionSupervisorAssignment,
} from "../../services/operations/executionSupervisorAssignment.service.js";

function actorFromRequest(req) {
    return req.staff || req.user || req.admin || req.auth || {};
}

export const listExecutionSupervisorAssignmentsController = async (req, res) => {
    try {
        const assignments = await listExecutionSupervisorAssignments(req.query || {}, actorFromRequest(req));
        return res.json({ success: true, count: assignments.length, data: { assignments } });
    } catch (error) {
        console.error("[EXECUTION_SUPERVISOR][LIST]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load execution supervisor assignments",
        });
    }
};

export const ensureExecutionSupervisorAssignedController = async (req, res) => {
    try {
        const result = await ensureExecutionSupervisorAssigned({
            executionPlanId: req.body?.executionPlanId || req.query?.executionPlanId,
            workOrderId: req.body?.workOrderId || req.query?.workOrderId,
            poolId: req.body?.poolId || req.query?.poolId,
            source: req.body?.source || "OPS13A_API",
        });
        return res.json({ success: true, data: result });
    } catch (error) {
        console.error("[EXECUTION_SUPERVISOR][ENSURE]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to assign execution supervisor",
        });
    }
};

export const markExecutionSupervisorReachedSiteController = async (req, res) => {
    try {
        const assignment = await markExecutionSupervisorReachedSite(req.params.assignmentId, req.body || {}, actorFromRequest(req));
        return res.json({ success: true, data: { assignment } });
    } catch (error) {
        console.error("[EXECUTION_SUPERVISOR][REACHED_SITE]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to mark supervisor reached site",
        });
    }
};

export const refreshExecutionSupervisorAssignmentController = async (req, res) => {
    try {
        const result = await refreshExecutionSupervisorAssignment(req.params.assignmentId);
        return res.json({ success: true, data: result });
    } catch (error) {
        console.error("[EXECUTION_SUPERVISOR][REFRESH]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to refresh execution supervisor assignment",
        });
    }
};
