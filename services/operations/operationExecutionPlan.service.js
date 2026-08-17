import mongoose from "mongoose";
import WorkOrder from "../../models/workOrder/WorkOrder.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import OperationExecutionPlan from "../../models/operations/OperationExecutionPlan.js";
import { buildExecutionStationGroups } from "./executionStationGrouping.service.js";
import { createDispatchPlansForExecutionPlan } from "./executionDispatchPlan.service.js";
import { ensureExecutionSupervisorAssigned } from "./executionSupervisorAssignment.service.js";
import { ensureExecutionPlanRoleTasks } from "./executionTaskGuarantee.service.js";

function asObjectId(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function cleanText(value) {
    return String(value || "").trim();
}

function makeSiteSnapshot(workOrder = {}, pool = null) {
    const poolSite = pool?.siteSnapshot || {};
    const address = workOrder?.siteAddress || workOrder?.addressSnapshot || workOrder?.address || {};
    const location = workOrder?.location || {};

    const latitude = Number(poolSite.latitude ?? address.latitude ?? location.latitude);
    const longitude = Number(poolSite.longitude ?? address.longitude ?? location.longitude);

    return {
        name: cleanText(poolSite.name || workOrder.workTitle || workOrder.workOrderNo || "Assigned Site"),
        address: cleanText(poolSite.address || address.fullAddress || address.address || workOrder.address || ""),
        area: cleanText(poolSite.area || address.label || address.landmark || ""),
        city: cleanText(poolSite.city || address.city || ""),
        latitude: Number.isFinite(latitude) ? latitude : null,
        longitude: Number.isFinite(longitude) ? longitude : null,
        radiusMeters: Number(poolSite.radiusMeters || poolSite.radiusM || 100),
    };
}

function normalizeSlot(slot = {}) {
    return {
        dateKey: cleanText(slot.dateKey),
        cityKey: cleanText(slot.cityKey || "PUNE"),
        stationKey: cleanText(slot.stationKey),
        slotKey: cleanText(slot.slotKey || "START_DATE"),
        startTime: cleanText(slot.startTime),
        endTime: cleanText(slot.endTime),
        display: cleanText(slot.display),
    };
}

async function resolveWorkOrderAndPool({ workOrderId, poolId }) {
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);

    let workOrder = workOrderObjectId ? await WorkOrder.findById(workOrderObjectId) : null;
    let pool = poolObjectId ? await WorkerPool.findById(poolObjectId) : null;

    if (!pool && workOrder?.workerPoolId) {
        pool = await WorkerPool.findById(workOrder.workerPoolId);
    }

    if (!pool && workOrder?._id) {
        pool = await WorkerPool.findOne({ workOrderId: workOrder._id, isActive: true }).sort({ createdAt: -1 });
    }

    if (!workOrder && pool?.workOrderId) {
        workOrder = await WorkOrder.findById(pool.workOrderId);
    }

    if (!workOrder) {
        const err = new Error("WorkOrder not found for execution plan.");
        err.statusCode = 404;
        throw err;
    }

    return { workOrder, pool };
}

export async function startExecutionAfterRemainingPayment({
    workOrderId,
    poolId = null,
    paymentId = "",
    slot = {},
    source = "REMAINING_PAYMENT_VERIFIED",
} = {}) {
    const { workOrder, pool } = await resolveWorkOrderAndPool({ workOrderId, poolId });
    const selectedSlot = normalizeSlot(slot?.dateKey ? slot : workOrder.remainingPayment?.selectedSlot || {});
    const now = new Date();

    const plan = await OperationExecutionPlan.findOneAndUpdate(
        { workOrderId: workOrder._id, isActive: true },
        {
            $set: {
                workOrderId: workOrder._id,
                poolId: pool?._id || null,
                clientId: workOrder.clientId || null,
                payment: {
                    remainingPaymentStatus: workOrder.remainingPayment?.status || "PAID",
                    remainingPaymentId: paymentId || workOrder.remainingPayment?.razorpayPaymentId || "",
                    remainingPaidAt: workOrder.remainingPayment?.paidAt || now,
                },
                selectedSlot,
                siteSnapshot: makeSiteSnapshot(workOrder, pool),
                status: pool?._id ? "WAITING_FOR_CREW_LOCK" : "WAITING_FOR_WORKER_POOL",
                executionLockedAt: now,
                nextRetryAt: now,
                "meta.source": "OPS3_REMAINING_PAYMENT_TRIGGER",
                "meta.createdByEvent": source,
                "meta.lastError": "",
                isActive: true,
            },
            $setOnInsert: {
                retryCount: 0,
            },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const executionSupervisor = await ensureExecutionSupervisorAssigned({
        executionPlanId: plan._id,
        workOrderId: workOrder._id,
        poolId: pool?._id || null,
        source: "OPS13A_REMAINING_PAYMENT_TRIGGER",
    });

    const grouping = await tryCreateStationGroupsForExecutionPlan({ planId: plan._id, source: "payment-trigger" });
    const roleTasks = await ensureExecutionPlanRoleTasks({
        planId: plan._id,
        source: "remaining-payment-auto-ensure",
    }).catch((error) => ({ success: false, message: error.message || String(error) }));

    return {
        success: true,
        plan: await OperationExecutionPlan.findById(plan._id).lean(),
        executionSupervisor,
        grouping,
        roleTasks,
    };
}

export async function tryCreateStationGroupsForExecutionPlan({ planId, source = "manual" } = {}) {
    const plan = await OperationExecutionPlan.findById(planId);
    if (!plan || !plan.isActive) {
        return { success: false, reason: "Execution plan not found" };
    }

    const poolId = plan.poolId;
    const workOrderId = plan.workOrderId;
    const now = new Date();

    if (!poolId) {
        plan.status = "WAITING_FOR_WORKER_POOL";
        plan.lastAttemptAt = now;
        plan.nextRetryAt = new Date(now.getTime() + 60 * 1000);
        plan.retryCount += 1;
        plan.meta.lastError = "WorkerPool is not created yet.";
        await plan.save();
        return { success: true, ready: false, reason: "WAITING_FOR_WORKER_POOL" };
    }

    const pool = await WorkerPool.findById(poolId).lean();
    if (!pool) {
        plan.status = "WAITING_FOR_WORKER_POOL";
        plan.lastAttemptAt = now;
        plan.nextRetryAt = new Date(now.getTime() + 60 * 1000);
        plan.retryCount += 1;
        plan.meta.lastError = "WorkerPool not found.";
        await plan.save();
        return { success: true, ready: false, reason: "WORKER_POOL_NOT_FOUND" };
    }

    const workerJobCount = await WorkerJob.countDocuments({
        workOrderId,
        poolId,
        isActive: true,
        status: { $in: ["ASSIGNED", "ACCEPTED", "REACHED_SITE", "CHECKED_IN", "WORK_STARTED"] },
    });

    if (workerJobCount <= 0) {
        plan.status = "WAITING_FOR_CREW_LOCK";
        plan.lastAttemptAt = now;
        plan.nextRetryAt = new Date(now.getTime() + 60 * 1000);
        plan.retryCount += 1;
        plan.meta.lastError = "WorkerJobs are not created yet. Waiting for crew lock.";
        await plan.save();
        return { success: true, ready: false, reason: "WAITING_FOR_CREW_LOCK", workerJobCount };
    }

    try {
        plan.status = "STATION_GROUPING_PENDING";
        plan.lastAttemptAt = now;
        plan.retryCount += 1;
        plan.meta.lastError = "";
        await plan.save();

        const result = await buildExecutionStationGroups({
            workOrderId,
            poolId,
            persist: true,
        });

        const warnings = [];
        for (const group of result.groups || []) {
            warnings.push(...(group.meta?.warnings || []));
        }

        plan.stationGrouping = {
            groupCount: Number(result.count || 0),
            totalWorkers: Number(result.summary?.totalWorkers || 0),
            missingStationAssignment: Number(result.summary?.missingStationAssignment || 0),
            warnings: [...new Set(warnings)],
        };

        plan.crewLockedAt = pool.lockedAt || plan.crewLockedAt || now;
        plan.stationGroupedAt = now;
        plan.status =
            Number(result.summary?.missingStationAssignment || 0) > 0 || warnings.length
                ? "ATTENTION_REQUIRED"
                : "DISPATCH_PLANNING_PENDING";
        plan.meta.lastError = "";
        plan.nextRetryAt = plan.status === "ATTENTION_REQUIRED" ? null : new Date();
        await plan.save();

        let dispatchPlanning = null;
        if (plan.status !== "ATTENTION_REQUIRED") {
            dispatchPlanning = await createDispatchPlansForExecutionPlan({
                planId: plan._id,
                source: `station-grouping:${source}`,
            });
        }

        return {
            success: true,
            ready: true,
            source,
            workerJobCount,
            stationGroups: result,
            dispatchPlanning,
            planStatus: dispatchPlanning?.planStatus || plan.status,
        };
    } catch (err) {
        plan.status = "ATTENTION_REQUIRED";
        plan.lastAttemptAt = now;
        plan.nextRetryAt = new Date(now.getTime() + 60 * 1000);
        plan.meta.lastError = err?.message || String(err);
        await plan.save();

        return {
            success: false,
            ready: false,
            reason: "STATION_GROUPING_FAILED",
            error: err?.message || String(err),
        };
    }
}

export async function handleCrewLockedForExecution({ workOrderId, poolId } = {}) {
    const { workOrder, pool } = await resolveWorkOrderAndPool({ workOrderId, poolId });

    let plan = await OperationExecutionPlan.findOne({ workOrderId: workOrder._id, isActive: true });

    if (!plan) {
        const startResult = await startExecutionAfterRemainingPayment({
            workOrderId: workOrder._id,
            poolId: pool?._id,
            slot: workOrder.remainingPayment?.selectedSlot || {},
            paymentId: workOrder.remainingPayment?.razorpayPaymentId || "",
            source: "CREW_LOCKED_WITHOUT_PLAN",
        });
        return startResult;
    }

    plan.poolId = pool?._id || plan.poolId || null;

    await ensureExecutionSupervisorAssigned({
        executionPlanId: plan._id,
        workOrderId: workOrder._id,
        poolId: pool?._id || plan.poolId || null,
        source: "OPS13A_CREW_LOCK",
    });

    plan.status = "STATION_GROUPING_PENDING";
    plan.crewLockedAt = new Date();
    plan.nextRetryAt = new Date();
    plan.meta.lastError = "";
    await plan.save();

    const grouping = await tryCreateStationGroupsForExecutionPlan({ planId: plan._id, source: "crew-lock" });
    const roleTasks = await ensureExecutionPlanRoleTasks({
        planId: plan._id,
        source: "crew-lock-auto-ensure",
    }).catch((error) => ({ success: false, message: error.message || String(error) }));

    return {
        success: true,
        plan: await OperationExecutionPlan.findById(plan._id).lean(),
        grouping,
        roleTasks,
    };
}

export async function runPendingExecutionPlanJob({ limit = 25, source = "cron" } = {}) {
    const now = new Date();
    const plans = await OperationExecutionPlan.find({
        isActive: true,
        status: { $in: ["PAYMENT_COMPLETED", "WAITING_FOR_WORKER_POOL", "WAITING_FOR_CREW_LOCK", "STATION_GROUPING_PENDING", "DISPATCH_PLANNING_PENDING"] },
        $or: [
            { nextRetryAt: null },
            { nextRetryAt: { $exists: false } },
            { nextRetryAt: { $lte: now } },
        ],
    })
        .sort({ updatedAt: 1 })
        .limit(limit);

    const summary = {
        checked: plans.length,
        ready: 0,
        waiting: 0,
        failed: 0,
        details: [],
    };

    for (const plan of plans) {
        const result = await tryCreateStationGroupsForExecutionPlan({ planId: plan._id, source });
        if (result.ready) summary.ready += 1;
        else if (result.success) summary.waiting += 1;
        else summary.failed += 1;
        summary.details.push({
            planId: plan._id,
            workOrderId: plan.workOrderId,
            poolId: plan.poolId,
            status: result.planStatus || result.reason || "UNKNOWN",
            error: result.error || "",
        });
    }

    return summary;
}

export async function getOperationExecutionPlans({ workOrderId, poolId, status } = {}) {
    const query = { isActive: true };
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);

    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;
    if (status) query.status = status;

    const plans = await OperationExecutionPlan.find(query).sort({ createdAt: -1 }).lean();

    return {
        success: true,
        count: plans.length,
        plans,
    };
}
