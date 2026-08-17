import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import TransportTrip from "../../models/operations/TransportTrip.js";
import { markWorkerJobReached } from "../../services/intelligence/workerJobAttendance.service.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import WorkerWorkDay from "../../models/WorkerWorkDay.js";
import { toDateKeyIST } from "../../utils/dateKey.js";
import {
    buildWorkerEarningsSummary,
    pickOngoingWork,
} from "../../services/intelligence/workerHomeDashboard.service.js";

const WORKER_JOB_ACTIVE_STATUSES = [
    "ASSIGNED",
    "ACCEPTED",
    "REACHED_SITE",
    "WORK_STARTED",
    "CHECKED_IN",
    "CHECKED_OUT",
    "DAY_COMPLETED",
];

const WORKER_JOB_COMPLETED_STATUSES = ["WORK_COMPLETED"];

const WORKER_JOB_CLOSED_STATUSES = [
    "WORK_COMPLETED",
    "REJECTED",
    "CANCELLED",
];

const PARTICIPATION_ACTIVE_STATUSES = [
    "SELECTED",
    "STANDBY",
    "BACKUP",
    "CONFIRMED",
    "LOCKED",
    "CHECKED_IN",
    "WORKING",
    "REPLACED",
    "NOT_SELECTED",
];

const PARTICIPATION_COMPLETED_STATUSES = ["COMPLETED"];

const PARTICIPATION_CLOSED_STATUSES = [
    "COMPLETED",
    "CANCELLED",
    "REJECTED",
    "WITHDRAWN",
    "NO_SHOW",
];


function mapExecutionJobWork(job = {}, assignmentWorker = {}, assignment = {}) {
    const status = String(job.status || "TEAM_ASSIGNED").toUpperCase();
    return {
        id: String(job._id),
        executionJobId: String(job._id),
        sourceType: "EXECUTION_JOB",
        type: "EXECUTION_JOB",
        title: job.title || job.workTypeSnapshot?.name || "Execution Job",
        subtitle: assignmentWorker.roleName || job.categorySnapshot?.name || "Assigned work",
        roleKey: assignmentWorker.roleKey || "",
        roleName: assignmentWorker.roleName || "Worker",
        status,
        statusLabel: status === "TEAM_ASSIGNED" ? "Team assigned" : status.replaceAll("_", " "),
        primaryCta: status === "READY_TO_START" ? "View and check in" : "View job",
        location: job.geoLocation?.formattedAddress || job.workLocation?.locationLabel || [job.workLocation?.building, job.workLocation?.tower, job.workLocation?.floor, job.workLocation?.unit].filter(Boolean).join(" · "),
        address: job.geoLocation?.formattedAddress || "",
        startAt: job.target?.startAt || null,
        endAt: job.target?.extendedDeadlineAt || job.target?.deadlineAt || null,
        originalDeadlineAt: job.target?.originalDeadlineAt || job.target?.deadlineAt || null,
        extendedDeadlineAt: job.target?.extendedDeadlineAt || null,
        acceptedAt: assignmentWorker.acceptedAt || null,
        startedAt: job.startedAt || job.executionStartedAt || null,
        completedAt: job.completedAt || null,
        requiredWorkers: Number(assignment.paymentSnapshot?.totalRequiredWorkers || job.paymentConfig?.totalRequiredWorkers || job.teamRequirements?.reduce((sum, role) => sum + Number(role.requiredCount || 0), 0) || 0),
        joinedWorkers: (assignment.workers || []).filter((worker) => ["ASSIGNED", "ACCEPTED", "COMPLETED"].includes(String(worker.status || "").toUpperCase())).length,
        team: {
            totalRequiredWorkers: Number(assignment.paymentSnapshot?.totalRequiredWorkers || job.paymentConfig?.totalRequiredWorkers || 0),
            totalJoinedWorkers: (assignment.workers || []).filter((worker) => ["ASSIGNED", "ACCEPTED", "COMPLETED"].includes(String(worker.status || "").toUpperCase())).length,
            workers: (assignment.workers || []).map((worker) => ({
                workerId: worker.workerId,
                name: worker.name || "",
                roleKey: worker.roleKey || "",
                roleName: worker.roleName || "Worker",
                status: worker.status || "ASSIGNED",
            })),
        },
        paymentType: assignmentWorker.paymentType || job.paymentConfig?.paymentType || "TARGET_BASED",
        agreedTargetAmount: assignmentWorker.agreedTargetAmount || 0,
        hajariRate: assignmentWorker.hajariRate || 0,
        paymentSnapshot: {
            paymentType: assignmentWorker.paymentType || job.paymentConfig?.paymentType || "TARGET_BASED",
            currency: assignmentWorker.currency || job.paymentConfig?.currency || "INR",
            referenceDailyRate: Number(assignmentWorker.referenceDailyRate || 0),
            agreedTargetAmount: Number(assignmentWorker.agreedTargetAmount || 0),
            hajariRate: Number(assignmentWorker.hajariRate || 0),
            targetDurationDays: Number(assignmentWorker.targetDurationDays || job.target?.targetDurationDays || 0),
            calculationVersion: Number(assignmentWorker.paymentCalculationVersion || job.paymentConfig?.calculationVersion || 1),
            lockedAt: assignmentWorker.paymentSnapshotAt || assignmentWorker.acceptedAt || null,
        },
        assignedAttendanceLocation:
            assignmentWorker.acceptanceContext?.attendanceLocationSnapshot ||
            assignment.attendanceBinding?.snapshot ||
            null,
        attendanceLocationId:
            assignmentWorker.acceptanceContext?.attendanceLocationId ||
            assignment.attendanceBinding?.attendanceLocationId ||
            job.attendanceSetup?.attendanceLocationId ||
            null,
        // Keep the complete execution-job attendance/site contract in the
        // worker details payload. The mobile screen can then resolve both
        // directions and geofence attendance without depending on one snapshot
        // shape only.
        geoLocation: job.geoLocation || null,
        siteSnapshot: job.siteSnapshot || null,
        attendanceConfig: job.attendanceConfig || null,
        attendanceSetup: job.attendanceSetup || null,
        readinessStatus: job.readiness?.status || "PENDING",
        shiftSnapshot: assignmentWorker.acceptanceContext?.shiftSnapshot || null,
        category: job.categorySnapshot || job.category || null,
        workType: job.workTypeSnapshot || job.workType || null,
        quantity: job.quantity || null,
        readiness: job.readiness || null,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
    };
}

function getWorkerId(req) {
    return req.vendor?._id || req.user?._id;
}

function getWorkerJobStatusLabel(status) {
    switch (status) {
        case "ASSIGNED":
            return "Assigned";
        case "ACCEPTED":
            return "Accepted";
        case "REACHED_SITE":
            return "Reached site";
        case "WORK_STARTED":
        case "CHECKED_IN":
            return "Checked in";
        case "CHECKED_OUT":
            return "Checked out";
        case "DAY_COMPLETED":
            return "Day completed";
        case "WORK_COMPLETED":
            return "Work completed";
        case "REJECTED":
            return "Rejected";
        case "CANCELLED":
            return "Cancelled";
        default:
            return status || "Assigned";
    }
}

function getParticipationStatusLabel(status) {
    switch (status) {
        case "SELECTED":
            return "Selected";
        case "STANDBY":
            return "Standby";
        case "BACKUP":
            return "Backup";
        case "CONFIRMED":
            return "Confirmed";
        case "LOCKED":
            return "Assigned";
        case "CHECKED_IN":
            return "Checked in";
        case "WORKING":
            return "Working";
        case "REPLACED":
            return "Work is full";
        case "NOT_SELECTED":
            return "Not selected";
        case "NO_SHOW":
            return "No show";
        case "COMPLETED":
            return "Completed";
        case "CANCELLED":
            return "Cancelled";
        case "REJECTED":
            return "Rejected";
        case "WITHDRAWN":
            return "Withdrawn";
        default:
            return status || "Pending";
    }
}

function getWorkerJobPrimaryCta(status) {
    switch (status) {
        case "ASSIGNED":
            return "Mark as Reached";
        case "ACCEPTED":
            return "Mark as Reached";
        case "REACHED_SITE":
            return "Continue to Check-in";
        case "WORK_STARTED":
        case "CHECKED_IN":
            return "Check-out";
        case "CHECKED_OUT":
            return "View Day Summary";
        case "DAY_COMPLETED":
            return "View Day Summary";
        case "WORK_COMPLETED":
            return "Completed";
        case "REJECTED":
        case "CANCELLED":
            return "Closed";
        default:
            return "View";
    }
}

function getParticipationPrimaryCta(status) {
    switch (status) {
        case "STANDBY":
            return "Standby";
        case "BACKUP":
            return "Backup";
        case "CONFIRMED":
        case "LOCKED":
            return "View Assigned Work";
        case "CHECKED_IN":
        case "WORKING":
            return "View Work";
        case "REPLACED":
        case "NOT_SELECTED":
            return "Work full";
        case "COMPLETED":
            return "Completed";
        case "CANCELLED":
        case "REJECTED":
        case "WITHDRAWN":
        case "NO_SHOW":
            return "Closed";
        default:
            return "View";
    }
}


function normalizeOpsStage(value) {
    return String(value || "READY_PENDING").trim().toUpperCase();
}

function buildWorkerScanPasses(job = {}) {
    const stage = normalizeOpsStage(job.opsMovement?.currentStage);
    const dispatchMode = String(job.opsMovement?.dispatchMode || "").trim().toUpperCase();
    const passes = [];

    if (["READY_PENDING", ""].includes(stage)) {
        passes.push({
            stage: "STATION_VERIFY",
            label: "Station Pass",
            title: "Show at Warkr Station",
            helper: "Labour Incharge scans this before you leave station.",
            enabled: true,
        });
    }

    if (dispatchMode === "TRANSPORT" && stage === "VERIFIED_AT_STATION") {
        passes.push({
            stage: "BOARDING_VERIFY",
            label: "Boarding Pass",
            title: "Show before sitting in vehicle",
            helper: "Only Labour Incharge scans this after driver reaches station.",
            enabled: true,
        });
    }

    if (dispatchMode === "TRANSPORT" && stage === "IN_TRANSIT") {
        passes.push({
            stage: "DROP_VERIFY",
            label: "Drop Pass",
            title: "Show to Driver at site",
            helper: "Driver scans this before you leave the vehicle.",
            enabled: true,
        });
    }

    if ((dispatchMode === "TRANSPORT" && stage === "DROPPED_AT_SITE") || (dispatchMode === "WALKING" && stage === "LEFT_STATION")) {
        passes.push({
            stage: "SUPERVISOR_SITE_VERIFY",
            label: "Site Pass",
            title: "Show to Site Supervisor",
            helper: "Supervisor scans this to unlock your GPS + selfie check-in.",
            enabled: true,
        });
    }

    return passes;
}

function isOpsQrGatedJob(job = {}) {
    const movement = job.opsMovement || {};
    return Boolean(
        movement.readinessTaskId ||
        movement.stationGroupId ||
        movement.dispatchPlanId ||
        movement.transportTripId ||
        movement.stationVerifiedAt ||
        movement.boardingVerifiedAt ||
        movement.labourLeftStationAt ||
        movement.droppedAtSiteAt ||
        movement.supervisorSiteVerifiedAt
    );
}

function isSiteCheckInUnlocked(job = {}) {
    if (!isOpsQrGatedJob(job)) return true;
    const stage = normalizeOpsStage(job.opsMovement?.currentStage);
    return Boolean(job.ui?.canMarkReached || job.opsMovement?.siteCheckInUnlockedAt || stage === "SITE_VERIFIED_BY_SUPERVISOR");
}

function idString(value) {
    if (!value) return "";
    return String(value?._id || value || "");
}

function firstNonEmpty(...values) {
    for (const value of values) {
        if (value === null || value === undefined) continue;
        if (typeof value === "string" && !value.trim()) continue;
        return value;
    }
    return null;
}

function findWorkerItem(items = [], workerJobId) {
    const target = idString(workerJobId);
    return (items || []).find((item) => idString(item?.workerJobId) === target) || null;
}

function findRouteStop(stops = [], { stopNo, dispatchPlanId, workOrderId } = {}) {
    const safeStopNo = Number(stopNo);
    const dispatchId = idString(dispatchPlanId);
    const workOrder = idString(workOrderId);

    return (stops || []).find((stop) => {
        if (Number.isFinite(safeStopNo) && Number(stop?.stopNo) === safeStopNo) return true;
        if (dispatchId && idString(stop?.dispatchPlanId) === dispatchId) return true;
        if (workOrder && idString(stop?.workOrderId) === workOrder) return true;
        return false;
    }) || null;
}

function buildTransportAssignment(job = {}, task = null, trip = null) {
    const movement = job.opsMovement || {};
    const taskWorker = task ? findWorkerItem(task.workers, job._id) : null;
    const tripWorker = trip ? findWorkerItem(trip.workers, job._id) : null;

    const routePlanId = firstNonEmpty(
        movement.routePlanId,
        task?.routePlanId,
        tripWorker?.routePlanId,
        trip?.routePlanId
    );
    const routeCode = firstNonEmpty(
        movement.routeCode,
        task?.routeCode,
        tripWorker?.routeCode,
        trip?.routeCode
    ) || "";
    const routeStopNo = firstNonEmpty(
        movement.routeStopNo,
        task?.routeStopNo,
        tripWorker?.routeStopNo,
        tripWorker?.stopNo
    );
    const stop = findRouteStop(trip?.stops || [], {
        stopNo: routeStopNo,
        dispatchPlanId: firstNonEmpty(task?.dispatchPlanId, movement.dispatchPlanId, job.opsMovement?.dispatchPlanId),
        workOrderId: job.workOrderId,
    });

    const assignedVehicle = trip?.assignedVehicle || task?.assignedVehicle || movement.assignedVehicle || {};
    const assignedDriver = trip?.assignedDriver || task?.assignedDriver || movement.assignedDriver || {
        staffId: assignedVehicle?.driverStaffId || null,
        name: assignedVehicle?.driverName || "",
        mobile: assignedVehicle?.driverMobile || "",
        role: "TRANSPORT_DRIVER",
    };

    const hasTransportContext = Boolean(
        routePlanId ||
        routeCode ||
        routeStopNo ||
        movement.transportTripId ||
        trip?._id ||
        task?._id ||
        assignedVehicle?.vehicleNumber ||
        String(movement.dispatchMode || task?.dispatchMode || "").toUpperCase() === "TRANSPORT"
    );

    if (!hasTransportContext) return null;

    return {
        dispatchMode: movement.dispatchMode || task?.dispatchMode || "",
        currentStage: movement.currentStage || "READY_PENDING",
        routePlanId: routePlanId || null,
        routeCode,
        routeStopNo: routeStopNo || null,
        stopNo: routeStopNo || null,
        batchKey: firstNonEmpty(task?.batchKey, trip?.batchKey, movement.batchKey) || "",
        dispatchPlanId: firstNonEmpty(task?.dispatchPlanId, movement.dispatchPlanId, trip?.dispatchPlanId) || null,
        readinessTaskId: firstNonEmpty(task?._id, movement.readinessTaskId, trip?.readinessTaskId) || null,
        transportTripId: firstNonEmpty(trip?._id, movement.transportTripId) || null,
        station: trip?.stationSnapshot || task?.stationSnapshot || {},
        site: stop?.siteSnapshot || stop?.site || trip?.siteSnapshot || task?.siteSnapshot || job.siteSnapshot || job.assignedSite || {},
        vehicle: assignedVehicle || {},
        driver: assignedDriver || {},
        schedule: trip?.schedule || task?.schedule || {},
        stop: {
            ...(stop || {}),
            stopNo: routeStopNo || stop?.stopNo || null,
            siteName: stop?.siteName || stop?.siteSnapshot?.name || stop?.siteSnapshot?.area || task?.siteSnapshot?.name || task?.siteSnapshot?.area || job.assignedSite?.name || "Assigned site",
            address: stop?.address || stop?.siteSnapshot?.address || task?.siteSnapshot?.address || job.assignedSite?.address || "",
            estimatedDropAt: stop?.estimatedDropAt || stop?.schedule?.targetDropAt || trip?.schedule?.targetDropAt || task?.schedule?.targetArrivalAt || null,
            workerCount: stop?.workerCount || stop?.summary?.totalWorkers || null,
            status: stop?.status || tripWorker?.status || taskWorker?.status || movement.currentStage || "",
        },
        workerMovement: {
            status: tripWorker?.status || taskWorker?.status || movement.currentStage || "",
            boardedAt: tripWorker?.boardedAt || taskWorker?.boardingVerifiedAt || movement.boardingVerifiedAt || null,
            droppedAt: tripWorker?.droppedAt || taskWorker?.droppedAt || movement.droppedAtSiteAt || null,
            stationVerifiedAt: taskWorker?.verifiedAt || movement.stationVerifiedAt || null,
        },
        capacityDecision: {
            capacityMode: firstNonEmpty(assignedVehicle?.capacityMode, trip?.capacityDecision?.capacityMode, task?.capacityDecision?.capacityMode) || "",
            assignedWorkerCount: firstNonEmpty(assignedVehicle?.assignedWorkerCount, trip?.summary?.totalWorkers, task?.summary?.totalWorkers) || null,
            usableCapacity: firstNonEmpty(assignedVehicle?.usableCapacity, assignedVehicle?.capacity?.usableCapacity, trip?.capacityDecision?.usableCapacity) || null,
            seatingCapacity: firstNonEmpty(assignedVehicle?.seatingCapacity, assignedVehicle?.capacity?.seatingCapacity, assignedVehicle?.capacity, trip?.capacityDecision?.seatingCapacity) || null,
            overflowCapacity: firstNonEmpty(assignedVehicle?.overflowCapacity, assignedVehicle?.capacity?.overflowCapacity, trip?.capacityDecision?.overflowCapacity) || null,
            overflowWorkers: firstNonEmpty(assignedVehicle?.overflowWorkers, trip?.capacityDecision?.overflowWorkers) || null,
        },
    };
}

async function getTransportAssignmentMapForJobs(jobs = []) {
    const jobIds = jobs.map((job) => job?._id).filter(Boolean);
    const map = new Map();

    if (!jobIds.length) return map;

    const [tasks, trips] = await Promise.all([
        LabourReadinessTask.find({
            isActive: true,
            "workers.workerJobId": { $in: jobIds },
        }).lean().catch(() => []),
        TransportTrip.find({
            isActive: true,
            "workers.workerJobId": { $in: jobIds },
        }).lean().catch(() => []),
    ]);

    for (const job of jobs) {
        const jobId = idString(job?._id);
        const task = tasks.find((item) => findWorkerItem(item.workers, job._id)) || null;
        const explicitTripId = idString(job?.opsMovement?.transportTripId);
        const trip = trips.find((item) => {
            if (explicitTripId && idString(item?._id) === explicitTripId) return true;
            return Boolean(findWorkerItem(item.workers, job._id));
        }) || null;

        const assignment = buildTransportAssignment(job, task, trip);
        if (assignment) map.set(jobId, assignment);
    }

    return map;
}

function mapWorkerJob(job, transportAssignment = null) {
    const status = job.status || "ASSIGNED";

    const scanPasses = buildWorkerScanPasses(job);
    const canMarkReached = ["ASSIGNED", "ACCEPTED", "REACHED_SITE"].includes(status) && isSiteCheckInUnlocked(job);
    const canStartWork = status === "REACHED_SITE" && isSiteCheckInUnlocked(job);
    const canCompleteWork = ["WORK_STARTED", "CHECKED_IN"].includes(status);

    const isDayClosed = ["CHECKED_OUT", "DAY_COMPLETED"].includes(status);
    const isFinalCompleted = status === "WORK_COMPLETED";
    const isClosed = ["WORK_COMPLETED", "REJECTED", "CANCELLED"].includes(status);

    return {
        id: job._id,
        type: "WORKER_JOB",

        workOrderId: job.workOrderId,
        poolId: job.poolId,
        allocationId: job.allocationId,
        participationId: job.participationId,

        title: job.title || job.packageTitle || "Assigned Work",
        roleKey: job.roleKey,
        roleName: job.roleName || "Work Role",
        tradeKey: job.tradeKey || "",
        crewRole: job.crewRole || "WORKER",

        packageId: job.packageId || null,
        packageType: job.packageType || "",
        packageTitle: job.packageTitle || "",

        status,
        statusLabel: getWorkerJobStatusLabel(status),

        siteSnapshot: job.siteSnapshot || {},
        assignedSite: job.assignedSite || job.siteSnapshot || {},
        assignedAttendanceLocation: job.assignedAttendanceLocation || {},
        workWindow: job.workWindow || {},
        opsMovement: {
            ...(job.opsMovement || {}),
            ...(transportAssignment
                ? {
                    routePlanId: transportAssignment.routePlanId || job.opsMovement?.routePlanId || null,
                    routeCode: transportAssignment.routeCode || job.opsMovement?.routeCode || "",
                    routeStopNo: transportAssignment.routeStopNo || job.opsMovement?.routeStopNo || null,
                    transportTripId: transportAssignment.transportTripId || job.opsMovement?.transportTripId || null,
                }
                : {}),
        },
        transportAssignment,
        routeAssignment: transportAssignment,

        assignedAt: job.assignedAt || null,
        acceptedAt: job.acceptedAt || null,
        reachedAt: job.reachedAt || null,
        siteReachedAt: job.siteReachedAt || null,
        checkInAt: job.checkInAt || null,
        checkOutAt: job.checkOutAt || null,
        startedAt: job.startedAt || null,
        completedAt: job.completedAt || null,

        attendanceSessionId: job.attendanceSessionId || null,
        checkInSelfieUrl: job.checkInSelfieUrl || "",
        checkOutSelfieUrl: job.checkOutSelfieUrl || "",

        siteReachedLocation: job.siteReachedLocation || null,
        workStartedLocation: job.workStartedLocation || null,
        workCompletedLocation: job.workCompletedLocation || null,

        reachedDistanceMeters: job.reachedDistanceMeters ?? null,
        reachedAccuracyM: job.reachedAccuracyM ?? null,

        ui: {
            canOpenDetails: true,

            canConfirmComing: status === "ASSIGNED",
            canMarkReached,
            canReachSite: canMarkReached,
            canStartWork,
            canCheckInUnlocked: canMarkReached,
            scanPasses,
            nextStep: job.ui?.nextStep || null,
            canCompleteWork,

            isDayClosed,
            isFinalCompleted,
            isClosed,

            /**
             * Important:
             * ACTIVE list should keep showing this job until status becomes WORK_COMPLETED / REJECTED / CANCELLED.
             */
            keepVisibleInActive: WORKER_JOB_ACTIVE_STATUSES.includes(status),

            primaryCta: getWorkerJobPrimaryCta(status),
        },
    };
}

function mapParticipation(participation) {
    const status = participation.status || "SELECTED";
    const isClosed = PARTICIPATION_CLOSED_STATUSES.includes(status);

    return {
        id: participation._id,
        type: "POOL_PARTICIPATION",

        workOrderId: participation.workOrderId,
        poolId: participation.poolId,
        offerId: participation.offerId,

        title: participation.roleName || "Work Offer",
        roleKey: participation.roleKey,
        roleName: participation.roleName || "Work Role",
        tradeKey: participation.tradeKey || "",
        crewRole: participation.crewRole || "WORKER",

        status,
        statusLabel: getParticipationStatusLabel(status),

        workerSnapshot: participation.workerSnapshot || {},
        workWindow: participation.workWindow || {},
        matchScore: participation.matchScore || 0,

        selectedAt: participation.selectedAt || null,
        standbyAt: participation.standbyAt || null,
        backupAt: participation.backupAt || null,
        confirmedAt: participation.confirmedAt || null,
        lockedAt: participation.lockedAt || null,
        checkedInAt: participation.checkedInAt || null,
        workStartedAt: participation.workStartedAt || null,
        completedAt: participation.completedAt || null,
        notSelectedAt: participation.notSelectedAt || null,
        replacedAt: participation.replacedAt || null,
        cancelledAt: participation.cancelledAt || null,

        ui: {
            canOpenDetails: true,

            canConfirmComing: false,
            canReachSite: false,
            canStartWork: false,
            canCompleteWork: false,

            isClosed,
            isFinalCompleted: status === "COMPLETED",

            primaryCta: getParticipationPrimaryCta(status),
        },
    };
}

function applyWorkerJobStatusFilter(query, status) {
    if (status === "ACTIVE") {
        query.status = { $in: WORKER_JOB_ACTIVE_STATUSES };
        return;
    }

    if (status === "COMPLETED") {
        query.status = { $in: WORKER_JOB_COMPLETED_STATUSES };
        return;
    }

    if (status === "CLOSED") {
        query.status = { $in: WORKER_JOB_CLOSED_STATUSES };
        return;
    }

    if (status !== "ALL") {
        query.status = status;
    }
}

function applyParticipationStatusFilter(query, status) {
    if (status === "ACTIVE") {
        query.status = { $in: PARTICIPATION_ACTIVE_STATUSES };
        return;
    }

    if (status === "COMPLETED") {
        query.status = { $in: PARTICIPATION_COMPLETED_STATUSES };
        return;
    }

    if (status === "CLOSED") {
        query.status = { $in: PARTICIPATION_CLOSED_STATUSES };
        return;
    }

    if (status !== "ALL") {
        query.status = status;
    }
}

function getItemSortTime(item) {
    return new Date(
        item.workWindow?.reportAt ||
        item.workWindow?.startAt ||
        item.assignedAt ||
        item.acceptedAt ||
        item.selectedAt ||
        item.confirmedAt ||
        item.lockedAt ||
        item.createdAt ||
        0
    ).getTime();
}


function startOfDay(value) {
    const parsed = value ? new Date(value) : null;
    if (!parsed || Number.isNaN(parsed.getTime())) return null;
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function buildScheduleProgress(item = {}, now = new Date()) {
    const startAt = item.startedAt || item.checkInAt || item.workWindow?.startAt || item.startAt || null;
    const originalDeadlineAt = item.originalDeadlineAt || item.workWindow?.endAt || item.endAt || null;
    const extendedDeadlineAt = item.extendedDeadlineAt || item.workWindow?.extendedEndAt || null;
    const effectiveDeadlineAt = extendedDeadlineAt || originalDeadlineAt;

    const start = startOfDay(startAt);
    const deadline = startOfDay(effectiveDeadlineAt);
    const today = startOfDay(now);

    let totalDays = 0;
    let elapsedDays = 0;
    let remainingDays = 0;
    let progressPercent = 0;
    let overdueDays = 0;

    if (start && deadline) {
        totalDays = Math.max(1, Math.floor((deadline - start) / 86400000) + 1);
        elapsedDays = Math.max(0, Math.floor((today - start) / 86400000) + 1);
        remainingDays = Math.max(0, Math.floor((deadline - today) / 86400000) + 1);
        overdueDays = today > deadline ? Math.floor((today - deadline) / 86400000) : 0;
        progressPercent = Math.max(0, Math.min(100, Math.round((elapsedDays / totalDays) * 100)));
    }

    return {
        startAt,
        originalDeadlineAt,
        extendedDeadlineAt,
        effectiveDeadlineAt,
        isExtended: Boolean(extendedDeadlineAt),
        totalDays,
        elapsedDays,
        remainingDays,
        overdueDays,
        isOverdue: overdueDays > 0,
        progressPercent,
        visibilityControlledByStatus: true,
    };
}

async function loadMappedActiveWork(workerId) {
    const jobQuery = { workerId, isActive: true };
    applyWorkerJobStatusFilter(jobQuery, "ACTIVE");

    const participationQuery = { workerId, isActive: true };
    applyParticipationStatusFilter(participationQuery, "ACTIVE");

    const [jobs, participations, executionAssignments] = await Promise.all([
        WorkerJob.find(jobQuery).sort({ updatedAt: -1 }).lean(),
        WorkerPoolParticipation.find(participationQuery).sort({ updatedAt: -1 }).lean(),
        ExecutionJobAssignment.find({
            status: { $in: ["PARTIALLY_ASSIGNED", "TEAM_ASSIGNED", "ACTIVE"] },
            workers: { $elemMatch: { workerId, status: { $in: ["ACCEPTED", "ASSIGNED"] } } },
        }).lean(),
    ]);

    const transportAssignmentMap = await getTransportAssignmentMapForJobs(jobs);
    const jobParticipationIds = new Set(jobs.map((job) => String(job.participationId || "")).filter(Boolean));
    const participationOnly = participations.filter((item) => !jobParticipationIds.has(String(item._id)));

    const executionJobIds = executionAssignments.map((item) => item.executionJobId);
    const executionJobs = executionJobIds.length
        ? await ExecutionJob.find({ _id: { $in: executionJobIds } }).lean()
        : [];
    const executionJobMap = new Map(executionJobs.map((item) => [String(item._id), item]));
    const executionWork = executionAssignments
        .map((assignment) => {
            const job = executionJobMap.get(String(assignment.executionJobId));
            const worker = (assignment.workers || []).find(
                (item) => String(item.workerId) === String(workerId) && ["ACCEPTED", "ASSIGNED"].includes(item.status)
            );
            return job && worker ? mapExecutionJobWork(job, worker, assignment) : null;
        })
        .filter(Boolean);

    return [
        ...jobs.map((job) => mapWorkerJob(job, transportAssignmentMap.get(idString(job._id)) || null)),
        ...participationOnly.map(mapParticipation),
        ...executionWork,
    ];
}

export const getWorkerHomeSummary = async (req, res) => {
    try {
        const workerId = getWorkerId(req);
        if (!workerId) {
            return res.status(401).json({ success: false, message: "Worker authentication required" });
        }

        const [activeWork, earningsSummary] = await Promise.all([
            loadMappedActiveWork(workerId),
            buildWorkerEarningsSummary(workerId),
        ]);

        const todayKey = toDateKeyIST();
        const todayWorkDay = await WorkerWorkDay.findOne({ workerId, dateKey: todayKey }).lean();
        const attendanceExecutionJobId = todayWorkDay?.executionJobId || null;
        const ongoing = pickOngoingWork(activeWork, attendanceExecutionJobId);

        const ongoingWork = ongoing
            ? {
                ...ongoing,
                scheduleProgress: buildScheduleProgress(ongoing),
                dayProgress: {
                    dateKey: todayKey,
                    status: todayWorkDay?.checkOutAt ? "DONE" : todayWorkDay?.checkInAt ? "IN_PROGRESS" : "NOT_STARTED",
                    checkInAt: todayWorkDay?.checkInAt || null,
                    checkOutAt: todayWorkDay?.checkOutAt || null,
                    minutesWorked: Number(todayWorkDay?.minutesWorked || 0),
                    earningToday: Number(todayWorkDay?.dayTotal || todayWorkDay?.hajariEarning?.totalAmount || 0),
                    actualOutcome: todayWorkDay?.actualOutcome || null,
                },
            }
            : null;

        return res.json({
            success: true,
            data: {
                ongoingWork,
                earningsSummary,
                hasOngoingWork: Boolean(ongoingWork),
                generatedAt: new Date(),
            },
        });
    } catch (error) {
        console.error("[WORKER_HOME_SUMMARY]", error);
        return res.status(500).json({ success: false, message: "Failed to load worker home summary", error: error.message });
    }
};

export const getWorkerEarningsSummary = async (req, res) => {
    try {
        const workerId = getWorkerId(req);
        if (!workerId) {
            return res.status(401).json({ success: false, message: "Worker authentication required" });
        }
        const data = await buildWorkerEarningsSummary(workerId);
        return res.json({ success: true, data });
    } catch (error) {
        console.error("[WORKER_EARNINGS_SUMMARY]", error);
        return res.status(500).json({ success: false, message: "Failed to load earnings summary", error: error.message });
    }
};

export const listMyWork = async (req, res) => {
    try {
        const workerId = getWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required",
            });
        }

        const status = String(req.query.status || "ACTIVE").toUpperCase();

        const jobQuery = {
            workerId,
            isActive: true,
        };

        applyWorkerJobStatusFilter(jobQuery, status);

        const participationQuery = {
            workerId,
            isActive: true,
        };

        applyParticipationStatusFilter(participationQuery, status);

        const [jobs, participations, executionAssignments] = await Promise.all([
            WorkerJob.find(jobQuery)
                .sort({
                    "workWindow.reportAt": 1,
                    "workWindow.startAt": 1,
                    assignedAt: -1,
                    createdAt: -1,
                })
                .lean(),

            WorkerPoolParticipation.find(participationQuery)
                .sort({
                    "workWindow.reportAt": 1,
                    "workWindow.startAt": 1,
                    updatedAt: -1,
                    createdAt: -1,
                })
                .lean(),

            ExecutionJobAssignment.find({
                status: { $in: ["PARTIALLY_ASSIGNED", "TEAM_ASSIGNED", "ACTIVE", "COMPLETED"] },
                workers: { $elemMatch: { workerId, status: { $in: ["ACCEPTED", "ASSIGNED", "COMPLETED"] } } },
            }).lean(),
        ]);

        const transportAssignmentMap = await getTransportAssignmentMapForJobs(jobs);

        /**
         * If a real WorkerJob exists, show the WorkerJob card.
         * Do not duplicate the same work as participation card.
         */
        const jobParticipationIds = new Set(
            jobs
                .map((job) => String(job.participationId || ""))
                .filter(Boolean)
        );

        const participationOnly = participations.filter(
            (item) => !jobParticipationIds.has(String(item._id))
        );

        const executionJobIds = executionAssignments.map((item) => item.executionJobId);
        const executionJobs = executionJobIds.length
            ? await ExecutionJob.find({ _id: { $in: executionJobIds } }).lean()
            : [];
        const executionJobMap = new Map(executionJobs.map((item) => [String(item._id), item]));
        const executionWork = executionAssignments.map((assignment) => {
            const job = executionJobMap.get(String(assignment.executionJobId));
            const worker = (assignment.workers || []).find((item) => String(item.workerId) === String(workerId) && ["ACCEPTED", "ASSIGNED", "COMPLETED"].includes(item.status));
            return job && worker ? mapExecutionJobWork(job, worker, assignment) : null;
        }).filter(Boolean);

        const data = [
            ...jobs.map((job) => mapWorkerJob(job, transportAssignmentMap.get(idString(job._id)) || null)),
            ...participationOnly.map(mapParticipation),
            ...executionWork,
        ].sort((a, b) => getItemSortTime(a) - getItemSortTime(b));

        return res.json({
            success: true,
            count: data.length,
            status,
            data,
        });
    } catch (error) {
        console.error("[WORKER_MY_WORK][LIST]", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load my work",
            error: error.message,
        });
    }
};

export const getMyWorkDetails = async (req, res) => {
    try {
        const workerId = getWorkerId(req);
        const { workId } = req.params;
        const type = String(req.query.type || "WORKER_JOB").toUpperCase();

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required",
            });
        }

        if (type === "EXECUTION_JOB") {
            const assignment = await ExecutionJobAssignment.findOne({
                executionJobId: workId,
                workers: { $elemMatch: { workerId, status: { $in: ["ACCEPTED", "ASSIGNED", "COMPLETED"] } } },
            }).lean();
            if (!assignment) return res.status(404).json({ success: false, message: "Execution Job not found" });
            const job = await ExecutionJob.findById(workId).lean();
            if (!job) return res.status(404).json({ success: false, message: "Execution Job not found" });
            const worker = (assignment.workers || []).find((item) => String(item.workerId) === String(workerId));
            return res.json({ success: true, data: mapExecutionJobWork(job, worker || {}, assignment) });
        }

        if (type === "POOL_PARTICIPATION") {
            const participation = await WorkerPoolParticipation.findOne({
                _id: workId,
                workerId,
                isActive: true,
            }).lean();

            if (!participation) {
                return res.status(404).json({
                    success: false,
                    message: "Work not found",
                });
            }

            return res.json({
                success: true,
                data: mapParticipation(participation),
            });
        }

        const job = await WorkerJob.findOne({
            _id: workId,
            workerId,
            isActive: true,
        }).lean();

        if (!job) {
            return res.status(404).json({
                success: false,
                message: "Work not found",
            });
        }

        const transportAssignmentMap = await getTransportAssignmentMapForJobs([job]);

        return res.json({
            success: true,
            data: mapWorkerJob(job, transportAssignmentMap.get(idString(job._id)) || null),
        });
    } catch (error) {
        console.error("[WORKER_MY_WORK][DETAILS]", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load work details",
            error: error.message,
        });
    }
};

export const confirmComingToWork = async (req, res) => {
    try {
        const workerId = getWorkerId(req);
        const { jobId } = req.params;

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required",
            });
        }

        const job = await WorkerJob.findOne({
            _id: jobId,
            workerId,
            isActive: true,
        });

        if (!job) {
            return res.status(404).json({
                success: false,
                message: "Assigned work not found",
            });
        }

        if (job.status !== "ASSIGNED") {
            return res.status(400).json({
                success: false,
                message: "This work is already updated.",
            });
        }

        job.status = "ACCEPTED";
        job.acceptedAt = new Date();

        await job.save();

        if (job.participationId) {
            await WorkerPoolParticipation.updateOne(
                {
                    _id: job.participationId,
                    workerId,
                    isActive: true,
                },
                {
                    $set: {
                        status: "CONFIRMED",
                        confirmedAt: new Date(),
                    },
                }
            );
        }

        return res.json({
            success: true,
            message: "Your confirmation is saved. Please report to site on time.",
            data: mapWorkerJob(job),
        });
    } catch (error) {
        console.error("[WORKER_MY_WORK][CONFIRM_COMING]", error);

        return res.status(500).json({
            success: false,
            message: "Failed to confirm work",
            error: error.message,
        });
    }
};

export const markReachedForWork = async (req, res) => {
    try {
        const workerId = getWorkerId(req);
        const { jobId } = req.params;

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required",
            });
        }

        const result = await markWorkerJobReached({
            jobId,
            workerId,
            location: {
                lat: req.body?.lat ?? req.body?.latitude,
                lng: req.body?.lng ?? req.body?.longitude,
                accuracyM: req.body?.accuracyM ?? req.body?.accuracy,
                capturedAt: req.body?.capturedAt,
            },
        });

        return res.json({
            success: true,
            message: "Site verified. Continue to selfie check-in.",
            data: mapWorkerJob(result.job),
            attendance: result.attendance,
            reachValidation: {
                distanceMeters: result.distanceMeters,
                allowedRadiusMeters: result.allowedRadiusMeters,
                assignedSite: result.assignedSite,
            },
            nextStep: {
                action: "OPEN_CHECK_IN_SELFIE",
                mode: "WORKER_JOB_CHECK_IN",
                workerJobId: String(result.job._id),
                workOrderId: String(result.job.workOrderId),
                locationId: result.job.assignedAttendanceLocation?.locationId || null,
            },
        });
    } catch (error) {
        console.error("[WORKER_MY_WORK][MARK_REACHED]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to mark reached",
            details: error.details || undefined,
        });
    }
};