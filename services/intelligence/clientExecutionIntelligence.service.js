import WorkOrder from "../../models/workOrder/WorkOrder.js";
import WorkOrderProgress from "../../models/intelligence/WorkOrderProgress.js";
import PackageProgress from "../../models/intelligence/PackageProgress.js";
import ExecutionHealthScore from "../../models/intelligence/ExecutionHealthScore.js";
import RiskAlert from "../../models/intelligence/RiskAlert.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import SupervisorTask from "../../models/workOrder/SupervisorTask.js";

function safeNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function sumRoles(pool, key) {
    return (pool?.roles || []).reduce(
        (total, role) => total + safeNumber(role?.[key]),
        0
    );
}

function mapWorkerStatusSummary({ jobs = [], pool = null, participations = [] }) {
    const poolSummary = pool?.summary || {};

    const totalRequiredWorkers =
        safeNumber(poolSummary.totalRequiredWorkers) ||
        sumRoles(pool, "requiredWorkers");

    const totalSelectedWorkers =
        safeNumber(poolSummary.totalSelectedWorkers) ||
        participations.filter((p) => String(p.status || "") === "SELECTED").length;

    const totalStandbyWorkers =
        safeNumber(poolSummary.totalStandbyWorkers) ||
        participations.filter((p) => String(p.status || "") === "STANDBY").length;

    const totalJoinedWorkers =
        safeNumber(poolSummary.totalJoinedWorkers) ||
        participations.filter((p) => ["SELECTED", "STANDBY", "LOCKED"].includes(String(p.status || ""))).length;

    const totalAcceptedWorkers =
        safeNumber(poolSummary.totalAcceptedWorkers) ||
        totalJoinedWorkers;

    const totalLockedWorkers =
        safeNumber(poolSummary.totalLockedWorkers) ||
        participations.filter((p) => String(p.status || "") === "LOCKED").length;

    const totalAssignedWorkers = Math.max(
        jobs.length,
        totalSelectedWorkers,
        totalLockedWorkers
    );

    const reachedSite = jobs.filter((j) =>
        ["REACHED_SITE", "WORK_STARTED", "WORK_COMPLETED", "CHECKED_IN", "CHECKED_OUT"].includes(String(j.status || ""))
    ).length;

    const working = jobs.filter((j) =>
        ["WORK_STARTED", "CHECKED_IN"].includes(String(j.status || ""))
    ).length;

    const completed = jobs.filter((j) =>
        ["WORK_COMPLETED", "CHECKED_OUT", "DAY_COMPLETED"].includes(String(j.status || ""))
    ).length;

    return {
        // Client UI aliases
        totalRequiredWorkers,
        requiredWorkers: totalRequiredWorkers,
        totalAssignedWorkers,
        assignedWorkers: totalAssignedWorkers,

        totalJoinedWorkers,
        joinedWorkers: totalJoinedWorkers,
        totalAcceptedWorkers,
        accepted: totalAcceptedWorkers,
        selectedWorkers: totalSelectedWorkers,
        totalSelectedWorkers,
        standbyWorkers: totalStandbyWorkers,
        totalStandbyWorkers,
        lockedWorkers: totalLockedWorkers,
        totalLockedWorkers,

        reachedSite,
        working,
        completed,

        roles: (pool?.roles || []).map((role) => ({
            roleKey: role.roleKey,
            roleName: role.roleName,
            requiredWorkers: safeNumber(role.requiredWorkers),
            offeredWorkers: safeNumber(role.offeredWorkers),
            acceptedWorkers: safeNumber(role.acceptedWorkers),
            joinedWorkers: safeNumber(role.joinedWorkers),
            selectedWorkers: safeNumber(role.selectedWorkers),
            standbyWorkers: safeNumber(role.standbyWorkers),
            lockedWorkers: safeNumber(role.lockedWorkers),
            status: role.status || "",
        })),
    };
}

function getClientExecutionStage(workOrder, progress, health) {
    const status = String(workOrder?.status || "");

    if (status === "COMPLETED") return "COMPLETED";
    if (progress?.status === "IN_PROGRESS") return "EXECUTION_IN_PROGRESS";
    if (status === "WORKER_POOL_LIVE") return "WORKER_POOL_LIVE";
    if (status === "WORKER_ASSIGNMENT_IN_PROGRESS") return "WORKER_ASSIGNMENT";
    if (status === "READY_FOR_WORKER_ASSIGNMENT") return "READY_FOR_WORKERS";
    if (health?.healthStatus === "CRITICAL") return "EXECUTION_RISK";

    return "PRE_EXECUTION";
}

export async function getClientExecutionIntelligence({ workOrderId, clientId }) {
    const workOrder = await WorkOrder.findOne({
        _id: workOrderId,
        clientId,
    }).lean();

    if (!workOrder) {
        const error = new Error("Work order not found.");
        error.statusCode = 404;
        throw error;
    }

    const [
        progress,
        packageProgress,
        health,
        risks,
        workerJobs,
        workerPool,
        participations,
        supervisorTask,
    ] = await Promise.all([
        WorkOrderProgress.findOne({ workOrderId }).lean(),

        PackageProgress.find({
            workOrderId,
            isActive: true,
        })
            .sort({ packageTitle: 1 })
            .lean(),

        ExecutionHealthScore.findOne({ workOrderId }).lean(),

        RiskAlert.find({
            workOrderId,
            isResolved: false,
        })
            .sort({ severity: -1, createdAt: -1 })
            .lean(),

        WorkerJob.find({
            workOrderId,
            isActive: true,
        }).lean(),

        WorkerPool.findOne({
            workOrderId,
            isActive: true,
        }).lean(),

        WorkerPoolParticipation.find({
            workOrderId,
            isActive: true,
        }).lean(),

        SupervisorTask.findOne({
            workOrderId,
            isActive: true,
        }).lean(),
    ]);

    return {
        workOrder: {
            id: workOrder._id,
            workOrderNo: workOrder.workOrderNo,
            status: workOrder.status,
            title:
                workOrder.workTypeSnapshot?.title ||
                workOrder.categorySnapshot?.name ||
                "Work Order",
            categoryName: workOrder.categorySnapshot?.name || "",
            workTypeName: workOrder.workTypeSnapshot?.title || "",
            site: {
                address: workOrder.addressSnapshot?.fullAddress || "",
                area:
                    workOrder.addressSnapshot?.area ||
                    workOrder.addressSnapshot?.city ||
                    "",
                city: workOrder.addressSnapshot?.city || "",
            },
        },

        stage: getClientExecutionStage(workOrder, progress, health),

        progress: {
            status: progress?.status || "NOT_STARTED",
            progressPercent: progress?.progressPercent || 0,
            totalWorkersRequired: progress?.totalWorkersRequired || 0,
            totalWorkersAssigned: progress?.totalWorkersAssigned || 0,
            totalWorkersCompleted: progress?.totalWorkersCompleted || 0,
            lastCalculatedAt: progress?.lastCalculatedAt || null,
        },

        packages: packageProgress.map((pkg) => ({
            packageId: pkg.packageId,
            title: pkg.packageTitle,
            type: pkg.packageType,
            tradeKey: pkg.tradeKey,
            status: pkg.status,
            progressPercent: pkg.progressPercent || 0,
            workersRequired: pkg.totalWorkersRequired || 0,
            workersAssigned: pkg.totalWorkersAssigned || 0,
            workersCompleted: pkg.totalWorkersCompleted || 0,
        })),

        workerSummary: mapWorkerStatusSummary({
            jobs: workerJobs,
            pool: workerPool,
            participations,
        }),

        supervisor: {
            taskId: supervisorTask?._id || null,
            status: supervisorTask?.status || "",
            activeStep: supervisorTask?.activeStep || "",
            reachedAt: supervisorTask?.reachedAt || null,
        },

        health: {
            score: health?.healthScore || 0,
            status: health?.healthStatus || "WATCH",
            activeRiskCount: health?.activeRiskCount || risks.length,
            lastCalculatedAt: health?.lastCalculatedAt || null,
        },

        risks: risks.map((risk) => ({
            id: risk._id,
            type: risk.riskType,
            severity: risk.severity,
            title: risk.title,
            description: risk.description,
            recommendation: risk.recommendation,
            detectedAt: risk.detectedAt,
        })),
    };
}