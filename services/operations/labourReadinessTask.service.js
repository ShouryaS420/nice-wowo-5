import mongoose from "mongoose";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import ExecutionDispatchPlan from "../../models/operations/ExecutionDispatchPlan.js";
import ExecutionStationGroup from "../../models/operations/ExecutionStationGroup.js";
import OperationExecutionPlan from "../../models/operations/OperationExecutionPlan.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import TransportTrip from "../../models/operations/TransportTrip.js";
import ExecutionSupervisorAssignment from "../../models/operations/ExecutionSupervisorAssignment.js";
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

function toWorkerReadiness(worker = {}) {
    return {
        workerJobId: worker.workerJobId,
        workerId: worker.workerId,
        participationId: worker.participationId || null,
        workerSnapshot: {
            fullName: cleanText(worker.workerSnapshot?.fullName),
            mobile: cleanText(worker.workerSnapshot?.mobile),
            role: cleanText(worker.workerSnapshot?.role),
            skillCategory: cleanText(worker.workerSnapshot?.skillCategory),
        },
        roleKey: cleanText(worker.roleKey),
        roleName: cleanText(worker.roleName),
        tradeKey: cleanText(worker.tradeKey),
        crewRole: cleanText(worker.crewRole || "WORKER"),
        roomId: worker.roomId || null,
        roomCode: cleanText(worker.roomCode),
        bedId: worker.bedId || null,
        bedCode: cleanText(worker.bedCode),
        storageUnitId: worker.storageUnitId || null,
        storageCode: cleanText(worker.storageCode),
        status: "PENDING",
        note: "",
        readyAt: null,
        lateAt: null,
        missingAt: null,
        verifiedAt: null,
        leftStationAt: null,
        boardingVerifiedAt: null,
        droppedAt: null,
        siteVerifiedAt: null,
        lastUpdatedBy: null,
    };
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
        boardedCount: 0,
        inTransitCount: 0,
        droppedCount: 0,
    };

    for (const worker of workers) {
        const status = String(worker.status || "PENDING").toUpperCase();
        if (status === "PENDING") summary.pendingCount += 1;
        if (status === "READY_AT_STATION") summary.readyCount += 1;
        if (status === "VERIFIED_AT_STATION") summary.verifiedCount += 1;
        if (status === "LATE") summary.lateCount += 1;
        if (status === "MISSING") summary.missingCount += 1;
        if (status === "LEFT_STATION") summary.leftStationCount += 1;
        if (status === "BOARDED_VEHICLE") summary.boardedCount += 1;
        if (status === "IN_TRANSIT") summary.inTransitCount += 1;
        if (status === "DROPPED_AT_SITE") summary.droppedCount += 1;
    }

    return summary;
}

function calculateTaskStatus(task, workers) {
    const summary = calculateSummary(workers);
    if (task.dispatchMode === "ATTENTION_REQUIRED") return "ATTENTION_REQUIRED";
    if (summary.droppedCount > 0) return "DROPPED_AT_SITE";
    if (summary.inTransitCount > 0) return "IN_TRANSIT";
    if (summary.leftStationCount > 0) return "DISPATCH_STARTED";
    if (summary.boardedCount > 0) return "BOARDING_STARTED";
    if (summary.missingCount > 0) return "MISSING_WORKERS";
    if (summary.totalWorkers > 0 && summary.pendingCount === 0 && summary.lateCount === 0) return "READY_TO_LEAVE";
    if (summary.readyCount > 0 || summary.verifiedCount > 0 || summary.lateCount > 0) return "PARTIAL_READY";
    return "PENDING";
}

function mergeExistingWorkerReadiness(nextWorkers = [], existingWorkers = []) {
    const byWorkerJobId = new Map();

    for (const worker of existingWorkers || []) {
        const key = String(worker.workerJobId || "");
        if (key) byWorkerJobId.set(key, worker);
    }

    return nextWorkers.map((worker) => {
        const previous = byWorkerJobId.get(String(worker.workerJobId || ""));
        if (!previous) return worker;

        return {
            ...worker,
            status: previous.status || worker.status,
            note: previous.note || worker.note || "",
            readyAt: previous.readyAt || worker.readyAt || null,
            lateAt: previous.lateAt || worker.lateAt || null,
            missingAt: previous.missingAt || worker.missingAt || null,
            verifiedAt: previous.verifiedAt || worker.verifiedAt || null,
            leftStationAt: previous.leftStationAt || worker.leftStationAt || null,
            boardingVerifiedAt: previous.boardingVerifiedAt || worker.boardingVerifiedAt || null,
            droppedAt: previous.droppedAt || worker.droppedAt || null,
            siteVerifiedAt: previous.siteVerifiedAt || worker.siteVerifiedAt || null,
            lastUpdatedBy: previous.lastUpdatedBy || worker.lastUpdatedBy || null,
        };
    });
}

async function loadGroupAndPlan(dispatchPlan) {
    const group = await ExecutionStationGroup.findById(dispatchPlan.stationGroupId).lean();
    if (!group) {
        const err = new Error("Execution station group not found for dispatch plan.");
        err.statusCode = 404;
        throw err;
    }
    return group;
}

async function syncWorkerJobsForReadinessTask(task, dispatchPlan, group) {
    const workerJobIds = (task.workers || []).map((worker) => asObjectId(worker.workerJobId)).filter(Boolean);
    if (!workerJobIds.length) return;

    const now = new Date();
    await WorkerJob.updateMany(
        {
            _id: { $in: workerJobIds },
            isActive: true,
            $or: [
                { "opsMovement.currentStage": { $exists: false } },
                { "opsMovement.currentStage": null },
                { "opsMovement.currentStage": "" },
                { "opsMovement.currentStage": "READY_PENDING" },
            ],
        },
        {
            $set: {
                "opsMovement.dispatchMode": task.dispatchMode,
                "opsMovement.currentStage": "READY_PENDING",
                "opsMovement.stationId": task.stationId || null,
                "opsMovement.stationGroupId": task.stationGroupId || null,
                "opsMovement.dispatchPlanId": task.dispatchPlanId || null,
                "opsMovement.readinessTaskId": task._id,
                "opsMovement.routePlanId": task.routePlanId || null,
                "opsMovement.routeCode": task.routeCode || "",
                "opsMovement.routeStopNo": task.routeStopNo || null,
                "opsMovement.batchKey": task.batchKey || "MORNING",
                "opsMovement.updatedAt": now,
                "ui.canMarkReached": false,
                "ui.canCheckIn": false,
                "ui.nextStep": {
                    type: task.dispatchMode === "TRANSPORT" ? "STATION_PASS" : "STATION_PASS",
                    label: "Show Station Pass at Warkr Station",
                    lockedUntil: "STATION_VERIFY",
                },
            },
            $setOnInsert: {},
        }
    ).catch(() => null);
}

async function ensureTransportTripsAndSupervisorReports({ plan, result, source }) {
    const payload = { transportTrips: null, supervisorReports: null };

    try {
        const { createTransportTrips } = await import("./transportDispatch.service.js");
        payload.transportTrips = await createTransportTrips({
            workOrderId: plan.workOrderId,
            poolId: plan.poolId,
            executionPlanId: plan._id,
            source: `labour-readiness:${source}`,
        });
    } catch (error) {
        result.summary.warnings = [...new Set([...(result.summary?.warnings || []), `Transport trip creation failed: ${error.message}`])];
    }

    try {
        const assignment = await ExecutionSupervisorAssignment.findOne({
            workOrderId: plan.workOrderId,
            isActive: true,
            status: { $ne: "CANCELLED" },
        }).sort({ createdAt: -1 });

        if (assignment?._id) {
            const { ensureSupervisorDailyReportsForExecutionSupervisor } = await import("./supervisorDailyReport.service.js");
            payload.supervisorReports = await ensureSupervisorDailyReportsForExecutionSupervisor(assignment._id);
        }
    } catch (error) {
        result.summary.warnings = [...new Set([...(result.summary?.warnings || []), `Supervisor report creation failed: ${error.message}`])];
    }

    return payload;
}

async function upsertLabourReadinessTaskForDispatchPlan(dispatchPlan, { source = "manual" } = {}) {
    const group = await loadGroupAndPlan(dispatchPlan);
    const existingTask = await LabourReadinessTask.findOne({
        stationGroupId: group._id,
        dispatchPlanId: dispatchPlan._id,
        isActive: true,
    }).lean();
    const workers = mergeExistingWorkerReadiness(
        (group.groupedWorkers || []).map(toWorkerReadiness),
        existingTask?.workers || []
    );
    const warnings = [...(dispatchPlan.meta?.warnings || []), ...(group.meta?.warnings || [])].filter(Boolean);

    if (!group.assignedLabourIncharge?.staffId) {
        warnings.push("No labour incharge assigned to this station group.");
    }
    if (!group.assignedStationManager?.staffId) {
        warnings.push("No station manager assigned to this station group.");
    }
    if (!workers.length) {
        warnings.push("No selected workers found for labour readiness task.");
    }

    const status = warnings.length || dispatchPlan.dispatchMode === "ATTENTION_REQUIRED" ? "ATTENTION_REQUIRED" : "PENDING";
    const summary = calculateSummary(workers);

    const task = await LabourReadinessTask.findOneAndUpdate(
        {
            stationGroupId: group._id,
            dispatchPlanId: dispatchPlan._id,
            isActive: true,
        },
        {
            $set: {
                executionPlanId: dispatchPlan.executionPlanId || null,
                routePlanId: dispatchPlan.routePlanId || null,
                routeCode: dispatchPlan.routeCode || "",
                routeStopNo: dispatchPlan.routeStopNo || null,
                batchKey: dispatchPlan.batchKey || "MORNING",
                stationGroupId: group._id,
                dispatchPlanId: dispatchPlan._id,
                workOrderId: group.workOrderId,
                poolId: group.poolId || null,
                stationId: group.stationId || null,
                stationKey: group.stationKey || "UNASSIGNED",
                stationName: group.stationName || "Unassigned station",
                assignedStationManager: group.assignedStationManager || {},
                assignedLabourIncharge: group.assignedLabourIncharge || {},
                assignedVehicle: dispatchPlan.assignedVehicle || {},
                stationSnapshot: dispatchPlan.stationSnapshot || group.stationSnapshot || {},
                siteSnapshot: dispatchPlan.siteSnapshot || group.siteSnapshot || {},
                dispatchMode: dispatchPlan.dispatchMode,
                transportRequired: Boolean(dispatchPlan.transportRequired),
                schedule: {
                    shiftStartAt: dispatchPlan.schedule?.shiftStartAt || group.shiftStartAt || null,
                    shiftEndAt: dispatchPlan.schedule?.shiftEndAt || group.shiftEndAt || null,
                    targetReadyAt: dispatchPlan.schedule?.targetReadyAt || null,
                    targetLeaveAt: dispatchPlan.schedule?.targetLeaveAt || null,
                    targetPickupAt: dispatchPlan.schedule?.targetPickupAt || null,
                    targetArrivalAt: dispatchPlan.schedule?.targetArrivalAt || null,
                },
                workers,
                summary,
                status,
                "meta.source": `OPS5_LABOUR_READINESS:${source}`,
                "meta.warnings": [...new Set(warnings)],
                "meta.lastCalculatedAt": new Date(),
                isActive: true,
            },
            $setOnInsert: {
                startedAt: null,
                readyMarkedAt: null,
                dispatchStartedAt: null,
            },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    await syncWorkerJobsForReadinessTask(task, dispatchPlan, group);

    return task;
}

export async function createLabourReadinessTasksForDispatchPlans({ workOrderId, poolId = null, executionPlanId = null, source = "manual" } = {}) {
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);
    const executionPlanObjectId = asObjectId(executionPlanId);

    if (!workOrderObjectId && !executionPlanObjectId) {
        const err = new Error("workOrderId or executionPlanId is required.");
        err.statusCode = 400;
        throw err;
    }

    const query = { isActive: true };
    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;
    if (executionPlanObjectId) query.executionPlanId = executionPlanObjectId;

    const dispatchPlans = await ExecutionDispatchPlan.find(query).sort({ stationName: 1 });

    const tasks = [];
    const summary = {
        checked: dispatchPlans.length,
        createdOrUpdated: 0,
        walkingCount: 0,
        transportCount: 0,
        attentionRequiredCount: 0,
        totalWorkers: 0,
        warnings: [],
    };

    for (const dispatchPlan of dispatchPlans) {
        const task = await upsertLabourReadinessTaskForDispatchPlan(dispatchPlan, { source });
        tasks.push(task);
        summary.createdOrUpdated += 1;
        summary.totalWorkers += Number(task.summary?.totalWorkers || 0);
        if (task.dispatchMode === "WALKING") summary.walkingCount += 1;
        if (task.dispatchMode === "TRANSPORT") summary.transportCount += 1;
        if (task.status === "ATTENTION_REQUIRED") summary.attentionRequiredCount += 1;
        summary.warnings.push(...(task.meta?.warnings || []));
    }

    summary.warnings = [...new Set(summary.warnings.filter(Boolean))];

    return {
        success: true,
        count: tasks.length,
        summary,
        tasks,
    };
}

export async function createLabourReadinessTasksForExecutionPlan({ planId, source = "execution-plan" } = {}) {
    const plan = await OperationExecutionPlan.findById(planId);
    if (!plan || !plan.isActive) {
        return { success: false, ready: false, reason: "Execution plan not found" };
    }

    const result = await createLabourReadinessTasksForDispatchPlans({
        workOrderId: plan.workOrderId,
        poolId: plan.poolId,
        executionPlanId: plan._id,
        source,
    });

    const downstream = await ensureTransportTripsAndSupervisorReports({ plan, result, source });

    plan.labourReadiness = {
        taskCount: Number(result.summary?.createdOrUpdated || 0),
        walkingCount: Number(result.summary?.walkingCount || 0),
        transportCount: Number(result.summary?.transportCount || 0),
        attentionRequiredCount: Number(result.summary?.attentionRequiredCount || 0),
        totalWorkers: Number(result.summary?.totalWorkers || 0),
        warnings: result.summary?.warnings || [],
        plannedAt: new Date(),
    };
    plan.status = result.summary?.attentionRequiredCount > 0 ? "ATTENTION_REQUIRED" : "LABOUR_READINESS_READY";
    plan.nextRetryAt = null;
    plan.meta.lastError = "";
    await plan.save();

    return {
        success: true,
        ready: result.summary?.attentionRequiredCount === 0,
        planStatus: plan.status,
        labourReadiness: result,
        transportTrips: downstream.transportTrips,
        supervisorReports: downstream.supervisorReports,
    };
}

export async function getLabourReadinessTasks({ workOrderId, poolId, stationId, labourInchargeId, status, dispatchMode, staffContext = null } = {}) {
    const query = { isActive: true };
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);
    const stationObjectId = asObjectId(stationId);
    const labourObjectId = asObjectId(labourInchargeId);

    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;
    if (stationObjectId) query.stationId = stationObjectId;
    if (labourObjectId) query["assignedLabourIncharge.staffId"] = labourObjectId;
    if (status) query.status = String(status).toUpperCase();
    if (dispatchMode) query.dispatchMode = String(dispatchMode).toUpperCase();
    if (staffContext) applyReadinessTaskScope(query, staffContext);

    const tasks = await LabourReadinessTask.find(query).sort({ "schedule.targetReadyAt": 1, createdAt: -1 }).lean();
    const taskIds = tasks.map((task) => task._id).filter(Boolean);
    const trips = taskIds.length
        ? await TransportTrip.find({ readinessTaskId: { $in: taskIds }, isActive: true }).lean()
        : [];
    const tripByTaskId = new Map(trips.map((trip) => [String(trip.readinessTaskId), trip]));
    const enrichedTasks = tasks.map((task) => {
        const trip = tripByTaskId.get(String(task._id));
        if (!trip) return task;

        return {
            ...task,
            transportTrip: {
                _id: trip._id,
                id: trip._id,
                status: trip.status,
                assignedDriver: trip.assignedDriver || {},
                assignedVehicle: trip.assignedVehicle || {},
                driverReachedStationAt: trip.driverReachedStationAt || null,
                pickupStartedAt: trip.pickupStartedAt || null,
                tripStartedAt: trip.tripStartedAt || null,
                droppedAt: trip.droppedAt || null,
                driverReturnedAt: trip.driverReturnedAt || null,
                summary: trip.summary || {},
                schedule: trip.schedule || {},
                meta: trip.meta || {},
            },
            assignedDriver: trip.assignedDriver || {},
            assignedVehicle: trip.assignedVehicle || {},
        };
    });

    return {
        success: true,
        count: enrichedTasks.length,
        tasks: enrichedTasks,
    };
}

function statusToStationGroupStatus(status) {
    switch (status) {
        case "READY_AT_STATION":
            return "READY_AT_STATION";
        case "VERIFIED_AT_STATION":
            return "VERIFIED_AT_STATION";
        case "MISSING":
            return "MISSING";
        case "LATE":
            return "LATE";
        case "LEFT_STATION":
            return "LEFT_STATION";
        default:
            return "READY_PENDING";
    }
}

export async function updateLabourReadinessWorkerStatus({ taskId, workerJobId, status, note = "", actorStaffId = null, staffContext = null } = {}) {
    const taskObjectId = asObjectId(taskId);
    const workerJobObjectId = asObjectId(workerJobId);
    const nextStatus = String(status || "").toUpperCase();

    if (!taskObjectId || !workerJobObjectId) {
        const err = new Error("taskId and workerJobId are required.");
        err.statusCode = 400;
        throw err;
    }

    const allowed = ["PENDING", "READY_AT_STATION", "LATE", "MISSING", "VERIFIED_AT_STATION", "BOARDING_PENDING", "LEFT_STATION"];
    if (!allowed.includes(nextStatus)) {
        const err = new Error("Invalid readiness worker status.");
        err.statusCode = 400;
        throw err;
    }

    const task = await LabourReadinessTask.findOne({ _id: taskObjectId, isActive: true });
    if (!task) {
        const err = new Error("Labour readiness task not found.");
        err.statusCode = 404;
        throw err;
    }

    if (staffContext) {
        assertRole(staffContext, [OPS_STAFF_ROLES.LABOUR_INCHARGE, OPS_STAFF_ROLES.WORKER_STATION_MANAGER], "Only the assigned Labour Incharge or Station Manager can update worker readiness.");
        await assertCanAccessReadinessTask(task, staffContext);
    }

    const worker = task.workers.find((item) => String(item.workerJobId) === String(workerJobObjectId));
    if (!worker) {
        const err = new Error("Worker is not part of this readiness task.");
        err.statusCode = 404;
        throw err;
    }

    const now = new Date();
    worker.status = nextStatus;
    worker.note = cleanText(note);
    worker.lastUpdatedBy = asObjectId(actorStaffId);
    if (nextStatus === "READY_AT_STATION") worker.readyAt = now;
    if (nextStatus === "LATE") worker.lateAt = now;
    if (nextStatus === "MISSING") worker.missingAt = now;
    if (nextStatus === "VERIFIED_AT_STATION") worker.verifiedAt = now;
    if (nextStatus === "LEFT_STATION") worker.leftStationAt = now;

    task.summary = calculateSummary(task.workers);
    task.status = calculateTaskStatus(task, task.workers);
    if (!task.startedAt) task.startedAt = now;
    if (["READY_AT_STATION", "VERIFIED_AT_STATION"].includes(nextStatus)) task.readyMarkedAt = task.readyMarkedAt || now;

    await task.save();

    await ExecutionStationGroup.updateOne(
        { _id: task.stationGroupId, "groupedWorkers.workerJobId": workerJobObjectId },
        {
            $set: {
                "groupedWorkers.$.stationDispatchStatus": statusToStationGroupStatus(nextStatus),
            },
        }
    );

    return {
        success: true,
        task: task.toObject ? task.toObject() : task,
    };
}

export async function startLabourReadinessDispatch({ taskId, actorStaffId = null, note = "", staffContext = null } = {}) {
    const taskObjectId = asObjectId(taskId);
    if (!taskObjectId) {
        const err = new Error("taskId is required.");
        err.statusCode = 400;
        throw err;
    }

    const task = await LabourReadinessTask.findOne({ _id: taskObjectId, isActive: true });
    if (!task) {
        const err = new Error("Labour readiness task not found.");
        err.statusCode = 404;
        throw err;
    }

    if (staffContext) {
        assertRole(staffContext, [OPS_STAFF_ROLES.LABOUR_INCHARGE], "Only the assigned Labour Incharge can release labour from station.");
        await assertCanAccessReadinessTask(task, staffContext);
    }

    if (task.status === "ATTENTION_REQUIRED") {
        const err = new Error("This readiness task needs attention before dispatch can start.");
        err.statusCode = 400;
        throw err;
    }

    const now = new Date();
    const actorObjectId = asObjectId(actorStaffId);
    const mode = String(task.dispatchMode || "").toUpperCase();

    if (mode === "TRANSPORT") {
        const activeWorkers = task.workers.filter((worker) => !["MISSING", "CANCELLED"].includes(String(worker.status || "").toUpperCase()));
        const notBoarded = activeWorkers.filter((worker) => String(worker.status || "").toUpperCase() !== "BOARDED_VEHICLE");

        if (!activeWorkers.length) {
            const err = new Error("No active workers are available for transport dispatch.");
            err.statusCode = 400;
            throw err;
        }

        if (notBoarded.length) {
            const err = new Error("All active transport workers must be boarding-scanned by Labour Incharge before labour can leave station.");
            err.statusCode = 400;
            err.details = { pendingBoardingCount: notBoarded.length };
            throw err;
        }

        task.status = "DISPATCH_STARTED";
        task.dispatchStartedAt = task.dispatchStartedAt || now;
        task.summary = calculateSummary(task.workers);
        task.meta.lastCalculatedAt = now;
        await task.save();

        const trip = await TransportTrip.findOne(task.routePlanId
            ? { routePlanId: task.routePlanId, isRouteTrip: true, isActive: true }
            : { readinessTaskId: task._id, isActive: true });
        if (trip) {
            const relatedTasks = task.routePlanId
                ? await LabourReadinessTask.find({ routePlanId: task.routePlanId, isActive: true, dispatchMode: "TRANSPORT" }).select("status")
                : [task];
            const pendingReleaseCount = relatedTasks.filter((item) => String(item.status || "").toUpperCase() !== "DISPATCH_STARTED").length;
            const tripWorkers = Array.isArray(trip.workers) ? trip.workers : [];
            const activeTripWorkers = tripWorkers.filter((worker) => !["MISSING", "CANCELLED"].includes(String(worker.status || "").toUpperCase()));
            const pendingBoardingCount = activeTripWorkers.filter((worker) => String(worker.status || "").toUpperCase() !== "BOARDED_VEHICLE").length;

            trip.status = pendingReleaseCount === 0 && pendingBoardingCount === 0 ? "READY_TO_START" : "PARTIAL_BOARDED";
            trip.pickupStartedAt = trip.pickupStartedAt || now;
            trip.summary = trip.summary || {};
            await trip.save();

            await WorkerJob.updateMany(
                { _id: { $in: activeWorkers.map((worker) => worker.workerJobId) }, isActive: true },
                {
                    $set: {
                        "opsMovement.currentStage": "BOARDING_COMPLETED",
                        "opsMovement.transportTripId": trip._id,
                        "opsMovement.routePlanId": task.routePlanId || null,
                        "opsMovement.routeCode": task.routeCode || "",
                        "opsMovement.routeStopNo": task.routeStopNo || null,
                        "opsMovement.labourLeftStationAt": now,
                        "opsMovement.updatedAt": now,
                        "ui.nextStep": {
                            type: "DRIVER_START_TRIP",
                            label: pendingReleaseCount === 0 ? "Wait for driver to start trip" : "Wait for all route stops to complete boarding",
                            lockedUntil: "IN_TRANSIT",
                        },
                    },
                }
            ).catch(() => null);
        }

        return {
            success: true,
            message: task.routePlanId ? "Route stop labour release marked. Driver can start after every stop is boarded and released." : "Labour release marked. Driver can start the trip now.",
            task: task.toObject ? task.toObject() : task,
            trip: trip?.toObject ? trip.toObject() : trip || null,
        };
    }

    const eligible = task.workers.filter((worker) => ["READY_AT_STATION", "VERIFIED_AT_STATION"].includes(String(worker.status || "").toUpperCase()));
    if (!eligible.length) {
        const err = new Error("No station-verified workers available to start walking dispatch.");
        err.statusCode = 400;
        throw err;
    }

    for (const worker of eligible) {
        worker.status = "LEFT_STATION";
        worker.leftStationAt = now;
        worker.lastUpdatedBy = actorObjectId;
        if (note) worker.note = cleanText(note);
    }

    task.status = "DISPATCH_STARTED";
    task.dispatchStartedAt = now;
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
        { _id: { $in: workerJobIds }, isActive: true },
        {
            $set: {
                "opsMovement.dispatchMode": "WALKING",
                "opsMovement.currentStage": "LEFT_STATION",
                "opsMovement.labourLeftStationAt": now,
                "opsMovement.updatedAt": now,
                "ui.nextStep": {
                    type: "SITE_PASS",
                    label: "Show Site Pass to Supervisor after reaching site",
                    lockedUntil: "SUPERVISOR_SITE_VERIFY",
                },
            },
        }
    ).catch(() => null);

    return {
        success: true,
        message: "Walking dispatch started.",
        task: task.toObject ? task.toObject() : task,
    };
}
