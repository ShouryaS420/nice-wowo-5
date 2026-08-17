import WorkOrder from "../models/workOrder/WorkOrder.js";
import {
    attachFinalBoqSnapshot,
    getAllowedNextStatuses,
    transitionWorkOrderStatus,
    updateMilestoneProgress,
} from "../services/workOrderLifecycle.service.js";

function getStaffId(req) {
    return req.staff?._id || req.user?._id || req.admin?._id || null;
}

function getActorType(req, fallback = "ADMIN") {
    if (req.staff) return "STAFF";
    if (req.user) return "ADMIN";
    return fallback;
}

function sendLifecycleError(res, error, fallback = "Unable to update work order lifecycle") {
    return res.status(error?.statusCode || 500).json({
        success: false,
        message: error?.message || fallback,
    });
}

export async function getWorkOrderLifecycle(req, res) {
    try {
        const { workOrderId } = req.params;
        const workOrder = await WorkOrder.findById(workOrderId)
            .select("workOrderNo status lifecycleSnapshot statusTimeline milestoneProgressTimeline surveySnapshot paymentStatus payment tokenPayment remainingPayment boqSnapshot milestonesSnapshot paymentScheduleSnapshot executionPlanSnapshot")
            .lean();

        if (!workOrder) {
            return res.status(404).json({ success: false, message: "Work order not found" });
        }

        return res.json({
            success: true,
            data: {
                ...workOrder,
                allowedNextStatuses: getAllowedNextStatuses(workOrder.status),
            },
        });
    } catch (error) {
        return sendLifecycleError(res, error, "Unable to fetch lifecycle");
    }
}

export async function updateWorkOrderLifecycle(req, res) {
    try {
        const { workOrderId } = req.params;
        const { status, event = "MANUAL_STATUS_UPDATE", note = "", meta = null } = req.body;

        if (!status) {
            return res.status(400).json({ success: false, message: "status is required" });
        }

        const workOrder = await transitionWorkOrderStatus({
            workOrderId,
            nextStatus: String(status).toUpperCase(),
            event,
            note,
            meta,
            actorType: getActorType(req),
            actorId: getStaffId(req),
        });

        return res.json({
            success: true,
            message: "Work order lifecycle updated",
            data: workOrder,
        });
    } catch (error) {
        return sendLifecycleError(res, error);
    }
}

export async function markSurveyCompleted(req, res) {
    try {
        const workOrder = await transitionWorkOrderStatus({
            workOrderId: req.params.workOrderId,
            nextStatus: "SURVEY_COMPLETED",
            event: "SURVEY_COMPLETED",
            note: req.body?.note || "Technical survey completed",
            meta: req.body?.meta || null,
            actorType: getActorType(req, "SUPERVISOR"),
            actorId: getStaffId(req),
        });

        return res.json({ success: true, message: "Survey marked as completed", data: workOrder });
    } catch (error) {
        return sendLifecycleError(res, error);
    }
}

export async function uploadFinalBoq(req, res) {
    try {
        const {
            finalBoqSnapshot,
            finalMilestonesSnapshot,
            finalPaymentScheduleSnapshot,
            finalExecutionPlanSnapshot,
            note,
            meta,
        } = req.body || {};

        if (!finalBoqSnapshot && !finalMilestonesSnapshot && !finalPaymentScheduleSnapshot && !finalExecutionPlanSnapshot) {
            return res.status(400).json({
                success: false,
                message: "At least one final snapshot is required",
            });
        }

        const workOrder = await attachFinalBoqSnapshot({
            workOrderId: req.params.workOrderId,
            finalBoqSnapshot,
            finalMilestonesSnapshot,
            finalPaymentScheduleSnapshot,
            finalExecutionPlanSnapshot,
            note: note || "Final BOQ uploaded after technical survey",
            actorType: getActorType(req),
            actorId: getStaffId(req),
            meta: meta || null,
        });

        return res.json({ success: true, message: "Final BOQ uploaded and marked ready", data: workOrder });
    } catch (error) {
        return sendLifecycleError(res, error, "Unable to upload final BOQ");
    }
}

export async function markFinalBoqReady(req, res) {
    try {
        if (req.body?.finalBoqSnapshot || req.body?.finalMilestonesSnapshot || req.body?.finalPaymentScheduleSnapshot || req.body?.finalExecutionPlanSnapshot) {
            const workOrder = await attachFinalBoqSnapshot({
                workOrderId: req.params.workOrderId,
                finalBoqSnapshot: req.body.finalBoqSnapshot,
                finalMilestonesSnapshot: req.body.finalMilestonesSnapshot,
                finalPaymentScheduleSnapshot: req.body.finalPaymentScheduleSnapshot,
                finalExecutionPlanSnapshot: req.body.finalExecutionPlanSnapshot,
                note: req.body?.note || "Final BOQ is ready for client confirmation",
                actorType: getActorType(req),
                actorId: getStaffId(req),
                meta: req.body?.meta || null,
            });
            return res.json({ success: true, message: "Final BOQ marked as ready", data: workOrder });
        }

        const workOrder = await transitionWorkOrderStatus({
            workOrderId: req.params.workOrderId,
            nextStatus: "FINAL_BOQ_READY",
            event: "FINAL_BOQ_READY",
            note: req.body?.note || "Final BOQ is ready for client confirmation",
            meta: req.body?.meta || null,
            actorType: getActorType(req),
            actorId: getStaffId(req),
        });

        return res.json({ success: true, message: "Final BOQ marked as ready", data: workOrder });
    } catch (error) {
        return sendLifecycleError(res, error);
    }
}

export async function confirmFinalBoq(req, res) {
    try {
        const workOrder = await transitionWorkOrderStatus({
            workOrderId: req.params.workOrderId,
            nextStatus: "FINAL_BOQ_CONFIRMED",
            event: "FINAL_BOQ_CONFIRMED",
            note: req.body?.note || "Final BOQ confirmed",
            meta: req.body?.meta || null,
            actorType: getActorType(req, "ADMIN"),
            actorId: getStaffId(req),
        });

        return res.json({ success: true, message: "Final BOQ confirmed", data: workOrder });
    } catch (error) {
        return sendLifecycleError(res, error, "Unable to confirm final BOQ");
    }
}

export async function markExecutionPaymentPending(req, res) {
    try {
        const workOrder = await transitionWorkOrderStatus({
            workOrderId: req.params.workOrderId,
            nextStatus: "EXECUTION_PAYMENT_PENDING",
            event: "EXECUTION_PAYMENT_PENDING",
            note: req.body?.note || "Execution payment is pending",
            meta: req.body?.meta || null,
            actorType: getActorType(req),
            actorId: getStaffId(req),
        });

        return res.json({ success: true, message: "Execution payment marked as pending", data: workOrder });
    } catch (error) {
        return sendLifecycleError(res, error);
    }
}

export async function markExecutionStarted(req, res) {
    try {
        const workOrder = await transitionWorkOrderStatus({
            workOrderId: req.params.workOrderId,
            nextStatus: "EXECUTION_STARTED",
            event: "EXECUTION_STARTED",
            note: req.body?.note || "Execution started",
            meta: req.body?.meta || null,
            actorType: getActorType(req, "SUPERVISOR"),
            actorId: getStaffId(req),
        });

        return res.json({ success: true, message: "Execution marked as started", data: workOrder });
    } catch (error) {
        return sendLifecycleError(res, error);
    }
}

export async function updateWorkOrderMilestoneProgress(req, res) {
    try {
        const workOrder = await updateMilestoneProgress({
            workOrderId: req.params.workOrderId,
            milestoneKey: req.params.milestoneKey || req.body?.milestoneKey,
            status: req.body?.status || "IN_PROGRESS",
            progressPercent: req.body?.progressPercent ?? null,
            note: req.body?.note || "Milestone progress updated",
            actorType: getActorType(req, "SUPERVISOR"),
            actorId: getStaffId(req),
            meta: req.body?.meta || null,
        });

        return res.json({ success: true, message: "Milestone progress updated", data: workOrder });
    } catch (error) {
        return sendLifecycleError(res, error, "Unable to update milestone progress");
    }
}

export async function completeWorkOrderMilestone(req, res) {
    try {
        const workOrder = await updateMilestoneProgress({
            workOrderId: req.params.workOrderId,
            milestoneKey: req.params.milestoneKey || req.body?.milestoneKey,
            status: "COMPLETED",
            progressPercent: 100,
            note: req.body?.note || "Milestone completed",
            actorType: getActorType(req, "SUPERVISOR"),
            actorId: getStaffId(req),
            meta: req.body?.meta || null,
        });

        return res.json({ success: true, message: "Milestone completed", data: workOrder });
    } catch (error) {
        return sendLifecycleError(res, error, "Unable to complete milestone");
    }
}

export async function markExecutionCompleted(req, res) {
    try {
        const workOrder = await transitionWorkOrderStatus({
            workOrderId: req.params.workOrderId,
            nextStatus: "COMPLETED",
            event: "EXECUTION_COMPLETED",
            note: req.body?.note || "Execution completed",
            meta: req.body?.meta || null,
            actorType: getActorType(req, "SUPERVISOR"),
            actorId: getStaffId(req),
        });

        return res.json({ success: true, message: "Execution completed", data: workOrder });
    } catch (error) {
        return sendLifecycleError(res, error, "Unable to complete execution");
    }
}
