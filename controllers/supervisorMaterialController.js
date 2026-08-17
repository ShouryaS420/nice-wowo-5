import WorkOrder from "../models/workOrder/WorkOrder.js";
import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import SupervisorVerification from "../models/workOrder/SupervisorVerification.js";
import MaterialVerification from "../models/workOrder/MaterialVerification.js";
import VerificationPhoto from "../models/workOrder/VerificationPhoto.js";
import { emitVerificationUpdated } from "../services/realtime/realtimeEvents.js";
import WorkOrderVerificationTask from "../models/WorkOrderVerificationTask.js";
import {
    ensurePostVerificationPlanningReady,
} from "../services/workOrder/postVerificationPlanning.service.js";
import WorkerRequirementPlan from "../models/intelligence/WorkerRequirementPlan.js";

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

function normalizeStatus(status) {
    const allowed = [
        "PENDING",
        "AVAILABLE",
        "PARTIAL",
        "MISSING",
        "NOT_REQUIRED",
    ];

    return allowed.includes(status) ? status : "PENDING";
}

function buildMaterialSummary(items = []) {
    const total = items.length;

    const available = items.filter((i) => i.status === "AVAILABLE").length;
    const partial = items.filter((i) => i.status === "PARTIAL").length;
    const missing = items.filter((i) => i.status === "MISSING").length;
    const notRequired = items.filter((i) => i.status === "NOT_REQUIRED").length;

    const checked = available + partial + missing + notRequired;
    const pending = total - checked;

    return {
        total,
        checked,
        available,
        partial,
        missing,
        notRequired,
        pending,
        hasIssue: partial > 0 || missing > 0,
        isComplete: total > 0 && checked === total,
    };
}

function normalizeItems(items = []) {
    if (!Array.isArray(items)) return [];

    return items.map((item) => ({
        itemKey: String(item.itemKey || item.id || "").trim(),
        title: String(item.title || "").trim(),
        sub: String(item.sub || "").trim(),
        requiredHint: String(item.requiredHint || "").trim(),
        proofRequired: !!item.proofRequired,

        status: normalizeStatus(item.status),

        availableQty: String(item.availableQty || "").trim(),
        requiredQty: String(item.requiredQty || "").trim(),
        shortageQty: String(item.shortageQty || "").trim(),
        remarks: String(item.remarks || "").trim(),

        photoIds: Array.isArray(item.photoIds) ? item.photoIds : [],
    }));
}

async function getVerifiedTask({ taskId, supervisorId }) {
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

    // if (!verification?.reached?.isReached) {
    //     const error = new Error("Please mark reached site before material check");
    //     error.statusCode = 400;
    //     throw error;
    // }

    return { task, workOrder, verification };
}

async function validateMaterialPhotoIds({ photoIds, taskId, supervisorId }) {
    if (!photoIds?.length) return;

    const count = await VerificationPhoto.countDocuments({
        _id: { $in: photoIds },
        supervisorTaskId: taskId,
        supervisorId,
        photoType: "MATERIAL_PROOF",
        isActive: true,
    });

    if (count !== photoIds.length) {
        const error = new Error("One or more material proof photos are invalid");
        error.statusCode = 400;
        throw error;
    }
}

function getWorkOrderQuantity(workOrder) {
    const pricingQty = Number(workOrder?.pricingSnapshot?.quantity || 0);
    if (pricingQty > 0) return pricingQty;

    const measurementQty = (workOrder?.measurements || [])
        .map((item) => Number(item?.value || 0))
        .find((value) => value > 0);

    if (measurementQty > 0) return measurementQty;

    return 1000;
}

function buildDefaultWorkerRoles(workOrder) {
    const category = String(workOrder?.categorySnapshot?.name || "").toUpperCase();
    const workType = String(workOrder?.workTypeSnapshot?.title || "").toUpperCase();
    const quantity = getWorkOrderQuantity(workOrder);

    if (category.includes("RCC") && workType.includes("SLAB")) {
        return [
            {
                trade: "SHUTTERING",
                skillLevel: "SKILLED",
                workersRequired: Math.max(2, Math.ceil(quantity / 300)),
                expectedDays: 2,
                notes: "Auto-generated after supervisor verification.",
                workersAllocated: 0,
                allocationStatus: "PENDING",
            },
            {
                trade: "BAR_BENDING",
                skillLevel: "SKILLED",
                workersRequired: Math.max(2, Math.ceil(quantity / 450)),
                expectedDays: 1,
                notes: "Auto-generated after supervisor verification.",
                workersAllocated: 0,
                allocationStatus: "PENDING",
            },
            {
                trade: "CONCRETE",
                skillLevel: "SKILLED",
                workersRequired: Math.max(2, Math.ceil(quantity / 500)),
                expectedDays: 1,
                notes: "Auto-generated after supervisor verification.",
                workersAllocated: 0,
                allocationStatus: "PENDING",
            },
            {
                trade: "HELPER",
                skillLevel: "HELPER",
                workersRequired: Math.max(2, Math.ceil(quantity / 500)),
                expectedDays: 2,
                notes: "Auto-generated after supervisor verification.",
                workersAllocated: 0,
                allocationStatus: "PENDING",
            },
        ];
    }

    return [
        {
            trade: category || workType || "GENERAL",
            skillLevel: "SKILLED",
            workersRequired: Math.max(1, Math.ceil(quantity / 500)),
            expectedDays: 1,
            notes: "Auto-generated after supervisor verification.",
            workersAllocated: 0,
            allocationStatus: "PENDING",
        },
    ];
}

function buildWorkerPlanSummary(roles = []) {
    const totalRoles = roles.length;
    const totalWorkers = roles.reduce(
        (sum, role) => sum + Number(role.workersRequired || 0),
        0
    );
    const maxExpectedDays = roles.reduce(
        (max, role) => Math.max(max, Number(role.expectedDays || 1)),
        0
    );

    return {
        totalRoles,
        totalWorkers,
        maxExpectedDays,
        isComplete: totalRoles > 0 && totalWorkers > 0,
    };
}

/**
 * PUT /api/supervisor/material/tasks/:taskId
 */
export async function submitMaterialVerification(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const { task, workOrder, verification } = await getVerifiedTask({
            taskId,
            supervisorId,
        });

        const items = normalizeItems(req.body.items);
        const submit = req.body.submit !== false;

        if (!items.length) {
            return res.status(400).json({
                success: false,
                message: "Material checklist items are required",
            });
        }

        for (const item of items) {
            if (!item.itemKey || !item.title) {
                return res.status(400).json({
                    success: false,
                    message: "Every material item must have itemKey and title",
                });
            }

            if (item.proofRequired && item.status !== "NOT_REQUIRED") {
                await validateMaterialPhotoIds({
                    photoIds: item.photoIds,
                    taskId: task._id,
                    supervisorId,
                });
            }
        }

        const summary = buildMaterialSummary(items);

        if (submit && !summary.isComplete) {
            return res.status(400).json({
                success: false,
                message: "Complete all material checklist items before submitting",
                data: { summary },
            });
        }

        const materialVerification = await MaterialVerification.findOneAndUpdate(
            { supervisorTaskId: task._id },
            {
                $setOnInsert: {
                    supervisorTaskId: task._id,
                    workOrderId: workOrder._id,
                    supervisorId,
                },
                $set: {
                    items,
                    summary,
                    status: submit ? "SUBMITTED" : "DRAFT",
                    submittedAt: submit ? new Date() : null,
                },
            },
            { new: true, upsert: true, runValidators: true }
        );

        const missingItems = items.filter((item) =>
            ["MISSING", "PARTIAL"].includes(item.status)
        );

        const hasMissing = missingItems.length > 0;

        workOrder.status = hasMissing
            ? "CLIENT_MATERIAL_ACTION_REQUIRED"
            : "REMAINING_PAYMENT_PENDING";

        workOrder.verification = {
            ...(workOrder.verification?.toObject?.() || workOrder.verification || {}),
            status: "SUPERVISOR_VERIFICATION_COMPLETED",
            materialVerificationId: materialVerification._id,
            hasMissingMaterial: hasMissing,
            missingMaterialItems: missingItems,
            materialSummary: summary,
            supervisorSubmittedAt: new Date(),
        };

        workOrder.materialAction = {
            ...(workOrder.materialAction?.toObject?.() || workOrder.materialAction || {}),
            required: hasMissing,
            status: hasMissing ? "PENDING_CLIENT_PROOF" : "NOT_REQUIRED",
            items: missingItems,
            createdAt: hasMissing ? new Date() : null,
        };

        await workOrder.save();

        if (submit && !hasMissing) {
            await ensurePostVerificationPlanningReady({
                workOrderId: workOrder._id,
                supervisorTaskId: task._id,
                supervisorId,
            });
        }

        await WorkOrderVerificationTask.findOneAndUpdate(
            {
                workOrderId: workOrder._id,
                assignedSupervisorId: supervisorId,
                isActive: true,
            },
            {
                $set: {
                    status: submit ? "COMPLETED" : "IN_PROGRESS",
                    activeStep: submit ? "completed" : "material",

                    "materialReadiness.checks": items.map((item) => ({
                        itemId: item.itemKey,
                        title: item.title,
                        sub: item.sub || item.requiredHint || "",
                        status: item.status,
                        requiredQty: item.requiredQty,
                        availableQty: item.availableQty,
                        shortageQty: item.shortageQty,
                        remarks: item.remarks,
                        blocking: !!item.blocking,
                        photos: item.photos || [],
                        lastUpdatedAt: new Date(),
                    })),

                    "materialReadiness.summary": summary,
                    "materialReadiness.submittedAt": submit ? new Date() : null,

                    "timing.materialCheckedAt": new Date(),
                    "timing.verificationSubmittedAt": submit ? new Date() : null,
                    "timing.completedAt": submit ? new Date() : null,
                },
            },
            { new: true }
        );

        if (submit) {
            task.status = "VERIFICATION_COMPLETED";
            task.activeStep = "completed";
            task.isVerificationCompleted = true;
            task.verificationSubmittedAt = new Date();
            task.materialVerificationId = materialVerification._id;
            task.materialChecklist = items;
            task.missingMaterialItems = missingItems;
            task.materialCheckedAt = new Date();
        } else {
            task.status = "MATERIAL_CHECK_PENDING";
            task.activeStep = "material";
            task.isVerificationCompleted = false;
        }

        await task.save();

        const updatedVerification = await SupervisorVerification.findOneAndUpdate(
            {
                supervisorTaskId: task._id,
                supervisorId,
            },
            {
                $setOnInsert: {
                    supervisorTaskId: task._id,
                    workOrderId: workOrder._id,
                    supervisorId,
                },
                $set: {
                    status: submit ? "COMPLETED" : "MATERIAL_PENDING",
                    materialVerificationId: materialVerification._id,
                    updatedAt: new Date(),
                },
            },
            {
                new: true,
                upsert: true,
                runValidators: true,
            }
        );

        const workerPlan = await WorkerRequirementPlan.findOne({
            workOrderId: workOrder._id,
            isActive: true,
        });

        if (submit && summary.hasIssue) {
            workOrder.status = "CLIENT_ACTION_REQUIRED";
            await workOrder.save();
        }

        emitVerificationUpdated({
            supervisorId,
            taskId: task._id,
            workOrderId: workOrder._id,
            step: "MATERIAL_CHECK",
            status: task.status,
            data: {
                summary,
                materialVerification,
            },
        });

        return res.json({
            success: true,
            message: submit
                ? "Material verification submitted"
                : "Material verification draft saved",
            data: {
                materialVerification,
                taskStatus: task.status,
                verificationStatus: updatedVerification.status,
                workerPlan,
                workOrderStatus: workOrder.status,
            },
        });
    } catch (error) {
        console.log('error:', error);
        return sendControllerError(
            res,
            error,
            "Unable to submit material verification"
        );
    }
}

/**
 * GET /api/supervisor/material/tasks/:taskId
 */
export async function getMaterialVerification(req, res) {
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

        const materialVerification = await MaterialVerification.findOne({
            supervisorTaskId: task._id,
            supervisorId,
        }).lean();

        return res.json({
            success: true,
            data: materialVerification || null,
        });
    } catch (error) {
        return sendControllerError(
            res,
            error,
            "Unable to fetch material verification"
        );
    }
}

export async function submitSupervisorMaterialCheck(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;
        const { items = [], notes = "" } = req.body;

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Material checklist items are required.",
            });
        }

        const task = await SupervisorTask.findOne({
            _id: taskId,
            supervisorId,
            isActive: true,
        });

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found.",
            });
        }

        const now = new Date();

        const normalizedItems = items.map((item) => ({
            itemKey: item.itemKey || "",
            title: item.title || "",
            status: String(item.status || "").toUpperCase(),
            requiredHint: item.requiredHint || "",
            proofRequired: !!item.proofRequired,
            requiredQty: item.requiredQty || "",
            availableQty: item.availableQty || "",
            shortageQty: item.shortageQty || "",
            blocking: !!item.blocking,
            photos: item.photos || [],
            remarks: item.remarks || "",
        }));

        const missingItems = normalizedItems.filter((item) =>
            ["MISSING", "PARTIAL"].includes(item.status)
        );

        const hasMissing = missingItems.length > 0;

        const summary = {
            total: normalizedItems.length,
            available: normalizedItems.filter((item) => item.status === "AVAILABLE").length,
            partial: normalizedItems.filter((item) => item.status === "PARTIAL").length,
            missing: normalizedItems.filter((item) => item.status === "MISSING").length,
            notRequired: normalizedItems.filter((item) => item.status === "NOT_REQUIRED").length,
            hasMissing,
            missingCount: missingItems.length,
        };

        const materialVerification = await MaterialVerification.findOneAndUpdate(
            {
                supervisorTaskId: task._id,
                workOrderId: task.workOrderId,
            },
            {
                $set: {
                    supervisorTaskId: task._id,
                    workOrderId: task.workOrderId,
                    supervisorId,
                    clientId: task.clientId,
                    categoryId: task.categoryId,
                    workTypeId: task.workTypeId,
                    items: normalizedItems,
                    missingItems,
                    summary,
                    notes,
                    status: "SUBMITTED",
                    submittedAt: now,
                    isActive: true,
                },
            },
            {
                new: true,
                upsert: true,
                runValidators: true,
            }
        );

        const nextWorkOrderStatus = hasMissing
            ? "CLIENT_MATERIAL_ACTION_REQUIRED"
            : "REMAINING_PAYMENT_PENDING";

        const updatedTask = await SupervisorTask.findByIdAndUpdate(
            task._id,
            {
                $set: {
                    materialChecklist: normalizedItems,
                    missingMaterialItems: missingItems,
                    materialNotes: notes,
                    materialCheckedAt: now,
                    materialVerificationId: materialVerification._id,

                    status: "VERIFICATION_COMPLETED",
                    activeStep: "completed",
                    isVerificationCompleted: true,
                    verificationSubmittedAt: now,
                },
            },
            { new: true }
        );

        await WorkOrderVerificationTask.findOneAndUpdate(
            {
                workOrderId: task.workOrderId,
                assignedSupervisorId: supervisorId,
                isActive: true,
            },
            {
                $set: {
                    "materialReadiness.checks": normalizedItems.map((item) => ({
                        itemId: item.itemKey,
                        title: item.title,
                        sub: item.requiredHint || "",
                        status: item.status,
                        requiredQty: item.requiredQty,
                        availableQty: item.availableQty,
                        shortageQty: item.shortageQty,
                        remarks: item.remarks,
                        blocking: item.blocking,
                        photos: item.photos || [],
                        lastUpdatedAt: now,
                    })),
                    "materialReadiness.summary": {
                        ...summary,
                        checked: summary.available + summary.partial + summary.missing + summary.notRequired,
                        pending: Math.max(summary.total - (summary.available + summary.partial + summary.missing + summary.notRequired), 0),
                        hasIssue: hasMissing,
                        isComplete: true,
                        criticalMissing: missingItems.filter((item) => item.blocking).length,
                        isBlocking: missingItems.some((item) => item.blocking),
                    },
                    "materialReadiness.submittedAt": now,
                    status: "COMPLETED",
                    activeStep: "submitted",
                    "timing.materialSubmittedAt": now,
                    "timing.verificationSubmittedAt": now,
                    "timing.completedAt": now,
                },
            },
            { new: true }
        );

        const updatedWorkOrder = await WorkOrder.findByIdAndUpdate(
            task.workOrderId,
            {
                $set: {
                    status: nextWorkOrderStatus,

                    "verification.status": "SUPERVISOR_VERIFICATION_SUBMITTED",
                    "verification.supervisorTaskId": task._id,
                    "verification.materialVerificationId": materialVerification._id,
                    "verification.hasMissingMaterial": hasMissing,
                    "verification.missingMaterialItems": missingItems,
                    "verification.materialSummary": summary,
                    "verification.supervisorSubmittedAt": now,

                    "materialAction.status": hasMissing ? "PENDING_CLIENT_PROOF" : "NOT_REQUIRED",
                    "materialAction.required": hasMissing,
                    "materialAction.items": missingItems,
                    "materialAction.createdAt": hasMissing ? now : null,
                },
            },
            { new: true }
        );

        if (nextWorkOrderStatus === "REMAINING_PAYMENT_PENDING") {
            await ensurePostVerificationPlanningReady({
                workOrderId: updatedWorkOrder._id,
                supervisorTaskId: task._id,
                supervisorId,
            });
        }

        const io = req.app.get("io");

        if (io) {
            io.to(`workOrder:${task.workOrderId}`).emit("workOrder:verification-submitted", {
                workOrderId: task.workOrderId,
                taskId: task._id,
                materialVerificationId: materialVerification._id,
                hasMissing,
                missingItems,
                workOrderStatus: nextWorkOrderStatus,
                updatedAt: now,
            });

            io.to(`supervisor:${supervisorId}`).emit("supervisorTask:completed", {
                taskId: task._id,
                workOrderId: task.workOrderId,
                status: "VERIFICATION_COMPLETED",
                activeStep: "completed",
                updatedAt: now,
            });

            io.emit("admin:workOrder:updated", {
                workOrderId: task.workOrderId,
                status: nextWorkOrderStatus,
                updatedAt: now,
            });
        }

        return res.json({
            success: true,
            message: "Supervisor verification submitted successfully.",
            data: {
                task: updatedTask,
                materialVerification,
                hasMissing,
                missingItems,
                workOrderStatus: nextWorkOrderStatus,
                activeStep: "completed",
                isVerificationCompleted: true,
            },
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message || "Unable to submit supervisor verification.",
        });
    }
}
