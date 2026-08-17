import mongoose from "mongoose";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import ExecutionStationGroup from "../../models/operations/ExecutionStationGroup.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import {
    applyReadinessTaskScope,
    assertCanAccessReadinessTask,
    assertRole,
    OPS_STAFF_ROLES,
} from "./operationRbac.service.js";

function asObjectId(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function cleanText(value) {
    return String(value || "").trim();
}

function calculateSummary(workers = []) {
    const summary = {
        totalWorkers: workers.length,
        pendingCount: 0,
        readyCount: 0,
        verifiedCount: 0,
        lateCount: 0,
        missingCount: 0,
        leftStationCount: 0,
    };

    for (const worker of workers) {
        if (worker.status === "PENDING") summary.pendingCount += 1;
        if (worker.status === "READY_AT_STATION") summary.readyCount += 1;
        if (worker.status === "VERIFIED_AT_STATION") summary.verifiedCount += 1;
        if (worker.status === "LATE") summary.lateCount += 1;
        if (worker.status === "MISSING") summary.missingCount += 1;
        if (worker.status === "LEFT_STATION") summary.leftStationCount += 1;
    }

    return summary;
}

function calculateTaskStatus(task) {
    const summary = calculateSummary(task.workers || []);
    if (task.dispatchMode === "ATTENTION_REQUIRED") return "ATTENTION_REQUIRED";
    if (summary.leftStationCount > 0) return "DISPATCH_STARTED";
    if (summary.missingCount > 0) return "MISSING_WORKERS";
    if (summary.verifiedCount > 0 || summary.readyCount > 0 || summary.lateCount > 0) return "PARTIAL_READY";
    return "PENDING";
}

function ensureWalkingTask(task) {
    if (!task) {
        const err = new Error("Walking dispatch task not found.");
        err.statusCode = 404;
        throw err;
    }

    if (task.dispatchMode !== "WALKING") {
        const err = new Error("This task is not a walking dispatch task.");
        err.statusCode = 400;
        err.details = { dispatchMode: task.dispatchMode };
        throw err;
    }

    if (task.status === "ATTENTION_REQUIRED") {
        const err = new Error("This dispatch needs attention before workers can leave station.");
        err.statusCode = 400;
        throw err;
    }
}

export async function getWalkingDispatchTasks({ workOrderId, poolId, stationId, labourInchargeId, status, staffContext = null } = {}) {
    const query = {
        isActive: true,
        dispatchMode: "WALKING",
    };

    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);
    const stationObjectId = asObjectId(stationId);
    const labourObjectId = asObjectId(labourInchargeId);

    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;
    if (stationObjectId) query.stationId = stationObjectId;
    if (labourObjectId) query["assignedLabourIncharge.staffId"] = labourObjectId;
    if (status) query.status = String(status).toUpperCase();
    if (staffContext) applyReadinessTaskScope(query, staffContext);

    const tasks = await LabourReadinessTask.find(query)
        .sort({ "schedule.targetLeaveAt": 1, createdAt: -1 })
        .lean();

    return {
        success: true,
        count: tasks.length,
        tasks,
    };
}

export async function markWalkingWorkerLeftStation({ taskId, workerJobId, actorStaffId = null, note = "", staffContext = null } = {}) {
    const taskObjectId = asObjectId(taskId);
    const workerJobObjectId = asObjectId(workerJobId);

    if (!taskObjectId || !workerJobObjectId) {
        const err = new Error("taskId and workerJobId are required.");
        err.statusCode = 400;
        throw err;
    }

    const task = await LabourReadinessTask.findOne({ _id: taskObjectId, isActive: true });
    ensureWalkingTask(task);
    if (staffContext) {
        assertRole(staffContext, [OPS_STAFF_ROLES.LABOUR_INCHARGE, OPS_STAFF_ROLES.WORKER_STATION_MANAGER], "Only the assigned Labour Incharge or Station Manager can mark walking dispatch.");
        await assertCanAccessReadinessTask(task, staffContext);
    }

    const worker = task.workers.find((item) => String(item.workerJobId) === String(workerJobObjectId));
    if (!worker) {
        const err = new Error("Worker is not part of this walking dispatch task.");
        err.statusCode = 404;
        throw err;
    }

    if (!["VERIFIED_AT_STATION", "READY_AT_STATION", "BOARDING_PENDING", "LEFT_STATION"].includes(worker.status)) {
        const err = new Error("Worker must be verified at station before walking dispatch.");
        err.statusCode = 400;
        err.details = { currentStatus: worker.status };
        throw err;
    }

    const now = new Date();
    worker.status = "LEFT_STATION";
    worker.leftStationAt = now;
    worker.lastUpdatedBy = asObjectId(actorStaffId);
    if (note) worker.note = cleanText(note);

    task.dispatchStartedAt = task.dispatchStartedAt || now;
    task.status = "DISPATCH_STARTED";
    task.summary = calculateSummary(task.workers);
    await task.save();

    await ExecutionStationGroup.updateOne(
        { _id: task.stationGroupId, "groupedWorkers.workerJobId": workerJobObjectId },
        {
            $set: {
                "groupedWorkers.$.stationDispatchStatus": "LEFT_STATION",
            },
        }
    );

    await WorkerJob.updateOne(
        { _id: workerJobObjectId },
        {
            $set: {
                "opsMovement.dispatchMode": "WALKING",
                "opsMovement.currentStage": "LEFT_STATION",
                "opsMovement.leftStationAt": now,
                "opsMovement.lastScanStage": "STATION_VERIFY",
                "opsMovement.updatedAt": now,
            },
        }
    ).catch(() => null);

    return {
        success: true,
        message: "Worker marked left station for walking dispatch.",
        task: task.toObject ? task.toObject() : task,
    };
}

export async function startWalkingDispatch({ taskId, actorStaffId = null, note = "", staffContext = null } = {}) {
    const taskObjectId = asObjectId(taskId);
    if (!taskObjectId) {
        const err = new Error("taskId is required.");
        err.statusCode = 400;
        throw err;
    }

    const task = await LabourReadinessTask.findOne({ _id: taskObjectId, isActive: true });
    ensureWalkingTask(task);
    if (staffContext) {
        assertRole(staffContext, [OPS_STAFF_ROLES.LABOUR_INCHARGE, OPS_STAFF_ROLES.WORKER_STATION_MANAGER], "Only the assigned Labour Incharge or Station Manager can start walking dispatch.");
        await assertCanAccessReadinessTask(task, staffContext);
    }

    const eligible = task.workers.filter((worker) =>
        ["VERIFIED_AT_STATION", "READY_AT_STATION", "BOARDING_PENDING"].includes(worker.status)
    );

    if (!eligible.length) {
        const err = new Error("No verified workers available for walking dispatch.");
        err.statusCode = 400;
        throw err;
    }

    const now = new Date();
    const actorObjectId = asObjectId(actorStaffId);

    for (const worker of eligible) {
        worker.status = "LEFT_STATION";
        worker.leftStationAt = now;
        worker.lastUpdatedBy = actorObjectId;
        if (note) worker.note = cleanText(note);
    }

    task.status = "DISPATCH_STARTED";
    task.dispatchStartedAt = task.dispatchStartedAt || now;
    task.summary = calculateSummary(task.workers);
    await task.save();

    const workerJobIds = eligible.map((worker) => worker.workerJobId);

    await ExecutionStationGroup.updateOne(
        { _id: task.stationGroupId },
        {
            $set: {
                "groupedWorkers.$[w].stationDispatchStatus": "LEFT_STATION",
            },
        },
        {
            arrayFilters: [{ "w.workerJobId": { $in: workerJobIds } }],
        }
    );

    await WorkerJob.updateMany(
        { _id: { $in: workerJobIds } },
        {
            $set: {
                "opsMovement.dispatchMode": "WALKING",
                "opsMovement.currentStage": "LEFT_STATION",
                "opsMovement.leftStationAt": now,
                "opsMovement.lastScanStage": "STATION_VERIFY",
                "opsMovement.updatedAt": now,
            },
        }
    ).catch(() => null);

    return {
        success: true,
        message: "Walking dispatch started.",
        dispatchedCount: eligible.length,
        task: task.toObject ? task.toObject() : task,
    };
}
