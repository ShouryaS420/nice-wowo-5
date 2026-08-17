import WorkOrder from "../models/workOrder/WorkOrder.js";
import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import SupervisorVerification from "../models/workOrder/SupervisorVerification.js";
import MaterialVerification from "../models/workOrder/MaterialVerification.js";
import FeasibilityDecision from "../models/workOrder/FeasibilityDecision.js";
import { emitVerificationUpdated, emitWorkOrderUpdated } from "../services/realtime/realtimeEvents.js";

const VALID_DECISIONS = [
    "READY_TO_PROCEED",
    "CLIENT_ACTION_REQUIRED",
    "REVISION_REQUIRED",
    "TECHNICAL_REVIEW_REQUIRED",
    "ON_HOLD",
    "ESCALATED_TO_ADMIN",
];

function getSupervisorId(req) {
    return req.staff?._id || req.staffUser?._id || req.user?._id;
}

function sendControllerError(res, error, fallback = "Something went wrong") {
    const statusCode = error?.statusCode || 500;

    return res.status(statusCode).json({
        success: false,
        message: error?.message || fallback,
    });
}

function requireText(value, message) {
    if (!String(value || "").trim()) {
        const error = new Error(message);
        error.statusCode = 400;
        throw error;
    }
}

function mapDecisionToTaskStatus(decision) {
    switch (decision) {
        case "READY_TO_PROCEED":
            return "READY_FOR_WORKER_PLANNING";

        case "CLIENT_ACTION_REQUIRED":
            return "CLIENT_ACTION_REQUIRED";

        case "REVISION_REQUIRED":
            return "REVISION_REQUIRED";

        case "TECHNICAL_REVIEW_REQUIRED":
            return "TECHNICAL_REVIEW_REQUIRED";

        case "ON_HOLD":
            return "ON_HOLD";

        case "ESCALATED_TO_ADMIN":
            return "ESCALATED";

        default:
            return "FEASIBILITY_PENDING";
    }
}

function mapDecisionToWorkOrderStatus(decision) {
    switch (decision) {
        case "READY_TO_PROCEED":
            return "READY_FOR_WORKER_ASSIGNMENT";

        case "CLIENT_ACTION_REQUIRED":
            return "CLIENT_ACTION_REQUIRED";

        case "REVISION_REQUIRED":
            return "REVISION_REQUIRED";

        case "TECHNICAL_REVIEW_REQUIRED":
            return "ON_HOLD";

        case "ON_HOLD":
            return "ON_HOLD";

        case "ESCALATED_TO_ADMIN":
            return "ON_HOLD";

        default:
            return "SUPERVISOR_VERIFICATION_IN_PROGRESS";
    }
}

function validateDecisionPayload(body) {
    const decision = body.decision;

    if (!VALID_DECISIONS.includes(decision)) {
        const error = new Error("Valid feasibility decision is required");
        error.statusCode = 400;
        throw error;
    }

    if (
        [
            "CLIENT_ACTION_REQUIRED",
            "REVISION_REQUIRED",
            "TECHNICAL_REVIEW_REQUIRED",
            "ON_HOLD",
            "ESCALATED_TO_ADMIN",
        ].includes(decision)
    ) {
        requireText(body.reason, "Reason is required for this decision");
    }

    if (decision === "CLIENT_ACTION_REQUIRED") {
        requireText(
            body.clientActionNote,
            "Client action note is required when client action is needed"
        );
    }

    if (decision === "REVISION_REQUIRED") {
        requireText(
            body.verifiedQuantity,
            "Verified quantity is required for revision decision"
        );
    }
}

async function getVerifiedTaskForDecision({ taskId, supervisorId }) {
    const task = await SupervisorTask.findOne({
        _id: taskId,
        supervisorId,
        isActive: true,
    });

    if (!task) {
        const error = new Error("Supervisor task not found");
        error.statusCode = 404;
        throw error;
    }

    const workOrder = await WorkOrder.findById(task.workOrderId);

    if (!workOrder) {
        const error = new Error("Linked work order not found");
        error.statusCode = 404;
        throw error;
    }

    const verification = await SupervisorVerification.findOne({
        supervisorTaskId: task._id,
        supervisorId,
    });

    if (!verification?.reached?.isReached) {
        const error = new Error("Please mark reached site before feasibility decision");
        error.statusCode = 400;
        throw error;
    }

    const materialVerification = await MaterialVerification.findOne({
        supervisorTaskId: task._id,
        supervisorId,
        status: "SUBMITTED",
    });

    if (!materialVerification?.summary?.isComplete) {
        const error = new Error(
            "Please submit complete material verification before feasibility decision"
        );
        error.statusCode = 400;
        throw error;
    }

    return { task, workOrder, verification, materialVerification };
}

/**
 * PUT /api/supervisor/decision/tasks/:taskId
 */
export async function submitFeasibilityDecision(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        validateDecisionPayload(req.body);

        const { task, workOrder, verification, materialVerification } =
            await getVerifiedTaskForDecision({
                taskId,
                supervisorId,
            });

        const {
            decision,
            reason = "",
            clientActionNote = "",
            originalQuantity = "",
            verifiedQuantity = "",
            expectedStartReadiness = "",
            supervisorNotes = "",
        } = req.body;

        const feasibilityDecision = await FeasibilityDecision.findOneAndUpdate(
            {
                supervisorTaskId: task._id,
            },
            {
                $setOnInsert: {
                    supervisorTaskId: task._id,
                    workOrderId: workOrder._id,
                    supervisorId,
                },
                $set: {
                    decision,
                    reason: String(reason || "").trim(),
                    clientActionNote: String(clientActionNote || "").trim(),
                    originalQuantity: String(originalQuantity || "").trim(),
                    verifiedQuantity: String(verifiedQuantity || "").trim(),
                    expectedStartReadiness: String(expectedStartReadiness || "").trim(),
                    supervisorNotes: String(supervisorNotes || "").trim(),
                    submittedAt: new Date(),
                    status: "SUBMITTED",
                },
            },
            {
                new: true,
                upsert: true,
                runValidators: true,
            }
        );

        task.status = mapDecisionToTaskStatus(decision);
        await task.save();

        workOrder.status = mapDecisionToWorkOrderStatus(decision);
        await workOrder.save();

        verification.status =
            decision === "READY_TO_PROCEED"
                ? "WORKER_PLAN_PENDING"
                : "COMPLETED";
        await verification.save();

        emitVerificationUpdated({
            supervisorId,
            taskId: task._id,
            workOrderId: workOrder._id,
            step: "FEASIBILITY_DECISION",
            status: task.status,
            data: {
                decision,
                feasibilityDecision,
            },
        });

        emitWorkOrderUpdated({
            clientId: workOrder.clientId,
            workOrderId: workOrder._id,
            status: workOrder.status,
            data: {
                decision,
            },
        });

        return res.json({
            success: true,
            message: "Feasibility decision submitted",
            data: {
                feasibilityDecision,
                materialSummary: materialVerification.summary,
                taskStatus: task.status,
                workOrderStatus: workOrder.status,
                verificationStatus: verification.status,
            },
        });
    } catch (error) {
        return sendControllerError(
            res,
            error,
            "Unable to submit feasibility decision"
        );
    }
}

/**
 * GET /api/supervisor/decision/tasks/:taskId
 */
export async function getFeasibilityDecision(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const task = await SupervisorTask.findOne({
            _id: taskId,
            supervisorId,
            isActive: true,
        }).lean();

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found",
            });
        }

        const feasibilityDecision = await FeasibilityDecision.findOne({
            supervisorTaskId: task._id,
            supervisorId,
        }).lean();

        return res.json({
            success: true,
            data: feasibilityDecision || null,
        });
    } catch (error) {
        return sendControllerError(
            res,
            error,
            "Unable to fetch feasibility decision"
        );
    }
}