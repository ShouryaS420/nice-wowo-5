import mongoose from "mongoose";
import SupervisorDailyReport from "../../models/operations/SupervisorDailyReport.js";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import ExecutionSupervisorAssignment from "../../models/operations/ExecutionSupervisorAssignment.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import {
    OPS_STAFF_ROLES,
    applySupervisorReportScope,
    assertCanAccessSupervisorReport,
    assertRole,
} from "./operationRbac.service.js";

function objectIdOrNull(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function toStringId(value) {
    if (!value) return null;
    return String(value?._id || value);
}

function pickWorkerName(worker = {}) {
    return (
        worker.workerSnapshot?.fullName ||
        worker.workerSnapshot?.name ||
        worker.workerName ||
        worker.name ||
        "Worker"
    );
}

function normalizePhoto(photo = {}) {
    return {
        url: photo.url || photo.uri || photo.selfieUrl || "",
        caption: photo.caption || "",
        capturedAt: photo.capturedAt ? new Date(photo.capturedAt) : new Date(),
        lat: Number.isFinite(Number(photo.lat)) ? Number(photo.lat) : null,
        lng: Number.isFinite(Number(photo.lng)) ? Number(photo.lng) : null,
        accuracyM: Number.isFinite(Number(photo.accuracyM)) ? Number(photo.accuracyM) : null,
    };
}

function buildWorkerSnapshotFromTaskWorker(worker = {}, job = null) {
    return {
        workerJobId: worker.workerJobId || job?._id,
        workerId: worker.workerId || job?.workerId || null,
        name: pickWorkerName(worker),
        mobile: worker.workerSnapshot?.mobile || worker.mobile || "",
        roleName: worker.roleName || job?.roleName || job?.roleKey || "Worker",
        tradeKey: worker.tradeKey || job?.tradeKey || job?.roleKey || "",
        checkInAt: job?.checkInAt || job?.startedAt || null,
        checkOutAt: job?.checkOutAt || job?.endedAt || null,
        status: job?.status || worker.status || "",
    };
}

async function getWorkerJobsForTask(task) {
    const ids = (task?.workers || []).map((worker) => objectIdOrNull(worker.workerJobId)).filter(Boolean);
    if (!ids.length) return new Map();

    const jobs = await WorkerJob.find({ _id: { $in: ids } }).lean();
    return new Map(jobs.map((job) => [String(job._id), job]));
}

function countCheckedIn(workers = []) {
    return workers.filter((worker) => ["CHECKED_IN", "WORK_STARTED"].includes(String(worker.status || "").toUpperCase())).length;
}

function countCheckedOut(workers = []) {
    return workers.filter((worker) => ["CHECKED_OUT", "DAY_COMPLETED", "WORK_COMPLETED", "COMPLETED"].includes(String(worker.status || "").toUpperCase())).length;
}

function deriveReportStatus(report) {
    if (report?.evening?.status === "SUBMITTED") return "DAY_COMPLETED";
    if (report?.morning?.status === "SUBMITTED") return "EVENING_PENDING";
    if (report?.readiness?.status === "SITE_READY") return "MORNING_PENDING";
    if (report?.readiness?.status === "SITE_NOT_READY") return "SITE_NOT_READY";
    if (report?.readiness?.status === "ISSUE_REPORTED") return "ATTENTION_REQUIRED";
    return "PENDING_SITE_READINESS";
}

async function assertCanPrepareSupervisorReport(task, staffContext = null) {
    if (!staffContext?.staffObjectId || staffContext.isPrivileged) return;

    assertRole(
        staffContext,
        [OPS_STAFF_ROLES.SITE_SUPERVISOR, OPS_STAFF_ROLES.SITE_ENGINEER],
        "Only the assigned execution supervisor can prepare this daily report."
    );

    const assignment = await ExecutionSupervisorAssignment.findOne({
        workOrderId: task.workOrderId,
        isActive: true,
        status: { $ne: "CANCELLED" },
        "assignedSupervisor.staffId": staffContext.staffObjectId,
    }).lean();

    if (!assignment) {
        const err = new Error("You are not assigned as execution supervisor for this work order.");
        err.statusCode = 403;
        throw err;
    }
}

async function assertSupervisorReportMutationAllowed(report, actor = {}) {
    const staffContext = actor?.staffContext || null;
    if (!staffContext?.staffObjectId || staffContext.isPrivileged) return;

    assertRole(
        staffContext,
        [OPS_STAFF_ROLES.SITE_SUPERVISOR, OPS_STAFF_ROLES.SITE_ENGINEER],
        "Only the assigned execution supervisor can update this daily report."
    );

    await assertCanAccessSupervisorReport(report, staffContext);
}

async function mapReport(report) {
    if (!report) return null;
    const plain = typeof report.toObject === "function" ? report.toObject() : report;
    return {
        ...plain,
        _id: String(plain._id),
        workOrderId: toStringId(plain.workOrderId),
        poolId: toStringId(plain.poolId),
        readinessTaskId: toStringId(plain.readinessTaskId),
        stationGroupId: toStringId(plain.stationGroupId),
        dispatchPlanId: toStringId(plain.dispatchPlanId),
    };
}

export async function ensureSupervisorDailyReportForTask(readinessTaskId, options = {}) {
    const taskId = objectIdOrNull(readinessTaskId);
    if (!taskId) {
        const err = new Error("Invalid readiness task id.");
        err.statusCode = 400;
        throw err;
    }

    const task = await LabourReadinessTask.findById(taskId).lean();
    if (!task) {
        const err = new Error("Readiness task not found.");
        err.statusCode = 404;
        throw err;
    }

    await assertCanPrepareSupervisorReport(task, options.staffContext || options.supervisor?.staffContext);

    const jobMap = await getWorkerJobsForTask(task);
    const workers = (task.workers || []).map((worker) =>
        buildWorkerSnapshotFromTaskWorker(worker, jobMap.get(String(worker.workerJobId)))
    );

    let supervisor = options.supervisor || {};
    if (!supervisor.staffId && !supervisor._id) {
        const executionAssignment = await ExecutionSupervisorAssignment.findOne({
            workOrderId: task.workOrderId,
            isActive: true,
            status: { $ne: "CANCELLED" },
        })
            .sort({ createdAt: -1 })
            .lean();

        if (executionAssignment?.assignedSupervisor?.staffId) {
            supervisor = {
                staffId: executionAssignment.assignedSupervisor.staffId,
                name: executionAssignment.assignedSupervisor.name,
                mobile: executionAssignment.assignedSupervisor.mobile,
                role: executionAssignment.assignedSupervisor.role,
            };
        }
    }

    const supervisorStaffId = supervisor.staffId || supervisor._id || null;
    const supervisorSet = supervisorStaffId
        ? {
            "supervisor.staffId": supervisorStaffId,
            "supervisor.name": supervisor.name || supervisor.fullName || "",
            "supervisor.mobile": supervisor.mobile || "",
            "supervisor.role": supervisor.role || "SITE_SUPERVISOR",
        }
        : {};

    const report = await SupervisorDailyReport.findOneAndUpdate(
        {
            workOrderId: task.workOrderId,
            readinessTaskId: task._id,
            executionDateKey: task.executionDateKey || "",
            isActive: true,
        },
        {
            $setOnInsert: {
                workOrderId: task.workOrderId,
                poolId: task.poolId || null,
                readinessTaskId: task._id,
                stationGroupId: task.stationGroupId || null,
                dispatchPlanId: task.dispatchPlanId || null,
                executionDateKey: task.executionDateKey || "",
                shiftKey: task.shiftKey || "",
                siteSnapshot: task.siteSnapshot || {},
                supervisor: {
                    staffId: supervisor.staffId || supervisor._id || null,
                    name: supervisor.name || supervisor.fullName || "",
                    mobile: supervisor.mobile || "",
                    role: supervisor.role || "SITE_SUPERVISOR",
                },
                workers,
                status: "PENDING_SITE_READINESS",
            },
            $set: {
                workers,
                ...supervisorSet,
                "meta.lastCalculatedAt": new Date(),
            },
        },
        { new: true, upsert: true }
    );

    return mapReport(report);
}

export async function listSupervisorDailyReports(params = {}) {
    const query = { isActive: true };

    if (params.workOrderId && objectIdOrNull(params.workOrderId)) query.workOrderId = objectIdOrNull(params.workOrderId);
    if (params.poolId && objectIdOrNull(params.poolId)) query.poolId = objectIdOrNull(params.poolId);
    if (params.readinessTaskId && objectIdOrNull(params.readinessTaskId)) query.readinessTaskId = objectIdOrNull(params.readinessTaskId);
    if (params.status) query.status = String(params.status).toUpperCase();

    applySupervisorReportScope(query, params.staffContext);

    const reports = await SupervisorDailyReport.find(query)
        .sort({ executionDateKey: 1, createdAt: -1 })
        .limit(Number(params.limit) || 50)
        .lean();

    return reports.map((report) => ({
        ...report,
        _id: String(report._id),
        workOrderId: toStringId(report.workOrderId),
        poolId: toStringId(report.poolId),
        readinessTaskId: toStringId(report.readinessTaskId),
    }));
}

export async function submitSiteReadinessReport(reportId, payload = {}, actor = {}) {
    const id = objectIdOrNull(reportId);
    if (!id) {
        const err = new Error("Invalid report id.");
        err.statusCode = 400;
        throw err;
    }

    const checklist = payload.checklist || {};
    const allReady = Boolean(
        checklist.materialReady &&
        checklist.workAreaReady &&
        checklist.accessClear &&
        checklist.safetyClear
    );
    const nextReadinessStatus = allReady ? "SITE_READY" : "ISSUE_REPORTED";

    const report = await SupervisorDailyReport.findById(id);
    if (!report) {
        const err = new Error("Supervisor report not found.");
        err.statusCode = 404;
        throw err;
    }

    await assertSupervisorReportMutationAllowed(report, actor);

    report.readiness.status = payload.status || nextReadinessStatus;
    report.readiness.checklist = {
        materialReady: Boolean(checklist.materialReady),
        workAreaReady: Boolean(checklist.workAreaReady),
        accessClear: Boolean(checklist.accessClear),
        safetyClear: Boolean(checklist.safetyClear),
    };
    report.readiness.remark = payload.remark || "";
    report.readiness.photos = (payload.photos || []).map(normalizePhoto).filter((photo) => photo.url);
    report.readiness.submittedAt = new Date();
    report.status = report.readiness.status === "SITE_READY" ? "SITE_READY" : "ATTENTION_REQUIRED";
    report.clientTimeline.siteReadyVisible = report.readiness.status === "SITE_READY";
    report.supervisor.staffId = report.supervisor.staffId || actor.staffId || actor._id || null;
    report.supervisor.name = report.supervisor.name || actor.name || actor.fullName || "";
    report.supervisor.mobile = report.supervisor.mobile || actor.mobile || "";
    report.supervisor.role = report.supervisor.role || actor.role || "SITE_SUPERVISOR";

    await report.save();
    await ExecutionSupervisorAssignment.updateOne(
        { workOrderId: report.workOrderId, isActive: true, status: { $nin: ["DAY_COMPLETED", "CANCELLED"] } },
        { $set: { status: report.readiness.status === "SITE_READY" ? "SITE_READY" : "ATTENTION_REQUIRED", "meta.lastCalculatedAt": new Date() } }
    ).catch(() => null);
    return mapReport(report);
}

export async function submitMorningBriefingReport(reportId, payload = {}, actor = {}) {
    const id = objectIdOrNull(reportId);
    if (!id) {
        const err = new Error("Invalid report id.");
        err.statusCode = 400;
        throw err;
    }

    const report = await SupervisorDailyReport.findById(id);
    if (!report) {
        const err = new Error("Supervisor report not found.");
        err.statusCode = 404;
        throw err;
    }

    await assertSupervisorReportMutationAllowed(report, actor);

    const jobMap = await getWorkerJobsForTask({ workers: report.workers || [] });
    const workers = (report.workers || []).map((worker) => buildWorkerSnapshotFromTaskWorker(worker, jobMap.get(String(worker.workerJobId))));

    report.workers = workers;
    report.morning.status = "SUBMITTED";
    report.morning.briefingRemark = payload.briefingRemark || payload.remark || "";
    report.morning.safetyRemark = payload.safetyRemark || "";
    report.morning.workerCount = workers.length;
    report.morning.checkedInCount = countCheckedIn(workers);
    report.morning.photos = (payload.photos || []).map(normalizePhoto).filter((photo) => photo.url);
    report.morning.submittedAt = new Date();
    report.status = "MORNING_SUBMITTED";
    report.clientTimeline.workStartedVisible = true;
    report.supervisor.staffId = report.supervisor.staffId || actor.staffId || actor._id || null;

    await report.save();
    await ExecutionSupervisorAssignment.updateOne(
        { workOrderId: report.workOrderId, isActive: true, status: { $nin: ["DAY_COMPLETED", "CANCELLED"] } },
        { $set: { status: "MORNING_BRIEFED", "meta.lastCalculatedAt": new Date() } }
    ).catch(() => null);
    return mapReport(report);
}

export async function submitEveningReport(reportId, payload = {}, actor = {}) {
    const id = objectIdOrNull(reportId);
    if (!id) {
        const err = new Error("Invalid report id.");
        err.statusCode = 400;
        throw err;
    }

    const report = await SupervisorDailyReport.findById(id);
    if (!report) {
        const err = new Error("Supervisor report not found.");
        err.statusCode = 404;
        throw err;
    }

    await assertSupervisorReportMutationAllowed(report, actor);

    const jobMap = await getWorkerJobsForTask({ workers: report.workers || [] });
    const workers = (report.workers || []).map((worker) => buildWorkerSnapshotFromTaskWorker(worker, jobMap.get(String(worker.workerJobId))));
    const now = new Date();

    report.workers = workers;
    report.evening.status = "SUBMITTED";
    report.evening.workCompletedRemark = payload.workCompletedRemark || payload.remark || "";
    report.evening.issueRemark = payload.issueRemark || "";
    report.evening.tomorrowRequirement = payload.tomorrowRequirement || "";
    report.evening.workerCount = workers.length;
    report.evening.checkedOutCount = countCheckedOut(workers);
    report.evening.photos = (payload.photos || []).map(normalizePhoto).filter((photo) => photo.url);
    report.evening.submittedAt = now;
    report.status = "DAY_COMPLETED";
    report.clientTimeline.dayCompletedVisible = true;
    report.supervisor.staffId = report.supervisor.staffId || actor.staffId || actor._id || null;

    await WorkerJob.updateMany(
        { _id: { $in: workers.map((worker) => objectIdOrNull(worker.workerJobId)).filter(Boolean) }, status: { $in: ["CHECKED_OUT", "WORK_COMPLETED", "COMPLETED"] } },
        {
            $set: {
                "opsMovement.currentStage": "DAY_COMPLETED",
                "opsMovement.dayCompletedAt": now,
                "opsMovement.eveningReportId": report._id,
                "opsMovement.updatedAt": now,
            },
        }
    ).catch(() => null);

    await report.save();
    await ExecutionSupervisorAssignment.updateOne(
        { workOrderId: report.workOrderId, isActive: true, status: { $ne: "CANCELLED" } },
        { $set: { status: "DAY_COMPLETED", "meta.lastCalculatedAt": now } }
    ).catch(() => null);
    return mapReport(report);
}

export async function refreshSupervisorDailyReport(reportId, actor = {}) {
    const id = objectIdOrNull(reportId);
    if (!id) {
        const err = new Error("Invalid report id.");
        err.statusCode = 400;
        throw err;
    }

    const report = await SupervisorDailyReport.findById(id);
    if (!report) {
        const err = new Error("Supervisor report not found.");
        err.statusCode = 404;
        throw err;
    }

    await assertSupervisorReportMutationAllowed(report, actor);

    const jobMap = await getWorkerJobsForTask({ workers: report.workers || [] });
    report.workers = (report.workers || []).map((worker) => buildWorkerSnapshotFromTaskWorker(worker, jobMap.get(String(worker.workerJobId))));
    report.morning.workerCount = report.workers.length;
    report.morning.checkedInCount = countCheckedIn(report.workers);
    report.evening.workerCount = report.workers.length;
    report.evening.checkedOutCount = countCheckedOut(report.workers);
    report.status = deriveReportStatus(report);
    report.meta.lastCalculatedAt = new Date();
    await report.save();

    return mapReport(report);
}


export async function ensureSupervisorDailyReportsForExecutionSupervisor(assignmentId) {
    const id = objectIdOrNull(assignmentId);
    if (!id) {
        const err = new Error("Invalid execution supervisor assignment id.");
        err.statusCode = 400;
        throw err;
    }

    const assignment = await ExecutionSupervisorAssignment.findById(id).lean();
    if (!assignment || !assignment.isActive) {
        const err = new Error("Execution supervisor assignment not found.");
        err.statusCode = 404;
        throw err;
    }

    const tasks = await LabourReadinessTask.find({
        workOrderId: assignment.workOrderId,
        isActive: true,
    })
        .sort({ createdAt: 1 })
        .lean();

    const reports = [];
    for (const task of tasks) {
        const report = await ensureSupervisorDailyReportForTask(task._id, {
            supervisor: {
                staffId: assignment.assignedSupervisor?.staffId || null,
                name: assignment.assignedSupervisor?.name || "",
                mobile: assignment.assignedSupervisor?.mobile || "",
                role: assignment.assignedSupervisor?.role || "SITE_SUPERVISOR",
            },
        });
        if (report?._id) reports.push(report);
    }

    return { success: true, count: reports.length, reports };
}
