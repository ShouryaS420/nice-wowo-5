import WorkOrder from "../models/workOrder/WorkOrder.js";
import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import Staff from "../models/Staff.js";
import { emitSupervisorTaskAssigned } from "./realtime/realtimeEvents.js";

function normalizePriority(priority) {
    if (priority === "LOW") return "LOW";
    if (priority === "HIGH") return "HIGH";
    if (priority === "URGENT") return "URGENT";
    return "NORMAL";
}

function buildTaskTitle(workOrder) {
    return (
        workOrder.workTypeSnapshot?.title ||
        workOrder.categorySnapshot?.name ||
        "Work Order Verification"
    );
}

function buildTaskDescription(workOrder) {
    const category = workOrder.categorySnapshot?.name || "";
    const workType = workOrder.workTypeSnapshot?.title || "";
    const address =
        workOrder.addressSnapshot?.area ||
        workOrder.addressSnapshot?.city ||
        "";

    return [category, workType, address].filter(Boolean).join(" • ");
}

export async function assignSupervisorToWorkOrder({
    workOrderId,
    supervisorId,
    priority = "NORMAL",
    dueAt = null,
    notes = "",
    assignmentSource = "MANUAL_ADMIN",
    assignedZoneId = null,
}) {
    const workOrder = await WorkOrder.findById(workOrderId);

    if (!workOrder) {
        const error = new Error("Work order not found");
        error.statusCode = 404;
        throw error;
    }

    if (workOrder.status === "CANCELLED") {
        const error = new Error("Cannot assign supervisor to cancelled work order");
        error.statusCode = 400;
        throw error;
    }

    const supervisor = await Staff.findById(supervisorId).lean();

    if (!supervisor) {
        const error = new Error("Supervisor not found");
        error.statusCode = 404;
        throw error;
    }

    const now = new Date();
    const title = buildTaskTitle(workOrder);

    const task = await SupervisorTask.findOneAndUpdate(
        {
            workOrderId: workOrder._id,
        },
        {
            $setOnInsert: {
                workOrderId: workOrder._id,
                workOrderNo: workOrder.workOrderNo,
                clientId: workOrder.clientId,
                categoryId: workOrder.categoryId,
                workTypeId: workOrder.workTypeId,
                assignedAt: now,
            },

            $set: {
                supervisorId,
                siteId: workOrder.siteId || null,

                title,
                description: buildTaskDescription(workOrder),

                priority: normalizePriority(priority),
                dueAt: dueAt ? new Date(dueAt) : null,
                notes,

                assignmentSource,
                status: "ASSIGNED",
                activeStep: "overview",

                addressSnapshot: workOrder.addressSnapshot || {},
                categorySnapshot: workOrder.categorySnapshot || {},
                workTypeSnapshot: workOrder.workTypeSnapshot || {},
                pricingSnapshot: workOrder.pricingSnapshot || {},
                clientSnapshot: workOrder.clientSnapshot || {},

                isActive: true,
            },
        },
        {
            new: true,
            upsert: true,
            runValidators: true,
        }
    );

    workOrder.assignment = {
        ...(workOrder.assignment?.toObject?.() || workOrder.assignment || {}),

        status: "ASSIGNED",
        assignedSupervisorId: supervisorId,
        assignedZoneId:
            assignedZoneId ||
            workOrder.assignment?.assignedZoneId ||
            null,

        assignedAt: now,
        lastAttemptAt: workOrder.assignment?.lastAttemptAt || now,
        attempts: workOrder.assignment?.attempts || 1,
        failureReason: "",
        assignmentSource:
            assignmentSource === "AUTO_SYSTEM" ? "AUTO" : assignmentSource,
        nextRetryAt: null,
        maxAttempts: workOrder.assignment?.maxAttempts || 8,
    };

    workOrder.status = "SUPERVISOR_ASSIGNED";

    await workOrder.save();

    emitSupervisorTaskAssigned({
        supervisorId,
        task,
    });

    return task;
}