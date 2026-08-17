import WorkOrder from "../models/workOrder/WorkOrder.js";

export const WORK_ORDER_LIFECYCLE_STATUS = Object.freeze({
    DRAFT: "DRAFT",
    PAYMENT_PENDING: "PAYMENT_PENDING",
    SURVEY_BOOKED: "SURVEY_BOOKED",
    SURVEY_COMPLETED: "SURVEY_COMPLETED",
    FINAL_BOQ_READY: "FINAL_BOQ_READY",
    FINAL_BOQ_CONFIRMED: "FINAL_BOQ_CONFIRMED",
    EXECUTION_PAYMENT_PENDING: "EXECUTION_PAYMENT_PENDING",
    EXECUTION_STARTED: "EXECUTION_STARTED",
    MILESTONE_IN_PROGRESS: "MILESTONE_IN_PROGRESS",
    COMPLETED: "COMPLETED",
    CANCELLED: "CANCELLED",
});

const ALLOWED_TRANSITIONS = Object.freeze({
    DRAFT: ["PAYMENT_PENDING", "CANCELLED"],
    PAYMENT_PENDING: ["SURVEY_BOOKED", "CANCELLED"],
    PLACED: ["SURVEY_BOOKED", "SURVEY_COMPLETED", "CANCELLED"],
    SURVEY_BOOKED: ["SURVEY_COMPLETED", "CANCELLED", "ON_HOLD"],
    SURVEY_COMPLETED: ["FINAL_BOQ_READY", "REVISION_REQUIRED", "CANCELLED"],
    REVISION_REQUIRED: ["FINAL_BOQ_READY", "SURVEY_COMPLETED", "CANCELLED"],
    FINAL_BOQ_READY: ["FINAL_BOQ_CONFIRMED", "EXECUTION_PAYMENT_PENDING", "CANCELLED"],
    EXECUTION_PAYMENT_PENDING: ["EXECUTION_STARTED", "CANCELLED"],
    REMAINING_PAYMENT_PENDING: ["EXECUTION_PAYMENT_PENDING", "EXECUTION_STARTED", "CANCELLED"],
    EXECUTION_STARTED: ["MILESTONE_IN_PROGRESS", "IN_PROGRESS", "COMPLETED", "ON_HOLD"],
    MILESTONE_IN_PROGRESS: ["MILESTONE_IN_PROGRESS", "COMPLETED", "ON_HOLD"],
    FINAL_BOQ_CONFIRMED: ["EXECUTION_PAYMENT_PENDING", "CANCELLED"],
    IN_PROGRESS: ["MILESTONE_IN_PROGRESS", "COMPLETED", "ON_HOLD"],
    ON_HOLD: ["SURVEY_BOOKED", "SURVEY_COMPLETED", "FINAL_BOQ_READY", "EXECUTION_PAYMENT_PENDING", "EXECUTION_STARTED", "MILESTONE_IN_PROGRESS", "CANCELLED"],
});

const STAGE_TIMESTAMP_FIELD = Object.freeze({
    SURVEY_BOOKED: "surveyBookedAt",
    SURVEY_COMPLETED: "surveyCompletedAt",
    FINAL_BOQ_READY: "finalBoqReadyAt",
    FINAL_BOQ_CONFIRMED: "finalBoqConfirmedAt",
    EXECUTION_PAYMENT_PENDING: "executionPaymentPendingAt",
    EXECUTION_STARTED: "executionStartedAt",
    MILESTONE_IN_PROGRESS: "milestoneInProgressAt",
    COMPLETED: "completedAt",
});

function assertTransitionAllowed(currentStatus, nextStatus) {
    if (currentStatus === nextStatus && nextStatus === "MILESTONE_IN_PROGRESS") return;

    const allowed = ALLOWED_TRANSITIONS[currentStatus] || [];

    if (!allowed.includes(nextStatus)) {
        const error = new Error(`Invalid work order status transition from ${currentStatus} to ${nextStatus}`);
        error.statusCode = 400;
        throw error;
    }
}

function getActor({ actorType = "SYSTEM", actorId = null } = {}) {
    return {
        actorType: String(actorType || "SYSTEM").toUpperCase(),
        actorId: actorId || null,
    };
}

export async function transitionWorkOrderStatus({
    workOrderId,
    nextStatus,
    event = "STATUS_TRANSITION",
    note = "",
    actorType = "SYSTEM",
    actorId = null,
    meta = null,
    allowSameStatus = false,
}) {
    const workOrder = await WorkOrder.findById(workOrderId);

    if (!workOrder) {
        const error = new Error("Work order not found");
        error.statusCode = 404;
        throw error;
    }

    const currentStatus = workOrder.status || "DRAFT";

    if (currentStatus === nextStatus && !allowSameStatus) {
        return workOrder;
    }

    assertTransitionAllowed(currentStatus, nextStatus);

    const now = new Date();
    const actor = getActor({ actorType, actorId });
    const lifecycle = workOrder.lifecycleSnapshot?.toObject?.() || workOrder.lifecycleSnapshot || {};
    const timestampField = STAGE_TIMESTAMP_FIELD[nextStatus];

    workOrder.status = nextStatus;
    workOrder.lifecycleSnapshot = {
        ...lifecycle,
        currentStage: nextStatus,
        ...(timestampField ? { [timestampField]: lifecycle[timestampField] || now } : {}),
        lastTransitionAt: now,
        lastTransitionBy: actor.actorId,
        lastTransitionActorType: actor.actorType,
        lastTransitionNote: note,
    };

    workOrder.statusTimeline = [
        ...(Array.isArray(workOrder.statusTimeline) ? workOrder.statusTimeline : []),
        {
            fromStatus: currentStatus,
            toStatus: nextStatus,
            event,
            note,
            actorType: actor.actorType,
            actorId: actor.actorId,
            meta,
            at: now,
        },
    ];

    if (nextStatus === "SURVEY_BOOKED") {
        workOrder.surveySnapshot = {
            ...(workOrder.surveySnapshot?.toObject?.() || workOrder.surveySnapshot || {}),
            status: "BOOKED",
            bookedAt: workOrder.surveySnapshot?.bookedAt || now,
        };
    }

    if (nextStatus === "SURVEY_COMPLETED") {
        workOrder.surveySnapshot = {
            ...(workOrder.surveySnapshot?.toObject?.() || workOrder.surveySnapshot || {}),
            status: "COMPLETED",
            completedAt: workOrder.surveySnapshot?.completedAt || now,
        };
    }

    if (nextStatus === "EXECUTION_PAYMENT_PENDING") {
        workOrder.paymentStatus = workOrder.paymentStatus === "TOKEN_PAID" ? "TOKEN_PAID" : workOrder.paymentStatus;
    }

    await workOrder.save();
    return workOrder;
}

export function getAllowedNextStatuses(status) {
    return ALLOWED_TRANSITIONS[status] || [];
}


export async function attachFinalBoqSnapshot({
    workOrderId,
    finalBoqSnapshot = null,
    finalMilestonesSnapshot = null,
    finalPaymentScheduleSnapshot = null,
    finalExecutionPlanSnapshot = null,
    note = "Final BOQ uploaded",
    actorType = "ADMIN",
    actorId = null,
    meta = null,
}) {
    const update = {};
    const now = new Date();

    if (finalBoqSnapshot) update.boqSnapshot = finalBoqSnapshot;
    if (finalMilestonesSnapshot) update.milestonesSnapshot = finalMilestonesSnapshot;
    if (finalPaymentScheduleSnapshot) update.paymentScheduleSnapshot = finalPaymentScheduleSnapshot;
    if (finalExecutionPlanSnapshot) update.executionPlanSnapshot = finalExecutionPlanSnapshot;

    update["snapshotMeta.finalBoqUploadedAt"] = now;
    update["snapshotMeta.finalBoqUploadedBy"] = actorId;
    update["snapshotMeta.finalBoqSource"] = "TECHNICAL_SURVEY";

    await WorkOrder.findByIdAndUpdate(workOrderId, { $set: update });

    return transitionWorkOrderStatus({
        workOrderId,
        nextStatus: "FINAL_BOQ_READY",
        event: "FINAL_BOQ_UPLOADED",
        note,
        actorType,
        actorId,
        meta,
    });
}

export async function updateMilestoneProgress({
    workOrderId,
    milestoneKey,
    status = "IN_PROGRESS",
    progressPercent = null,
    note = "Milestone progress updated",
    actorType = "SUPERVISOR",
    actorId = null,
    meta = null,
}) {
    const workOrder = await WorkOrder.findById(workOrderId);

    if (!workOrder) {
        const error = new Error("Work order not found");
        error.statusCode = 404;
        throw error;
    }

    const now = new Date();
    const key = String(milestoneKey || "").trim();

    if (!key) {
        const error = new Error("milestoneKey is required");
        error.statusCode = 400;
        throw error;
    }

    const existingMilestones = Array.isArray(workOrder.milestonesSnapshot) ? workOrder.milestonesSnapshot : [];
    const normalizedStatus = String(status || "IN_PROGRESS").toUpperCase();
    const normalizedProgress = progressPercent === null || progressPercent === undefined
        ? normalizedStatus === "COMPLETED" ? 100 : null
        : Math.max(0, Math.min(100, Number(progressPercent) || 0));

    const nextMilestones = existingMilestones.map((milestone, index) => {
        const candidateKey = String(milestone.key || milestone.id || milestone.code || milestone.title || `milestone_${index + 1}`);
        if (candidateKey !== key) return milestone;

        return {
            ...milestone,
            key: milestone.key || candidateKey,
            status: normalizedStatus,
            progressPercent: normalizedProgress ?? milestone.progressPercent ?? 0,
            updatedAt: now,
            ...(normalizedStatus === "COMPLETED" ? { completedAt: now } : {}),
            lastNote: note,
        };
    });

    const found = nextMilestones.some((milestone, index) => {
        const candidateKey = String(milestone.key || milestone.id || milestone.code || milestone.title || `milestone_${index + 1}`);
        return candidateKey === key;
    });

    if (!found) {
        nextMilestones.push({
            key,
            title: key,
            status: normalizedStatus,
            progressPercent: normalizedProgress ?? 0,
            updatedAt: now,
            ...(normalizedStatus === "COMPLETED" ? { completedAt: now } : {}),
            lastNote: note,
        });
    }

    const currentHistory = Array.isArray(workOrder.milestoneProgressTimeline) ? workOrder.milestoneProgressTimeline : [];
    workOrder.milestonesSnapshot = nextMilestones;
    workOrder.milestoneProgressTimeline = [
        ...currentHistory,
        {
            milestoneKey: key,
            status: normalizedStatus,
            progressPercent: normalizedProgress,
            note,
            actorType: String(actorType || "SUPERVISOR").toUpperCase(),
            actorId,
            meta,
            at: now,
        },
    ];

    await workOrder.save();

    const targetStatus = normalizedStatus === "COMPLETED" && nextMilestones.length > 0 && nextMilestones.every((item) => String(item.status || "").toUpperCase() === "COMPLETED")
        ? "COMPLETED"
        : "MILESTONE_IN_PROGRESS";

    return transitionWorkOrderStatus({
        workOrderId,
        nextStatus: targetStatus,
        event: normalizedStatus === "COMPLETED" ? "MILESTONE_COMPLETED" : "MILESTONE_PROGRESS_UPDATED",
        note,
        actorType,
        actorId,
        meta: {
            milestoneKey: key,
            progressPercent: normalizedProgress,
            ...((meta && typeof meta === "object") ? meta : {}),
        },
        allowSameStatus: true,
    });
}
