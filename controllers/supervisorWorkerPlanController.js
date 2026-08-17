import WorkOrder from "../models/workOrder/WorkOrder.js";
import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import SupervisorVerification from "../models/workOrder/SupervisorVerification.js";
import FeasibilityDecision from "../models/workOrder/FeasibilityDecision.js";
import WorkerRequirementPlan from "../models/workOrder/WorkerRequirementPlan.js";
import WorkerTask from "../models/workOrder/WorkerTask.js";
import { createWorkerTasksFromPlan } from "../services/workerTaskCreationService.js";
import {
    emitVerificationUpdated,
    emitWorkerTasksCreated,
    emitWorkOrderUpdated,
} from "../services/realtime/realtimeEvents.js";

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

function toPositiveNumber(value, fallback = 1) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return fallback;
    return num;
}

function normalizeSkillLevel(value) {
    const allowed = ["SKILLED", "SEMI_SKILLED", "HELPER", "SUPERVISOR"];
    return allowed.includes(value) ? value : "SKILLED";
}

function normalizeRoles(roles = []) {
    if (!Array.isArray(roles)) return [];

    return roles
        .map((role) => ({
            trade: String(role.trade || "").trim(),
            skillLevel: normalizeSkillLevel(role.skillLevel),
            workersRequired: toPositiveNumber(role.workersRequired, 0),
            expectedDays: toPositiveNumber(role.expectedDays, 1),
            notes: String(role.notes || "").trim(),
            workersAllocated: 0,
            allocationStatus: "PENDING",
        }))
        .filter((role) => role.trade && role.workersRequired > 0);
}

function buildWorkerSummary(roles = []) {
    const totalRoles = roles.length;

    const totalWorkers = roles.reduce(
        (sum, role) => sum + Number(role.workersRequired || 0),
        0
    );

    const maxExpectedDays = roles.reduce(
        (max, role) => Math.max(max, Number(role.expectedDays || 0)),
        0
    );

    return {
        totalRoles,
        totalWorkers,
        maxExpectedDays,
        isComplete: totalRoles > 0 && totalWorkers > 0,
    };
}

async function getReadyTaskForWorkerPlanning({ taskId, supervisorId }) {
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
        const error = new Error("Please mark reached site before worker planning");
        error.statusCode = 400;
        throw error;
    }

    const decision = await FeasibilityDecision.findOne({
        supervisorTaskId: task._id,
        supervisorId,
        decision: "READY_TO_PROCEED",
    });

    if (!decision) {
        const error = new Error(
            "Worker planning is allowed only after Ready to Proceed decision"
        );
        error.statusCode = 400;
        throw error;
    }

    return { task, workOrder, verification, decision };
}

/**
 * PUT /api/supervisor/worker-plan/tasks/:taskId
 */
export async function submitWorkerRequirementPlan(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const { task, workOrder, verification } =
            await getReadyTaskForWorkerPlanning({
                taskId,
                supervisorId,
            });

        const submit = req.body.submit !== false;
        const roles = normalizeRoles(req.body.roles);
        const summary = buildWorkerSummary(roles);

        if (!roles.length) {
            return res.status(400).json({
                success: false,
                message: "At least one worker role is required",
            });
        }

        if (submit && !summary.isComplete) {
            return res.status(400).json({
                success: false,
                message: "Complete worker requirement before submitting",
                data: { summary },
            });
        }

        const workerPlan = await WorkerRequirementPlan.findOneAndUpdate(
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
                    roles,
                    summary,
                    status: submit ? "ALLOCATION_PENDING" : "DRAFT",
                    submittedAt: submit ? new Date() : null,
                },
            },
            {
                new: true,
                upsert: true,
                runValidators: true,
            }
        );

        let workerTasks = [];

        if (submit) {
            workerTasks = await createWorkerTasksFromPlan(workerPlan);

            task.status = "READY_FOR_WORKER_ASSIGNMENT";
            await task.save();

            workOrder.status = "READY_FOR_WORKER_ASSIGNMENT";
            await workOrder.save();

            verification.status = "COMPLETED";
            await verification.save();
        }

        emitVerificationUpdated({
            supervisorId,
            taskId: task._id,
            workOrderId: workOrder._id,
            step: "WORKER_PLAN",
            status: task.status,
            data: {
                workerPlan,
            },
        });

        emitWorkerTasksCreated({
            supervisorId,
            taskId: task._id,
            workOrderId: workOrder._id,
            workerTasks,
        });

        emitWorkOrderUpdated({
            clientId: workOrder.clientId,
            workOrderId: workOrder._id,
            status: workOrder.status,
            data: {
                workerPlanSummary: workerPlan.summary,
            },
        });

        return res.json({
            success: true,
            message: submit
                ? "Worker requirement plan submitted"
                : "Worker requirement draft saved",
            data: {
                workerPlan,
                workerTasks,
                taskStatus: task.status,
                workOrderStatus: workOrder.status,
                verificationStatus: verification.status,
            },
        });
    } catch (error) {
        return sendControllerError(
            res,
            error,
            "Unable to submit worker requirement plan"
        );
    }
}

/**
 * GET /api/supervisor/worker-plan/tasks/:taskId
 */
export async function getWorkerRequirementPlan(req, res) {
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

        const workerPlan = await WorkerRequirementPlan.findOne({
            supervisorTaskId: task._id,
            supervisorId,
        }).lean();

        const workerTasks = workerPlan
            ? await WorkerTask.find({
                workerPlanId: workerPlan._id,
            })
                .sort({ createdAt: -1 })
                .lean()
            : [];

        return res.json({
            success: true,
            data: {
                workerPlan: workerPlan || null,
                workerTasks,
            },
        });
    } catch (error) {
        return sendControllerError(
            res,
            error,
            "Unable to fetch worker requirement plan"
        );
    }
}

/**
 * GET /api/supervisor/worker-plan/tasks/:taskId/worker-tasks
 */
export async function listWorkerTasksForSupervisorTask(req, res) {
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

        const workerTasks = await WorkerTask.find({
            supervisorTaskId: task._id,
        })
            .sort({ createdAt: -1 })
            .lean();

        return res.json({
            success: true,
            data: workerTasks,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch worker tasks");
    }
}