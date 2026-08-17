import WorkOrder from "../../models/workOrder/WorkOrder.js";
import ExecutionHealthScore from "../../models/intelligence/ExecutionHealthScore.js";
import RiskAlert from "../../models/intelligence/RiskAlert.js";
import DemandForecastSnapshot from "../../models/intelligence/DemandForecastSnapshot.js";
import SlotCapacitySnapshot from "../../models/intelligence/SlotCapacitySnapshot.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";

const ACTIVE_STATUSES = [
    "READY_FOR_WORKER_ASSIGNMENT",
    "WORKER_POOL_LIVE",
    "WORKER_ASSIGNMENT_IN_PROGRESS",
    "IN_PROGRESS",
];

export async function getAdminIntelligenceOverview() {
    const [
        workOrders,
        healthRows,
        activeRisks,
        forecasts,
        capacityRows,
        plans,
        pools,
        workerJobs,
    ] = await Promise.all([
        WorkOrder.find({ status: { $in: ACTIVE_STATUSES } })
            .sort({ updatedAt: -1 })
            .lean(),

        ExecutionHealthScore.find({})
            .sort({ healthScore: 1 })
            .lean(),

        RiskAlert.find({ isResolved: false })
            .sort({ severity: -1, createdAt: -1 })
            .limit(20)
            .lean(),

        DemandForecastSnapshot.find({})
            .sort({ generatedAt: -1 })
            .limit(12)
            .lean(),

        SlotCapacitySnapshot.find({})
            .sort({ dateKey: 1, cityKey: 1 })
            .limit(20)
            .lean(),

        WorkerRequirementPlan.find({ isActive: true }).lean(),

        WorkerPool.find({ isActive: true }).lean(),

        WorkerJob.find({ isActive: true }).lean(),
    ]);

    const healthMap = new Map(
        healthRows.map((row) => [String(row.workOrderId), row])
    );

    const planMap = new Map(
        plans.map((row) => [String(row.workOrderId), row])
    );

    const poolMap = new Map(
        pools.map((row) => [String(row.workOrderId), row])
    );

    const jobsByWorkOrder = workerJobs.reduce((map, job) => {
        const key = String(job.workOrderId);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(job);
        return map;
    }, new Map());

    const workOrderRows = workOrders.map((order) => {
        const key = String(order._id);
        const health = healthMap.get(key);
        const plan = planMap.get(key);
        const pool = poolMap.get(key);
        const jobs = jobsByWorkOrder.get(key) || [];

        return {
            workOrderId: order._id,
            workOrderNo: order.workOrderNo,
            status: order.status,
            title:
                order.workTypeSnapshot?.title ||
                order.categorySnapshot?.name ||
                "Work Order",
            city: order.addressSnapshot?.city || "",
            area: order.addressSnapshot?.area || "",
            healthScore: health?.healthScore || 0,
            healthStatus: health?.healthStatus || "WATCH",
            activeRiskCount: health?.activeRiskCount || 0,
            workersRequired: plan?.summary?.totalWorkersRequired || 0,
            workersFilled: plan?.summary?.totalWorkersFilled || 0,
            poolStatus: pool?.status || "",
            assignedWorkers: jobs.length,
            completedWorkers: jobs.filter((job) => job.status === "WORK_COMPLETED").length,
        };
    });

    const criticalOrders = workOrderRows.filter(
        (row) => row.healthStatus === "CRITICAL"
    ).length;

    const riskOrders = workOrderRows.filter(
        (row) => row.healthStatus === "RISK"
    ).length;

    const totalRequiredWorkers = plans.reduce(
        (sum, plan) => sum + Number(plan.summary?.totalWorkersRequired || 0),
        0
    );

    const totalFilledWorkers = plans.reduce(
        (sum, plan) => sum + Number(plan.summary?.totalWorkersFilled || 0),
        0
    );

    return {
        summary: {
            activeWorkOrders: workOrders.length,
            criticalOrders,
            riskOrders,
            activeRisks: activeRisks.length,
            totalRequiredWorkers,
            totalFilledWorkers,
            workerShortage: Math.max(totalRequiredWorkers - totalFilledWorkers, 0),
        },

        workOrders: workOrderRows,

        risks: activeRisks.map((risk) => ({
            id: risk._id,
            workOrderId: risk.workOrderId,
            cityKey: risk.cityKey,
            type: risk.riskType,
            severity: risk.severity,
            title: risk.title,
            description: risk.description,
            recommendation: risk.recommendation,
            detectedAt: risk.detectedAt,
        })),

        demandForecasts: forecasts.map((row) => ({
            id: row._id,
            cityKey: row.cityKey,
            windowDays: row.windowDays,
            forecastStatus: row.forecastStatus,
            totalRequiredWorkers: row.totalRequiredWorkers,
            totalAvailableWorkers: row.totalAvailableWorkers,
            totalShortageWorkers: row.totalShortageWorkers,
            generatedAt: row.generatedAt,
        })),

        slotCapacity: capacityRows.map((row) => ({
            id: row._id,
            cityKey: row.cityKey,
            dateKey: row.dateKey,
            utilizationPercent: row.utilizationPercent || 0,
            totalWorkers: row.totalWorkers || 0,
            totalAvailableWorkers: row.totalAvailableWorkers || 0,
            totalBookedWorkers: row.totalBookedWorkers || 0,
            isSlotOpen: row.isSlotOpen,
        })),
    };
}