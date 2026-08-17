import WorkOrder from "../models/workOrder/WorkOrder.js";
import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import { assignSupervisorToWorkOrder } from "../services/supervisorAssignmentService.js";
import WorkOrderVerificationTask from "../models/WorkOrderVerificationTask.js";
import {
    emitSupervisorVerificationStarted,
    emitSupervisorLocationUpdated,
} from "../services/realtime/realtimeEvents.js";
import MaterialChecklistTemplate from "../models/workCatalog/MaterialChecklistTemplate.js";
import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobReadinessTask from "../models/executionJobs/ExecutionJobReadinessTask.js";
import { ensureWorkerPoolAfterReadiness } from "../services/executionJobs/executionJobReadinessOrchestrator.service.js";

function getSupervisorId(req) {
    return (
        req.vendorUser?._id ||
        req.vendorUser?.id ||
        req.staff?._id ||
        req.staff?.id ||
        req.staff?.staffId ||
        req.staff?.userId ||
        req.staff?.vendorUserId ||
        req.staffUser?._id ||
        req.staffUser?.id ||
        req.user?._id ||
        req.user?.id ||
        null
    );
}

function sendControllerError(res, error, fallback = "Something went wrong") {
    const statusCode = error?.statusCode || 500;

    return res.status(statusCode).json({
        success: false,
        message: error?.message || fallback,
    });
}

function mapTaskForApp(task, workOrder, materialTemplate = null) {
    return {
        id: task._id,
        taskId: task._id,
        workOrderId: workOrder._id,
        workOrderNo: workOrder.workOrderNo,

        status: task.status,
        priority: task.priority,
        title: task.title,

        materialTemplate,

        activeStep: task.activeStep || "details",

        categoryName: workOrder.categorySnapshot?.name || "",
        workTitle: workOrder.workTypeSnapshot?.title || task.title,
        categoryKey:
            workOrder.categorySnapshot?.slug ||
            task.categorySnapshot?.slug ||
            "",

        workTypeKey:
            workOrder.workTypeSnapshot?.slug ||
            task.workTypeSnapshot?.slug ||
            "",

        client: {
            id: workOrder.clientId,
            name: workOrder.clientSnapshot?.name || "",
            phone: workOrder.clientSnapshot?.phone || "",
        },

        isVerificationCompleted:
            task.isVerificationCompleted ||
            task.status === "VERIFICATION_COMPLETED" ||
            task.status === "VERIFICATION_SUBMITTED" ||
            task.activeStep === "completed",

        verificationSubmittedAt: task.verificationSubmittedAt || null,
        materialVerificationId: task.materialVerificationId || null,
        workOrderStatus: workOrder.status,
        materialAction: workOrder.materialAction || null,
        verification: workOrder.verification || null,

        site: {
            siteId: workOrder.siteId,
            title: workOrder.addressSnapshot?.label || "Work Site",
            address: workOrder.addressSnapshot?.fullAddress || "",
            area: workOrder.addressSnapshot?.city || "",
            latitude: workOrder.addressSnapshot?.latitude,
            longitude: workOrder.addressSnapshot?.longitude,
            landmark: workOrder.addressSnapshot?.landmark || "",
            pincode: workOrder.addressSnapshot?.pincode || "",
        },

        slot: {
            date: workOrder.slotSnapshot?.date,
            dateLabel: workOrder.slotSnapshot?.dateLabel,
            startTime: workOrder.slotSnapshot?.startTime,
            endTime: workOrder.slotSnapshot?.endTime,
            display: workOrder.slotSnapshot?.display,
        },

        workItems: [
            {
                id: String(workOrder.workTypeId),
                title: workOrder.workTypeSnapshot?.title || "",
                quantity: workOrder.pricingSnapshot?.quantity || 0,
                unit: workOrder.pricingSnapshot?.unit || "",
                notes: "",
            },
        ],

        selectedOptions: workOrder.selectedOptions || [],
        measurements: workOrder.measurements || [],

        payment: {
            tokenPaid: workOrder.payment?.tokenAmount || 0,
            estimatedTotal: workOrder.pricingSnapshot?.totalPayable || 0,
            paymentStatus: workOrder.payment?.paymentStatus || "PENDING",
        },

        assignedAt: task.assignedAt,
        dueAt: task.dueAt,
        notes: task.notes,
    };
}

async function getMaterialTemplateForWorkOrder(workOrder) {
    const workTypeTemplate = await MaterialChecklistTemplate.findOne({
        categoryId: workOrder.categoryId,
        workTypeId: workOrder.workTypeId,
        isActive: true,
    }).lean();

    if (workTypeTemplate) return workTypeTemplate;

    return MaterialChecklistTemplate.findOne({
        categoryId: workOrder.categoryId,
        workTypeId: null,
        isActive: true,
    }).lean();
}


function mapExecutionJobForSupervisor(job, assignment) {
    const workers = Array.isArray(assignment?.workers) ? assignment.workers : [];
    const acceptedWorkers = workers.filter((worker) => ["ASSIGNED", "ACCEPTED"].includes(worker.status));
    const requiredWorkers = (job.teamRequirements || []).reduce((sum, role) => sum + Number(role.requiredCount || 0), 0);

    return {
        id: String(job._id),
        taskId: String(job._id),
        sourceType: "EXECUTION_JOB",
        executionJobId: String(job._id),
        jobCode: job.jobCode,
        workOrderId: job.jobCode,
        workTitle: job.title,
        title: job.title,
        categoryName: job.category?.name || "",
        workTypeName: job.workType?.name || "",
        status: job.status,
        readinessStatus: job.readiness?.status || "PENDING",
        readiness: job.readiness || {},
        priority: job.priority || "NORMAL",
        paymentType: job.paymentConfig?.paymentType || "TARGET_BASED",
        quantity: job.quantity || {},
        target: job.target || {},
        attendanceConfig: job.attendanceConfig || {},
        teamRequirements: job.teamRequirements || [],
        assignmentProgress: {
            required: requiredWorkers,
            assigned: acceptedWorkers.length,
        },
        assignedWorkers: acceptedWorkers,
        site: {
            siteId: job.siteId || "",
            title: job.siteSnapshot?.name || job.siteSnapshot?.title || "Assigned site",
            address: job.geoLocation?.formattedAddress || job.siteSnapshot?.address || "",
            area: job.workLocation?.locationLabel || job.siteSnapshot?.area || "",
            latitude: job.geoLocation?.latitude,
            longitude: job.geoLocation?.longitude,
            radiusMeters: job.geoLocation?.radiusMeters || 150,
        },
        workLocation: job.workLocation || {},
        instructions: job.instructions || [],
        safetyInstructions: job.safetyInstructions || [],
        qualityInstructions: job.qualityInstructions || [],
        payment: {
            totalWorkerPoolAmount: job.paymentConfig?.totalWorkerPoolAmount || 0,
            currency: job.paymentConfig?.currency || "INR",
        },
        slot: {
            display: job.target?.deadlineAt ? `Due ${new Date(job.target.deadlineAt).toLocaleDateString("en-IN")}` : "No deadline",
        },
        assignedAt: assignment?.updatedAt || assignment?.createdAt || job.publishedAt || job.createdAt,
        createdAt: job.createdAt,
    };
}

function mapExecutionReadinessInboxTask(task, readinessTask, job) {
    const source = task?.sourceSnapshot || {};
    const site = readinessTask?.siteSnapshot || source?.site || {};

    return {
        id: String(task._id),
        taskId: String(readinessTask?._id || task.executionJobReadinessTaskId || task._id),
        inboxTaskId: String(task._id),
        sourceType: "EXECUTION_JOB_READINESS",
        taskSource: "EXECUTION_JOB_READINESS",
        executionJobId: String(job?._id || task.executionJobId || ""),
        readinessTaskId: String(readinessTask?._id || task.executionJobReadinessTaskId || ""),
        jobCode: job?.jobCode || source?.jobCode || task.workOrderNo || "",
        workOrderId: job?.jobCode || source?.jobCode || task.workOrderNo || "",
        title: job?.title || task.title || "Site readiness verification",
        workTitle: job?.title || task.title || "Site readiness verification",
        categoryName: readinessTask?.categorySnapshot?.name || job?.categorySnapshot?.name || job?.category?.name || source?.categorySnapshot?.name || "",
        workTypeName: readinessTask?.workTypeSnapshot?.title || readinessTask?.workTypeSnapshot?.name || job?.workTypeSnapshot?.title || job?.workType?.name || source?.workTypeSnapshot?.title || "",
        status: readinessTask?.status || task.status || "ASSIGNED",
        decision: readinessTask?.decision || "PENDING",
        priority: job?.priority || task.priority || "NORMAL",
        activeStep: task.activeStep || "details",
        site: {
            siteId: site?.siteId || job?.siteId || "",
            title: site?.name || "Assigned site",
            address: site?.address || job?.geoLocation?.formattedAddress || "",
            area: site?.area || job?.workLocation?.locationLabel || "",
            latitude: site?.latitude ?? job?.geoLocation?.latitude,
            longitude: site?.longitude ?? job?.geoLocation?.longitude,
            radiusMeters: site?.radiusMeters || job?.geoLocation?.radiusMeters || 150,
        },
        optionSnapshot: readinessTask?.optionSnapshot || source?.optionSnapshot || [],
        proposedWorkerRoles: readinessTask?.proposedWorkerRoles || source?.proposedWorkerRoles || job?.teamRequirements || [],
        confirmedWorkerRoles: readinessTask?.confirmedWorkerRoles || [],
        assignedAt: readinessTask?.assignedAt || task.assignedAt || task.createdAt,
        acceptedAt: readinessTask?.acceptedAt || task.acceptedAt || null,
        reachedAt: readinessTask?.reachedAt || task.visitConfirmedAt || null,
        dueAt: task.dueAt || job?.target?.startAt || null,
        createdAt: task.createdAt,
    };
}

/**
 * ADMIN / DASHBOARD
 * POST /api/supervisor/tasks/assign
 */
export async function assignSupervisorTask(req, res) {
    try {
        const {
            workOrderId,
            supervisorId,
            priority = "NORMAL",
            dueAt = null,
            notes = "",
        } = req.body;

        if (!workOrderId || !supervisorId) {
            return res.status(400).json({
                success: false,
                message: "workOrderId and supervisorId are required",
            });
        }

        const task = await assignSupervisorToWorkOrder({
            workOrderId,
            supervisorId,
            priority,
            dueAt,
            notes,
            assignmentSource: "MANUAL_ADMIN",
        });

        return res.status(201).json({
            success: true,
            message: "Supervisor task assigned",
            data: task,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to assign supervisor task");
    }
}

/**
 * SUPERVISOR APP
 * GET /api/supervisor/tasks
 */
export async function listMySupervisorTasks(req, res) {
    try {
        const supervisorId = getSupervisorId(req);

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const { status } = req.query;
        const query = { supervisorId, isActive: true };

        if (status && status !== "ALL") query.status = status;

        const tasks = await SupervisorTask.find(query)
            .sort({ assignedAt: -1, createdAt: -1 })
            .lean();

        const workOrderInboxTasks = tasks.filter(
            (task) => (task.taskSource || "WORK_ORDER_VERIFICATION") === "WORK_ORDER_VERIFICATION"
        );
        const readinessInboxTasks = tasks.filter(
            (task) => task.taskSource === "EXECUTION_JOB_READINESS"
        );

        const workOrderIds = workOrderInboxTasks.map((task) => task.workOrderId).filter(Boolean);
        const workOrders = await WorkOrder.find({ _id: { $in: workOrderIds } }).lean();
        const workOrderMap = new Map(workOrders.map((order) => [String(order._id), order]));

        const workOrderTasks = workOrderInboxTasks
            .map((task) => {
                const workOrder = workOrderMap.get(String(task.workOrderId));
                if (!workOrder) return null;
                return { ...mapTaskForApp(task, workOrder), sourceType: "WORK_ORDER_VERIFICATION" };
            })
            .filter(Boolean);

        const readinessTaskIds = readinessInboxTasks
            .map((task) => task.executionJobReadinessTaskId)
            .filter(Boolean);
        const readinessTasks = await ExecutionJobReadinessTask.find({
            _id: { $in: readinessTaskIds },
            isActive: true,
        }).lean();
        const readinessMap = new Map(readinessTasks.map((task) => [String(task._id), task]));

        const readinessJobIds = readinessInboxTasks
            .map((task) => task.executionJobId)
            .filter(Boolean);
        const readinessJobs = await ExecutionJob.find({
            _id: { $in: readinessJobIds },
            status: { $ne: "CANCELLED" },
        }).lean();
        const readinessJobMap = new Map(readinessJobs.map((job) => [String(job._id), job]));

        const readinessVisitTasks = readinessInboxTasks
            .map((task) =>
                mapExecutionReadinessInboxTask(
                    task,
                    readinessMap.get(String(task.executionJobReadinessTaskId)),
                    readinessJobMap.get(String(task.executionJobId))
                )
            )
            .filter(Boolean);

        // Existing post-team execution-duty assignments remain available separately.
        const executionAssignments = await ExecutionJobAssignment.find({
            supervisorId,
            status: { $ne: "CANCELLED" },
        }).sort({ updatedAt: -1 }).lean();

        const executionJobIds = executionAssignments.map((item) => item.executionJobId);
        const executionJobs = await ExecutionJob.find({
            _id: { $in: executionJobIds },
            status: { $ne: "CANCELLED" },
        }).lean();
        const executionJobMap = new Map(executionJobs.map((job) => [String(job._id), job]));
        const executionTasks = executionAssignments
            .map((assignment) => {
                const job = executionJobMap.get(String(assignment.executionJobId));
                return job ? mapExecutionJobForSupervisor(job, assignment) : null;
            })
            .filter(Boolean);

        const data = [...workOrderTasks, ...readinessVisitTasks, ...executionTasks].sort(
            (a, b) =>
                new Date(b.assignedAt || b.createdAt || 0) -
                new Date(a.assignedAt || a.createdAt || 0)
        );

        return res.json({ success: true, data });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch supervisor tasks");
    }
}

/**
 * SUPERVISOR APP
 * GET /api/supervisor/tasks/:taskId
 */
export async function getMySupervisorTaskDetails(req, res) {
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

        if (task?.taskSource === "EXECUTION_JOB_READINESS") {
            const [readinessTask, job] = await Promise.all([
                ExecutionJobReadinessTask.findOne({
                    _id: task.executionJobReadinessTaskId,
                    supervisorId,
                    isActive: true,
                }).lean(),
                ExecutionJob.findById(task.executionJobId).lean(),
            ]);

            if (!readinessTask) {
                return res.status(404).json({
                    success: false,
                    message: "Execution readiness task not found",
                });
            }

            return res.json({
                success: true,
                data: mapExecutionReadinessInboxTask(task, readinessTask, job),
            });
        }

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found",
            });
        }

        const workOrder = await WorkOrder.findById(task.workOrderId).lean();

        if (!workOrder) {
            return res.status(404).json({
                success: false,
                message: "Linked work order not found",
            });
        }

        const materialTemplate = await getMaterialTemplateForWorkOrder(workOrder);

        return res.json({
            success: true,
            data: mapTaskForApp(task, workOrder, materialTemplate),
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch supervisor task");
    }
}

/**
 * SUPERVISOR APP
 * PATCH /api/supervisor/tasks/:taskId/accept
 */
export async function acceptSupervisorTask(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        const task = await SupervisorTask.findOne({
            _id: taskId,
            supervisorId,
            isActive: true,
        });

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found",
            });
        }

        task.status = "ACCEPTED";
        task.acceptedAt = new Date();
        await task.save();

        await WorkOrder.findByIdAndUpdate(task.workOrderId, {
            "assignment.assignmentStatus": "ACCEPTED",
            status: "SUPERVISOR_VERIFICATION_IN_PROGRESS",
        });

        return res.json({
            success: true,
            message: "Task accepted",
            data: task,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to accept task");
    }
}

/**
 * SUPERVISOR APP
 * PATCH /api/supervisor/tasks/:taskId/visit-confirm
 */
export async function confirmSupervisorVisit(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        const task = await SupervisorTask.findOne({
            _id: taskId,
            supervisorId,
            isActive: true,
        });

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found",
            });
        }

        task.status = "VISIT_CONFIRMED";
        task.visitConfirmedAt = new Date();
        await task.save();

        return res.json({
            success: true,
            message: "Visit confirmed",
            data: task,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to confirm visit");
    }
}

export async function startSupervisorVerification(req, res) {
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
        });

        if (!task) {
            return res.status(404).json({
                success: false,
                message: "Supervisor task not found",
            });
        }

        const now = new Date();

        task.status = "ACCEPTED";
        task.activeStep = "route";
        task.acceptedAt = task.acceptedAt || now;
        task.startedAt = task.startedAt || now;
        await task.save();

        await WorkOrder.findByIdAndUpdate(task.workOrderId, {
            $set: {
                status: "SUPERVISOR_VERIFICATION_IN_PROGRESS",
                "assignment.status": "ACCEPTED",
                "assignment.startedAt": now,
            },
        });

        await WorkOrderVerificationTask.findOneAndUpdate(
            {
                workOrderId: task.workOrderId,
                assignedSupervisorId: supervisorId,
                taskType: "WORK_ORDER_VERIFICATION",
            },
            {
                $set: {
                    status: "IN_PROGRESS",
                    activeStep: "route",
                    "timing.startedAt": now,
                },
            },
            { new: true }
        );

        const io = req.app.get("io");

        emitSupervisorVerificationStarted({
            io,
            workOrderId: String(task.workOrderId),
            task,
        });

        return res.json({
            success: true,
            message: "Verification started",
            data: task,
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to start verification");
    }
}

export async function updateSupervisorLiveLocation(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { taskId } = req.params;

        const latitude = Number(req.body.latitude);
        const longitude = Number(req.body.longitude);
        const accuracy = Number(req.body.accuracy || 0);
        const heading = Number(req.body.heading || 0);
        const speed = Number(req.body.speed || 0);
        const distanceMeters = Number(req.body.distanceMeters || 0);

        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
            return res.status(400).json({
                success: false,
                message: "Valid latitude and longitude are required",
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
                message: "Supervisor task not found",
            });
        }

        const location = {
            latitude,
            longitude,
            accuracy: Number.isFinite(accuracy) ? accuracy : 0,
            heading: Number.isFinite(heading) ? heading : 0,
            speed: Number.isFinite(speed) ? speed : 0,
            distanceMeters: Number.isFinite(distanceMeters) ? distanceMeters : 0,
            recordedAt: new Date(),
        };

        task.liveLocation = location;
        task.activeStep = task.activeStep || "route";

        if (["ASSIGNED", "ACCEPTED"].includes(task.status)) {
            task.status = "ACCEPTED";
        }

        await task.save();

        await WorkOrderVerificationTask.findOneAndUpdate(
            {
                workOrderId: task.workOrderId,
                assignedSupervisorId: supervisorId,
                taskType: "WORK_ORDER_VERIFICATION",
            },
            {
                $set: {
                    liveLocation: location,
                    activeStep: "route",
                    status: "IN_PROGRESS",
                },
            }
        );

        const io = req.app.get("io");

        emitSupervisorLocationUpdated({
            io,
            workOrderId: String(task.workOrderId),
            taskId: String(task._id),
            supervisorId: String(supervisorId),
            location,
        });

        return res.json({
            success: true,
            message: "Location updated",
            data: {
                taskId: task._id,
                workOrderId: task.workOrderId,
                location,
            },
        });
    } catch (error) {
        return sendControllerError(res, error, "Unable to update supervisor location");
    }
}


export async function getMyExecutionJobDetails(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { jobId } = req.params;
        if (!supervisorId) return res.status(401).json({ success: false, message: "Supervisor authentication required" });
        const assignment = await ExecutionJobAssignment.findOne({ executionJobId: jobId, supervisorId, status: { $ne: "CANCELLED" } }).lean();
        if (!assignment) return res.status(404).json({ success: false, message: "Execution Job assignment not found" });
        const job = await ExecutionJob.findById(jobId).lean();
        if (!job) return res.status(404).json({ success: false, message: "Execution Job not found" });
        return res.json({ success: true, data: mapExecutionJobForSupervisor(job, assignment) });
    } catch (error) {
        return sendControllerError(res, error, "Unable to fetch Execution Job");
    }
}

export async function acceptMyExecutionJob(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        const { jobId } = req.params;
        const assignment = await ExecutionJobAssignment.findOne({ executionJobId: jobId, supervisorId, status: { $ne: "CANCELLED" } });
        if (!assignment) return res.status(404).json({ success: false, message: "Execution Job assignment not found" });
        if (assignment.status !== "TEAM_ASSIGNED") {
            return res.status(409).json({
                success: false,
                code: "TEAM_NOT_COMPLETE",
                message: "The complete worker team must accept before the supervisor can accept this Job",
            });
        }
        const job = await ExecutionJob.findById(jobId);
        if (!job) return res.status(404).json({ success: false, message: "Execution Job not found" });
        const now = new Date();
        assignment.supervisorAssignment = {
            ...(assignment.supervisorAssignment?.toObject?.() || assignment.supervisorAssignment || {}),
            status: "ACCEPTED",
            acceptedAt: assignment.supervisorAssignment?.acceptedAt || now,
        };
        await assignment.save();
        if (["TEAM_ASSIGNED", "READINESS_PENDING"].includes(job.status)) {
            job.status = "READINESS_PENDING";
            job.statusReason = "SUPERVISOR_ACCEPTED_READINESS_PENDING";
            job.readiness.status = "PENDING";
            job.readiness.acceptedAt = job.readiness.acceptedAt || now;
            job.readiness.updatedAt = now;
            job.readiness.updatedBy = supervisorId;
            await job.save();
        }
        return res.json({ success: true, message: "Execution Job accepted", data: mapExecutionJobForSupervisor(job.toObject(), assignment.toObject()) });
    } catch (error) {
        return sendControllerError(res, error, "Unable to accept Execution Job");
    }
}

const EXECUTION_JOB_BLOCKER_CODES = new Set([
    "MATERIAL_UNAVAILABLE", "PREVIOUS_WORK_INCOMPLETE", "DRAWING_PENDING",
    "SITE_NOT_ACCESSIBLE", "POWER_UNAVAILABLE", "WATER_UNAVAILABLE",
    "TOOLS_UNAVAILABLE", "SAFETY_ISSUE", "CLIENT_HOLD", "WEATHER", "OTHER",
]);
const DELAY_RESPONSIBILITIES = new Set([
    "WORKER", "SITE", "CLIENT", "MATERIAL", "MANAGEMENT", "WEATHER", "MIXED", "NOT_DETERMINED",
]);

async function getAssignedExecutionJob(jobId, supervisorId) {
    const assignment = await ExecutionJobAssignment.findOne({ executionJobId: jobId, supervisorId, status: { $ne: "CANCELLED" } });
    if (!assignment) {
        const error = new Error("Execution Job assignment not found");
        error.statusCode = 404;
        throw error;
    }
    const job = await ExecutionJob.findById(jobId);
    if (!job) {
        const error = new Error("Execution Job not found");
        error.statusCode = 404;
        throw error;
    }
    return { job, assignment };
}

export async function markExecutionJobReached(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        if (!supervisorId) return res.status(401).json({ success: false, message: "Supervisor authentication required" });
        const { job, assignment } = await getAssignedExecutionJob(req.params.jobId, supervisorId);
        const latitude = Number(req.body?.latitude);
        const longitude = Number(req.body?.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
            return res.status(400).json({ success: false, message: "Valid latitude and longitude are required" });
        }
        job.readiness.reachedAt = new Date();
        job.readiness.reachedLocation = {
            latitude, longitude,
            accuracy: Number(req.body?.accuracy) || null,
            distanceMeters: Number(req.body?.distanceMeters) || null,
        };
        job.readiness.updatedAt = new Date();
        job.readiness.updatedBy = supervisorId;
        if (job.status !== "BLOCKED") job.status = "READINESS_PENDING";
        await job.save();
        return res.json({ success: true, message: "Site reached", data: mapExecutionJobForSupervisor(job.toObject(), assignment.toObject()) });
    } catch (error) { return sendControllerError(res, error, "Unable to mark site reached"); }
}

export async function updateExecutionJobReadiness(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        if (!supervisorId) return res.status(401).json({ success: false, message: "Supervisor authentication required" });
        const { job, assignment } = await getAssignedExecutionJob(req.params.jobId, supervisorId);
        const checklist = req.body?.checklist || {};
        for (const key of ["previousWorkReady", "materialsReady", "toolsReady", "drawingsReady", "safetyReady"]) {
            if (typeof checklist[key] === "boolean") job.readiness.checklist[key] = checklist[key];
        }
        if (Array.isArray(req.body?.siteProofs)) job.readiness.siteProofs = req.body.siteProofs.slice(0, 20);
        if (typeof req.body?.note === "string") job.readiness.note = req.body.note.trim();
        job.readiness.updatedAt = new Date();
        job.readiness.updatedBy = supervisorId;
        await job.save();
        return res.json({ success: true, message: "Readiness updated", data: mapExecutionJobForSupervisor(job.toObject(), assignment.toObject()) });
    } catch (error) { return sendControllerError(res, error, "Unable to update readiness"); }
}

export async function blockExecutionJob(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        if (!supervisorId) return res.status(401).json({ success: false, message: "Supervisor authentication required" });
        const { job, assignment } = await getAssignedExecutionJob(req.params.jobId, supervisorId);
        const blockerCode = String(req.body?.blockerCode || "").toUpperCase();
        const responsibility = String(req.body?.responsibility || "NOT_DETERMINED").toUpperCase();
        if (!EXECUTION_JOB_BLOCKER_CODES.has(blockerCode)) return res.status(400).json({ success: false, message: "Valid blockerCode is required" });
        if (!DELAY_RESPONSIBILITIES.has(responsibility)) return res.status(400).json({ success: false, message: "Valid blocker responsibility is required" });
        job.readiness.status = "BLOCKED";
        job.readiness.feasibility = { decision: "BLOCKED", note: String(req.body?.note || "").trim(), decidedAt: new Date(), decidedBy: supervisorId };
        job.readiness.blockerCode = blockerCode;
        job.readiness.blockerResponsibility = responsibility;
        job.readiness.note = String(req.body?.note || "").trim();
        job.readiness.updatedAt = new Date();
        job.readiness.updatedBy = supervisorId;
        job.status = "BLOCKED";
        await job.save();
        return res.json({ success: true, message: "Job blocked", data: mapExecutionJobForSupervisor(job.toObject(), assignment.toObject()) });
    } catch (error) { return sendControllerError(res, error, "Unable to block Job"); }
}

export async function releaseExecutionJob(req, res) {
    try {
        const supervisorId = getSupervisorId(req);
        if (!supervisorId) {
            return res.status(401).json({
                success: false,
                message: "Supervisor authentication required",
            });
        }

        const { job, assignment } = await getAssignedExecutionJob(
            req.params.jobId,
            supervisorId
        );

        const checklist = job.readiness?.checklist || {};
        const missing = [
            "previousWorkReady",
            "materialsReady",
            "toolsReady",
            "drawingsReady",
            "safetyReady",
        ].filter((key) => checklist[key] !== true);

        if (!job.readiness?.reachedAt) {
            return res.status(409).json({
                success: false,
                code: "SITE_REACH_REQUIRED",
                message: "Mark site reached before submitting readiness",
            });
        }

        if (missing.length) {
            return res.status(409).json({
                success: false,
                code: "READINESS_CHECKLIST_INCOMPLETE",
                message: "Complete all readiness checks before submitting",
                missing,
            });
        }

        if (assignment.supervisorAssignment?.status !== "ACCEPTED") {
            return res.status(409).json({
                success: false,
                code: "SUPERVISOR_ACCEPTANCE_REQUIRED",
                message: "Accept this Job before submitting readiness",
            });
        }

        const now = new Date();
        job.readiness.status = "READY";
        job.readiness.feasibility = {
            decision: "FEASIBLE",
            note: String(req.body?.note || job.readiness.note || "").trim(),
            decidedAt: now,
            decidedBy: supervisorId,
        };
        job.readiness.blockerCode = "";
        job.readiness.blockerResponsibility = "";
        job.readiness.releasedAt = now;
        job.readiness.releasedBy = supervisorId;
        job.readiness.updatedAt = now;
        job.readiness.updatedBy = supervisorId;
        job.status = "READY_FOR_WORKER_MATCHING";
        job.statusReason = "SITE_READINESS_COMPLETED";
        job.workerMatching = {
            ...(job.workerMatching?.toObject?.() || job.workerMatching || {}),
            status: "READY",
            triggerSource: "SITE_READINESS_READY",
            readinessTriggeredAt:
                job.workerMatching?.readinessTriggeredAt || now,
            lastAttemptAt: now,
            lastError: "",
        };
        await job.save();

        const automation = await ensureWorkerPoolAfterReadiness({
            executionJobId: job._id,
            supervisorId,
        });

        const refreshedJob = await ExecutionJob.findById(job._id);
        const refreshedAssignment = await ExecutionJobAssignment.findOne({
            executionJobId: job._id,
        });

        return res.json({
            success: true,
            message: "Readiness submitted and worker matching started",
            data: mapExecutionJobForSupervisor(
                refreshedJob.toObject(),
                refreshedAssignment.toObject()
            ),
            automation: {
                attendanceLocationId:
                    automation?.attendanceSetup?.location?._id ||
                    automation?.attendanceSetup?.job?.attendanceSetup
                        ?.attendanceLocationId ||
                    refreshedJob?.attendanceSetup?.attendanceLocationId ||
                    null,
                attendanceSetupStatus:
                    refreshedJob?.attendanceSetup?.status || "",
                poolId:
                    automation?.pool?._id ||
                    refreshedJob?.workerMatching?.poolId ||
                    null,
                poolStatus: automation?.pool?.status || "",
                offersCreated: Number(automation?.offersCreated || 0),
                matchingSummary: automation?.matchingSummary || [],
            },
        });
    } catch (error) {
        return sendControllerError(
            res,
            error,
            "Unable to submit readiness and start worker matching"
        );
    }
}
