import mongoose from "mongoose";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import ExecutionStationGroup from "../../models/operations/ExecutionStationGroup.js";
import ExecutionSupervisorAssignment from "../../models/operations/ExecutionSupervisorAssignment.js";
import TransportTrip from "../../models/operations/TransportTrip.js";
import { updateTransportTripAfterSupervisorSiteScan } from "./transportDispatch.service.js";

const SITE_READY_STAGES = [
    "LEFT_STATION",
    "DROPPED_AT_SITE",
    "SITE_VERIFIED_BY_SUPERVISOR",
    "CHECKED_IN",
    "WORK_STARTED",
];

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

function normalizeStatus(value) {
    return String(value || "PENDING").trim().toUpperCase();
}

function deriveSupervisorStatus({ readinessWorker, workerJob }) {
    const movementStage = normalizeStatus(workerJob?.opsMovement?.currentStage);
    const jobStatus = normalizeStatus(workerJob?.status);
    const readinessStatus = normalizeStatus(readinessWorker?.status);

    if (["CHECKED_IN", "WORK_STARTED"].includes(jobStatus)) return "CHECKED_IN";
    if (movementStage === "SITE_VERIFIED_BY_SUPERVISOR") return "SITE_VERIFIED_BY_SUPERVISOR";
    if (readinessStatus === "SITE_VERIFIED_BY_SUPERVISOR") return "SITE_VERIFIED_BY_SUPERVISOR";
    if (movementStage === "DROPPED_AT_SITE" || readinessStatus === "DROPPED_AT_SITE") return "READY_FOR_SITE_SCAN";
    if (movementStage === "LEFT_STATION" || readinessStatus === "LEFT_STATION") return "READY_FOR_SITE_SCAN";
    if (movementStage === "IN_TRANSIT" || readinessStatus === "IN_TRANSIT") return "ON_THE_WAY";
    if (movementStage === "BOARDED_VEHICLE" || readinessStatus === "BOARDED_VEHICLE") return "ON_THE_WAY";
    if (movementStage === "VERIFIED_AT_STATION" || readinessStatus === "VERIFIED_AT_STATION") return "WAITING_DISPATCH";
    return "NOT_READY";
}

function mapWorker({ task, worker, workerJob, tripWorker = null, trip = null }) {
    const status = deriveSupervisorStatus({ readinessWorker: worker, workerJob });
    const canScan = ["READY_FOR_SITE_SCAN", "SITE_VERIFIED_BY_SUPERVISOR"].includes(status);

    return {
        workerJobId: toStringId(worker.workerJobId),
        workerId: toStringId(worker.workerId),
        workOrderId: toStringId(task.workOrderId),
        poolId: toStringId(task.poolId),
        stationId: toStringId(task.stationId),
        stationName: task.stationSnapshot?.name || task.stationName || "Warkr Station",
        dispatchMode: task.dispatchMode || workerJob?.opsMovement?.dispatchMode || "WALKING",
        routePlanId: toStringId(task.routePlanId || trip?.routePlanId || workerJob?.opsMovement?.routePlanId),
        routeCode: task.routeCode || trip?.routeCode || workerJob?.opsMovement?.routeCode || "",
        routeStopNo: task.routeStopNo || tripWorker?.stopNo || workerJob?.opsMovement?.routeStopNo || null,
        batchKey: task.batchKey || workerJob?.opsMovement?.batchKey || "",
        dispatchPlanId: toStringId(task.dispatchPlanId || tripWorker?.dispatchPlanId || workerJob?.opsMovement?.dispatchPlanId),
        readinessTaskId: toStringId(task._id),
        transportTripId: toStringId(trip?._id || workerJob?.opsMovement?.transportTripId),
        assignedVehicle: trip?.assignedVehicle || task.assignedVehicle || workerJob?.opsMovement?.assignedVehicle || {},
        assignedDriver: trip?.assignedDriver || task.assignedDriver || workerJob?.opsMovement?.assignedDriver || {},
        stopStatus: tripWorker?.status || "",
        droppedAt: tripWorker?.droppedAt || worker.droppedAt || workerJob?.opsMovement?.droppedAtSiteAt || null,
        name: pickWorkerName(worker),
        mobile: worker.workerSnapshot?.mobile || worker.mobile || "",
        roleName: worker.roleName || worker.tradeKey || workerJob?.roleName || workerJob?.roleKey || "Worker",
        tradeKey: worker.tradeKey || workerJob?.tradeKey || workerJob?.roleKey || "",
        roomCode: worker.roomCode || "",
        bedCode: worker.bedCode || "",
        readinessStatus: worker.status || "PENDING",
        workerJobStatus: workerJob?.status || "ASSIGNED",
        supervisorStatus: status,
        canScan,
        siteVerifiedAt: workerJob?.opsMovement?.supervisorSiteVerifiedAt || worker.siteVerifiedAt || null,
        checkInUnlocked: Boolean(workerJob?.ui?.canMarkReached),
        lastScanStage: workerJob?.opsMovement?.lastScanStage || "",
    };
}

async function getWorkerJobMap(workerJobIds = []) {
    const ids = workerJobIds.map(objectIdOrNull).filter(Boolean);
    if (!ids.length) return new Map();

    const jobs = await WorkerJob.find({ _id: { $in: ids } }).lean();
    return new Map(jobs.map((job) => [String(job._id), job]));
}

async function getTransportTripMap(workerJobIds = []) {
    const ids = workerJobIds.map(objectIdOrNull).filter(Boolean);
    const map = new Map();
    if (!ids.length) return map;

    const trips = await TransportTrip.find({
        isActive: true,
        "workers.workerJobId": { $in: ids },
    }).lean().catch(() => []);

    for (const trip of trips) {
        for (const worker of trip.workers || []) {
            if (!worker.workerJobId) continue;
            map.set(String(worker.workerJobId), { trip, worker });
        }
    }

    return map;
}

export async function listSupervisorSiteVerificationTasks(params = {}) {
    const query = { isActive: true };

    if (params.workOrderId && objectIdOrNull(params.workOrderId)) {
        query.workOrderId = objectIdOrNull(params.workOrderId);
    }

    if (params.poolId && objectIdOrNull(params.poolId)) {
        query.poolId = objectIdOrNull(params.poolId);
    }

    if (params.stationId && objectIdOrNull(params.stationId)) {
        query.stationId = objectIdOrNull(params.stationId);
    }

    const staffContext = params.staffContext || null;
    if (staffContext?.staffObjectId && !staffContext.isPrivileged) {
        if (staffContext.isStationManager) {
            query["assignedStationManager.staffId"] = staffContext.staffObjectId;
        } else if (staffContext.isLabourIncharge) {
            query["assignedLabourIncharge.staffId"] = staffContext.staffObjectId;
        } else if (staffContext.isSupervisor) {
            const assignments = await ExecutionSupervisorAssignment.find({
                "assignedSupervisor.staffId": staffContext.staffObjectId,
                isActive: true,
                status: { $nin: ["CANCELLED"] },
            }).select("workOrderId").lean();
            const workOrderIds = assignments.map((item) => item.workOrderId).filter(Boolean);
            query.workOrderId = workOrderIds.length ? { $in: workOrderIds } : { $exists: false };
        } else {
            query._id = { $exists: false };
        }
    }

    const tasks = await LabourReadinessTask.find(query)
        .sort({ executionDateKey: 1, targetLeaveAt: 1, createdAt: -1 })
        .limit(Number(params.limit) || 50)
        .lean();

    const allWorkerJobIds = tasks.flatMap((task) => (task.workers || []).map((worker) => worker.workerJobId));
    const [jobMap, tripMap] = await Promise.all([
        getWorkerJobMap(allWorkerJobIds),
        getTransportTripMap(allWorkerJobIds),
    ]);

    return tasks.map((task) => {
        const workers = (task.workers || [])
            .map((worker) => {
                const tripInfo = tripMap.get(String(worker.workerJobId)) || {};
                return mapWorker({
                    task,
                    worker,
                    workerJob: jobMap.get(String(worker.workerJobId)),
                    trip: tripInfo.trip || null,
                    tripWorker: tripInfo.worker || null,
                });
            })
            .filter((worker) => {
                if (params.onlyReady === "true") {
                    return ["READY_FOR_SITE_SCAN", "SITE_VERIFIED_BY_SUPERVISOR", "CHECKED_IN"].includes(worker.supervisorStatus);
                }
                return true;
            });

        const summary = workers.reduce(
            (acc, worker) => {
                acc.totalWorkers += 1;
                if (worker.supervisorStatus === "READY_FOR_SITE_SCAN") acc.readyForSiteScan += 1;
                if (worker.supervisorStatus === "SITE_VERIFIED_BY_SUPERVISOR") acc.siteVerified += 1;
                if (worker.supervisorStatus === "CHECKED_IN") acc.checkedIn += 1;
                if (worker.supervisorStatus === "ON_THE_WAY") acc.onTheWay += 1;
                if (worker.supervisorStatus === "NOT_READY") acc.notReady += 1;
                return acc;
            },
            {
                totalWorkers: 0,
                readyForSiteScan: 0,
                siteVerified: 0,
                checkedIn: 0,
                onTheWay: 0,
                notReady: 0,
            }
        );

        return {
            _id: String(task._id),
            workOrderId: toStringId(task.workOrderId),
            poolId: toStringId(task.poolId),
            stationGroupId: toStringId(task.stationGroupId),
            stationId: toStringId(task.stationId),
            stationName: task.stationSnapshot?.name || task.stationName || "Warkr Station",
            dispatchMode: task.dispatchMode,
            routePlanId: toStringId(task.routePlanId),
            routeCode: task.routeCode || "",
            routeStopNo: task.routeStopNo || null,
            batchKey: task.batchKey || "",
            assignedVehicle: task.assignedVehicle || {},
            executionDateKey: task.executionDateKey || "",
            shiftKey: task.shiftKey || "",
            siteSnapshot: task.siteSnapshot || {},
            status: task.status,
            summary,
            workers,
        };
    });
}

export async function getSupervisorSiteVerificationWorker(workerJobId) {
    const jobId = objectIdOrNull(workerJobId);
    if (!jobId) {
        const err = new Error("Invalid WorkerJob id.");
        err.statusCode = 400;
        throw err;
    }

    const job = await WorkerJob.findById(jobId).lean();
    if (!job) {
        const err = new Error("WorkerJob not found.");
        err.statusCode = 404;
        throw err;
    }

    const task = await LabourReadinessTask.findOne({
        isActive: true,
        "workers.workerJobId": jobId,
    }).lean();

    if (!task) {
        return {
            workerJobId: String(job._id),
            workerId: toStringId(job.workerId),
            workerJobStatus: job.status,
            supervisorStatus: deriveSupervisorStatus({ readinessWorker: null, workerJob: job }),
            canScan: SITE_READY_STAGES.includes(normalizeStatus(job?.opsMovement?.currentStage)),
            checkInUnlocked: Boolean(job?.ui?.canMarkReached),
            siteVerifiedAt: job?.opsMovement?.supervisorSiteVerifiedAt || null,
        };
    }

    const worker = (task.workers || []).find((item) => String(item.workerJobId) === String(jobId));
    const tripInfoMap = await getTransportTripMap([jobId]);
    const tripInfo = tripInfoMap.get(String(jobId)) || {};
    return mapWorker({ task, worker: worker || {}, workerJob: job, trip: tripInfo.trip || null, tripWorker: tripInfo.worker || null });
}

export async function applySupervisorSiteVerified({ workerJobId, scanner = {}, scanEventId = null, scanContext = {} }) {
    const jobId = objectIdOrNull(workerJobId);
    if (!jobId) return null;

    const now = new Date();

    const job = await WorkerJob.findById(jobId);
    if (!job) return null;

    await WorkerJob.updateOne(
        { _id: jobId },
        {
            $set: {
                "opsMovement.currentStage": "SITE_VERIFIED_BY_SUPERVISOR",
                "opsMovement.supervisorSiteVerifiedAt": now,
                "opsMovement.siteCheckInUnlockedAt": now,
                "opsMovement.siteVerifiedBy": scanner?.staffId || null,
                "opsMovement.lastScanStage": "SUPERVISOR_SITE_VERIFY",
                "opsMovement.lastScanEventId": scanEventId || null,
                "opsMovement.updatedAt": now,
                "ui.canMarkReached": true,
                "ui.canCheckIn": false,
                "ui.nextStep": {
                    type: "SITE_CHECK_IN",
                    label: "Start site check-in",
                    unlockedAt: now,
                },
            },
        }
    );

    const task = await LabourReadinessTask.findOne({ isActive: true, "workers.workerJobId": jobId });
    if (task) {
        const worker = task.workers.find((item) => String(item.workerJobId) === String(jobId));
        if (worker) {
            worker.status = "SITE_VERIFIED_BY_SUPERVISOR";
            worker.siteVerifiedAt = worker.siteVerifiedAt || now;
            worker.lastUpdatedBy = scanner?.staffId || null;
        }
        task.summary = task.summary || {};
        task.updatedAt = now;
        await task.save();

        await ExecutionStationGroup.updateOne(
            { _id: task.stationGroupId, "groupedWorkers.workerJobId": jobId },
            {
                $set: {
                    "groupedWorkers.$.stationDispatchStatus": "SITE_VERIFIED_BY_SUPERVISOR",
                    "groupedWorkers.$.siteVerifiedAt": now,
                },
            }
        ).catch(() => null);

        await ExecutionSupervisorAssignment.updateOne(
            {
                workOrderId: task.workOrderId,
                "assignedSupervisor.staffId": scanner?.staffId || null,
                isActive: true,
                status: { $nin: ["DAY_COMPLETED", "CANCELLED"] },
            },
            { $set: { status: "WORKERS_VERIFIED", "meta.lastCalculatedAt": now } }
        ).catch(() => null);
    }

    await updateTransportTripAfterSupervisorSiteScan({
        workerJobId: jobId,
        scanner,
        scanEventId,
        scanContext,
    }).catch(() => null);

    return getSupervisorSiteVerificationWorker(jobId);
}
