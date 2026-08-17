import mongoose from "mongoose";
import OperationExecutionPlan from "../../models/operations/OperationExecutionPlan.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import ExecutionStationGroup from "../../models/operations/ExecutionStationGroup.js";
import ExecutionDispatchPlan from "../../models/operations/ExecutionDispatchPlan.js";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import TransportTrip from "../../models/operations/TransportTrip.js";
import TransportRoutePlan from "../../models/operations/TransportRoutePlan.js";
import SupervisorDailyReport from "../../models/operations/SupervisorDailyReport.js";
import ExecutionSupervisorAssignment from "../../models/operations/ExecutionSupervisorAssignment.js";
import { buildExecutionStationGroups } from "./executionStationGrouping.service.js";
import { createDispatchPlansForExecutionPlan } from "./executionDispatchPlan.service.js";
import { createLabourReadinessTasksForExecutionPlan } from "./labourReadinessTask.service.js";
import { createTransportTrips } from "./transportDispatch.service.js";
import { createTransportRoutePlansForExecutionPlan } from "./transportRoutePlan.service.js";
import { ensureExecutionSupervisorAssigned } from "./executionSupervisorAssignment.service.js";
import { autoLockSingleWorkerPool } from "../intelligence/workerPoolAutoCrewLock.service.js";
import { ensureSupervisorDailyReportsForExecutionSupervisor } from "./supervisorDailyReport.service.js";

const ACTIVE_PLAN_STATUSES = [
    "PAYMENT_COMPLETED",
    "WAITING_FOR_WORKER_POOL",
    "WAITING_FOR_CREW_LOCK",
    "STATION_GROUPING_PENDING",
    "STATION_GROUPS_READY",
    "DISPATCH_PLANNING_PENDING",
    "DISPATCH_PLANS_READY",
    "LABOUR_READINESS_PENDING",
    "LABOUR_READINESS_READY",
    "ATTENTION_REQUIRED",
];

function asObjectId(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function uniq(values = []) {
    return [...new Set(values.filter(Boolean))];
}

function normalizeError(error) {
    return error?.message || String(error || "Unknown error");
}

function countMissingStaff(groups = []) {
    return groups.reduce(
        (acc, group) => {
            if (!group.assignedStationManager?.staffId) acc.missingStationManager += 1;
            if (!group.assignedLabourIncharge?.staffId) acc.missingLabourIncharge += 1;
            return acc;
        },
        { missingStationManager: 0, missingLabourIncharge: 0 }
    );
}

async function loadDiagnostics(plan) {
    const [groups, dispatchPlans, routePlans, readinessTasks, transportTrips, supervisorAssignments, supervisorReports] = await Promise.all([
        ExecutionStationGroup.find({ executionPlanId: plan._id, isActive: true }).lean(),
        ExecutionDispatchPlan.find({ executionPlanId: plan._id, isActive: true }).lean(),
        TransportRoutePlan.find({ executionPlanIds: plan._id, isActive: true }).lean(),
        LabourReadinessTask.find({ executionPlanId: plan._id, isActive: true }).lean(),
        TransportTrip.find({ executionPlanId: plan._id, isActive: true }).lean(),
        ExecutionSupervisorAssignment.find({ workOrderId: plan.workOrderId, isActive: true, status: { $ne: "CANCELLED" } }).lean(),
        SupervisorDailyReport.find({ workOrderId: plan.workOrderId, isActive: true }).lean(),
    ]);

    const groupStaff = countMissingStaff(groups);
    const readinessWorkers = readinessTasks.reduce((sum, task) => sum + Number(task.workers?.length || task.summary?.totalWorkers || 0), 0);
    const transportWorkers = transportTrips.reduce((sum, trip) => sum + Number(trip.workers?.length || trip.summary?.totalWorkers || 0), 0);
    const missingDriverTrips = transportTrips.filter((trip) => !trip.assignedDriver?.staffId && !trip.assignedVehicle?.driverStaffId).length;

    return {
        stationGroups: {
            count: groups.length,
            workers: groups.reduce((sum, group) => sum + Number(group.groupedWorkers?.length || group.summary?.totalWorkers || 0), 0),
            ...groupStaff,
        },
        dispatchPlans: {
            count: dispatchPlans.length,
            walking: dispatchPlans.filter((plan) => plan.dispatchMode === "WALKING").length,
            transport: dispatchPlans.filter((plan) => plan.dispatchMode === "TRANSPORT").length,
            routed: dispatchPlans.filter((plan) => plan.routePlanId || plan.routeAssignment?.status === "ROUTE_PLANNED").length,
            attention: dispatchPlans.filter((plan) => plan.dispatchMode === "ATTENTION_REQUIRED" || plan.status === "ATTENTION_REQUIRED").length,
        },
        routePlans: {
            count: routePlans.length,
            planned: routePlans.filter((route) => route.status === "PLANNED").length,
            attention: routePlans.filter((route) => route.status === "ATTENTION_REQUIRED").length,
            stops: routePlans.reduce((sum, route) => sum + Number(route.summary?.totalStops || route.stops?.length || 0), 0),
            workers: routePlans.reduce((sum, route) => sum + Number(route.summary?.totalWorkers || 0), 0),
        },
        labourReadinessTasks: {
            count: readinessTasks.length,
            workers: readinessWorkers,
            missingStationManager: readinessTasks.filter((task) => !task.assignedStationManager?.staffId).length,
            missingLabourIncharge: readinessTasks.filter((task) => !task.assignedLabourIncharge?.staffId).length,
        },
        transportTrips: {
            count: transportTrips.length,
            workers: transportWorkers,
            missingDriver: missingDriverTrips,
        },
        executionSupervisorAssignments: {
            count: supervisorAssignments.length,
            assigned: supervisorAssignments.filter((assignment) => assignment.assignedSupervisor?.staffId).length,
        },
        supervisorDailyReports: {
            count: supervisorReports.length,
        },
    };
}

async function findPlan({ planId, workOrderId } = {}) {
    const planObjectId = asObjectId(planId);
    const workOrderObjectId = asObjectId(workOrderId);

    const query = { isActive: true };
    if (planObjectId) query._id = planObjectId;
    else if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    else {
        const err = new Error("planId or workOrderId is required.");
        err.statusCode = 400;
        throw err;
    }

    const plan = await OperationExecutionPlan.findOne(query);
    if (!plan) {
        const err = new Error("Operation execution plan not found.");
        err.statusCode = 404;
        throw err;
    }
    return plan;
}

async function ensureStationGroups(plan, result, source) {
    const existingCount = await ExecutionStationGroup.countDocuments({ executionPlanId: plan._id, isActive: true });
    if (existingCount > 0) {
        result.steps.push({ step: "stationGroups", action: "EXISTS", count: existingCount });
        return;
    }

    if (!plan.poolId) {
        result.warnings.push("Station groups not created because poolId is missing on OperationExecutionPlan.");
        result.steps.push({ step: "stationGroups", action: "SKIPPED", reason: "POOL_MISSING" });
        return;
    }

    const stationGroups = await buildExecutionStationGroups({
        workOrderId: plan.workOrderId,
        poolId: plan.poolId,
        persist: true,
    });

    const warnings = [];
    for (const group of stationGroups.groups || []) {
        warnings.push(...(group.meta?.warnings || []));
    }

    plan.stationGrouping = {
        groupCount: Number(stationGroups.count || 0),
        totalWorkers: Number(stationGroups.summary?.totalWorkers || 0),
        missingStationAssignment: Number(stationGroups.summary?.missingStationAssignment || 0),
        warnings: uniq(warnings),
    };
    plan.stationGroupedAt = plan.stationGroupedAt || new Date();
    plan.status = Number(stationGroups.summary?.missingStationAssignment || 0) > 0 || warnings.length
        ? "ATTENTION_REQUIRED"
        : "DISPATCH_PLANNING_PENDING";
    result.steps.push({ step: "stationGroups", action: "CREATED_OR_UPDATED", count: Number(stationGroups.count || 0) });
}

async function ensureDispatchPlans(plan, result, source) {
    const groupCount = await ExecutionStationGroup.countDocuments({ executionPlanId: plan._id, isActive: true });
    if (groupCount <= 0) {
        result.warnings.push("Dispatch plans not created because no execution station groups exist.");
        result.steps.push({ step: "dispatchPlans", action: "SKIPPED", reason: "NO_STATION_GROUPS" });
        return null;
    }

    const existingCount = await ExecutionDispatchPlan.countDocuments({ executionPlanId: plan._id, isActive: true });
    if (existingCount > 0) {
        result.steps.push({ step: "dispatchPlans", action: "EXISTS", count: existingCount });
        return null;
    }

    const dispatch = await createDispatchPlansForExecutionPlan({
        planId: plan._id,
        source: `task-guarantee:${source}`,
    });
    result.steps.push({
        step: "dispatchPlans",
        action: "CREATED_OR_UPDATED",
        count: Number(dispatch?.dispatchPlans?.count || dispatch?.dispatchPlans?.summary?.planCount || 0),
        planStatus: dispatch?.planStatus || "",
    });
    return dispatch;
}

async function ensureRoutePlans(plan, result, source) {
    const transportDispatchCount = await ExecutionDispatchPlan.countDocuments({
        executionPlanId: plan._id,
        isActive: true,
        dispatchMode: "TRANSPORT",
        transportRequired: true,
        status: { $ne: "CANCELLED" },
    });

    if (transportDispatchCount <= 0) {
        result.steps.push({ step: "routePlans", action: "SKIPPED", reason: "NO_TRANSPORT_DISPATCH_PLANS" });
        return null;
    }

    const routes = await createTransportRoutePlansForExecutionPlan({
        planId: plan._id,
        source: `task-guarantee:${source}`,
        includeAssigned: true,
    });

    result.steps.push({
        step: "routePlans",
        action: "ENSURED",
        count: Number(routes?.routePlanning?.summary?.routePlanCount || routes?.routePlanning?.count || 0),
        plannedCount: Number(routes?.routePlanning?.summary?.plannedCount || 0),
        attentionRequiredCount: Number(routes?.routePlanning?.summary?.attentionRequiredCount || 0),
    });

    if (Number(routes?.routePlanning?.summary?.attentionRequiredCount || 0) > 0) {
        result.warnings.push(...(routes?.routePlanning?.summary?.warnings || []));
    }

    return routes;
}

async function ensureLabourReadiness(plan, result, source) {
    const dispatchCount = await ExecutionDispatchPlan.countDocuments({ executionPlanId: plan._id, isActive: true });
    if (dispatchCount <= 0) {
        result.warnings.push("Labour readiness tasks not created because no dispatch plans exist.");
        result.steps.push({ step: "labourReadiness", action: "SKIPPED", reason: "NO_DISPATCH_PLANS" });
        return null;
    }

    const labour = await createLabourReadinessTasksForExecutionPlan({
        planId: plan._id,
        source: `task-guarantee:${source}`,
    });
    result.steps.push({
        step: "labourReadiness",
        action: "ENSURED",
        count: Number(labour?.labourReadiness?.count || labour?.labourReadiness?.summary?.createdOrUpdated || 0),
        planStatus: labour?.planStatus || "",
    });
    return labour;
}

async function ensureTransport(plan, result, source) {
    const transportTaskCount = await LabourReadinessTask.countDocuments({ executionPlanId: plan._id, isActive: true, dispatchMode: "TRANSPORT" });
    if (transportTaskCount <= 0) {
        result.steps.push({ step: "transportTrips", action: "SKIPPED", reason: "NO_TRANSPORT_TASKS" });
        return null;
    }

    const trips = await createTransportTrips({
        workOrderId: plan.workOrderId,
        poolId: plan.poolId,
        executionPlanId: plan._id,
        source: `task-guarantee:${source}`,
    });
    result.steps.push({
        step: "transportTrips",
        action: "ENSURED",
        count: Number(trips?.count || trips?.summary?.transportTrips || 0),
        attentionRequiredCount: Number(trips?.summary?.attentionRequiredCount || 0),
    });
    return trips;
}

async function countActiveWorkerJobs(plan) {
    if (!plan.poolId) return 0;
    return WorkerJob.countDocuments({
        workOrderId: plan.workOrderId,
        poolId: plan.poolId,
        isActive: true,
        status: { $in: ["ASSIGNED", "ACCEPTED", "REACHED_SITE", "CHECKED_IN", "WORK_STARTED"] },
    });
}

async function ensureWorkerJobs(plan, result, source, { forceCrewLock = false } = {}) {
    if (!plan.poolId) {
        result.warnings.push("WorkerJobs not created because poolId is missing on OperationExecutionPlan.");
        result.steps.push({ step: "workerJobs", action: "SKIPPED", reason: "POOL_MISSING" });
        return null;
    }

    const existingCount = await countActiveWorkerJobs(plan);
    if (existingCount > 0) {
        result.steps.push({ step: "workerJobs", action: "EXISTS", count: existingCount });
        return { locked: false, workerJobCount: existingCount };
    }

    const pool = await WorkerPool.findById(plan.poolId).lean();
    if (!pool) {
        result.warnings.push("WorkerJobs not created because WorkerPool was not found.");
        result.steps.push({ step: "workerJobs", action: "SKIPPED", reason: "POOL_NOT_FOUND" });
        return null;
    }

    const lockResult = await autoLockSingleWorkerPool({
        poolId: plan.poolId,
        source: `task-guarantee:${source}`,
        allowPartialAtCrewLock: true,
        forcePartial: Boolean(forceCrewLock),
    });

    const afterCount = await countActiveWorkerJobs(plan);
    result.steps.push({
        step: "workerJobs",
        action: lockResult?.locked ? "CREW_LOCKED_AND_JOBS_CREATED" : "WAITING_FOR_CREW_LOCK",
        count: afterCount,
        lockReason: lockResult?.lockReason || lockResult?.reason || "",
        forceLock: Boolean(lockResult?.forceLock),
        shortages: lockResult?.shortages || [],
    });

    if (!lockResult?.locked && afterCount <= 0) {
        result.warnings.push(
            lockResult?.reason === "WAITING_FOR_FULL_CREW_OR_CREW_LOCK_TIME"
                ? "WorkerJobs are waiting because the pool is partial and crewLockAt has not arrived yet."
                : `WorkerJobs are not ready: ${lockResult?.reason || "crew lock did not run"}`
        );
    }

    return { ...lockResult, workerJobCount: afterCount };
}

async function ensureSupervisor(plan, result, source) {
    const assignmentResult = await ensureExecutionSupervisorAssigned({
        executionPlanId: plan._id,
        workOrderId: plan.workOrderId,
        poolId: plan.poolId,
        source: `OPS13C_TASK_GUARANTEE:${source}`,
    });
    result.steps.push({
        step: "executionSupervisor",
        action: assignmentResult?.assignment ? "ENSURED" : "SKIPPED",
        assignmentId: assignmentResult?.assignment?._id || null,
        status: assignmentResult?.assignment?.status || assignmentResult?.reason || "",
    });

    const assignment = assignmentResult?.assignment?._id
        ? assignmentResult.assignment
        : await ExecutionSupervisorAssignment.findOne({ workOrderId: plan.workOrderId, isActive: true, status: { $ne: "CANCELLED" } }).sort({ createdAt: -1 });

    if (!assignment?._id) return null;

    const reports = await ensureSupervisorDailyReportsForExecutionSupervisor(assignment._id);
    result.steps.push({
        step: "supervisorDailyReports",
        action: "ENSURED",
        count: Number(reports?.count || 0),
    });
    return reports;
}

export async function ensureExecutionPlanRoleTasks({ planId, workOrderId, source = "manual", actorStaffId = null, forceCrewLock = false } = {}) {
    const plan = await findPlan({ planId, workOrderId });
    const result = {
        success: true,
        planId: plan._id,
        workOrderId: plan.workOrderId,
        poolId: plan.poolId || null,
        source,
        generatedAt: new Date(),
        steps: [],
        warnings: [],
        errors: [],
        before: await loadDiagnostics(plan),
        after: null,
    };

    try {
        await ensureSupervisor(plan, result, source);
    } catch (error) {
        result.errors.push({ step: "executionSupervisor", message: normalizeError(error) });
    }

    try {
        await ensureWorkerJobs(plan, result, source, { forceCrewLock });
    } catch (error) {
        result.errors.push({ step: "workerJobs", message: normalizeError(error) });
    }

    try {
        await ensureStationGroups(plan, result, source);
    } catch (error) {
        result.errors.push({ step: "stationGroups", message: normalizeError(error) });
    }

    try {
        await ensureDispatchPlans(plan, result, source);
    } catch (error) {
        result.errors.push({ step: "dispatchPlans", message: normalizeError(error) });
    }

    try {
        await ensureRoutePlans(plan, result, source);
    } catch (error) {
        result.errors.push({ step: "routePlans", message: normalizeError(error) });
    }

    try {
        await ensureLabourReadiness(plan, result, source);
    } catch (error) {
        result.errors.push({ step: "labourReadiness", message: normalizeError(error) });
    }

    try {
        await ensureTransport(plan, result, source);
    } catch (error) {
        result.errors.push({ step: "transportTrips", message: normalizeError(error) });
    }

    try {
        await ensureSupervisor(plan, result, `${source}:after-readiness`);
    } catch (error) {
        result.errors.push({ step: "supervisorDailyReports", message: normalizeError(error) });
    }

    const freshPlan = await OperationExecutionPlan.findById(plan._id);
    if (freshPlan) {
        freshPlan.lastAttemptAt = new Date();
        freshPlan.nextRetryAt = result.errors.length ? new Date(Date.now() + 30 * 60 * 1000) : null;
        freshPlan.meta.lastError = result.errors.map((item) => `${item.step}: ${item.message}`).join(" | ");
        freshPlan.meta.createdByEvent = freshPlan.meta.createdByEvent || source;
        if (!result.errors.length && freshPlan.status !== "ATTENTION_REQUIRED") {
            freshPlan.status = "LABOUR_READINESS_READY";
        }
        await freshPlan.save();
    }

    result.after = await loadDiagnostics(await OperationExecutionPlan.findById(plan._id).lean());
    result.ready = result.errors.length === 0 && result.after.labourReadinessTasks.count > 0;
    result.message = result.ready
        ? "Execution role tasks are ready."
        : "Execution task guarantee completed with missing data. Check warnings/errors.";

    return result;
}

export async function runTodayExecutionTaskGuaranteeJob({ limit = 25, source = "cron" } = {}) {
    const plans = await OperationExecutionPlan.find({
        isActive: true,
        status: { $in: ACTIVE_PLAN_STATUSES },
    })
        .sort({ updatedAt: 1 })
        .limit(Math.max(1, Number(limit || 25)));

    const summary = {
        success: true,
        source,
        checked: plans.length,
        ready: 0,
        attention: 0,
        failed: 0,
        details: [],
    };

    for (const plan of plans) {
        try {
            const result = await ensureExecutionPlanRoleTasks({ planId: plan._id, source, forceCrewLock: false });
            if (result.ready) summary.ready += 1;
            else summary.attention += 1;
            summary.details.push({
                planId: plan._id,
                workOrderId: plan.workOrderId,
                ready: result.ready,
                errors: result.errors,
                after: result.after,
            });
        } catch (error) {
            summary.failed += 1;
            summary.details.push({
                planId: plan._id,
                workOrderId: plan.workOrderId,
                ready: false,
                errors: [{ step: "job", message: normalizeError(error) }],
            });
        }
    }

    return summary;
}
