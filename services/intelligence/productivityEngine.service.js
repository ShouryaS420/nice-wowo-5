import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerProductivityLog from "../../models/intelligence/WorkerProductivityLog.js";
import SupervisorProductivityLog from "../../models/intelligence/SupervisorProductivityLog.js";
import WorkerPerformanceProfile from "../../models/intelligence/WorkerPerformanceProfile.js";
import SupervisorTask from "../../models/workOrder/SupervisorTask.js";

function todayKey(date = new Date()) {
    return new Date(date).toISOString().slice(0, 10);
}

function clamp(value, min = 0, max = 100) {
    return Math.max(min, Math.min(max, Math.round(Number(value || 0))));
}

function calculateProductivityScore(actualQty, plannedQty) {
    if (!plannedQty) return actualQty > 0 ? 70 : 0;
    return clamp((Number(actualQty || 0) / Number(plannedQty || 1)) * 100);
}

function calculateAttendanceScore(status) {
    if (status === "PRESENT") return 100;
    if (status === "LATE") return 75;
    if (status === "HALF_DAY") return 50;
    if (status === "ABSENT") return 0;
    return 40;
}

function calculateQualityScore({ qualityIssues = 0, reworkRequired = false }) {
    let score = 100;
    score -= Number(qualityIssues || 0) * 15;
    if (reworkRequired) score -= 30;
    return clamp(score);
}

async function refreshWorkerPerformanceProfile(workerId) {
    const logs = await WorkerProductivityLog.find({ workerId })
        .sort({ dateKey: -1 })
        .limit(30)
        .lean();

    if (!logs.length) return null;

    const avg = (key) =>
        Math.round(
            logs.reduce((sum, item) => sum + Number(item[key] || 0), 0) /
            logs.length
        );

    const attendanceScore = avg("attendanceScore");
    const productivityScore = avg("productivityScore");
    const qualityScore = avg("qualityScore");

    const reliabilityScore = Math.round(
        attendanceScore * 0.45 + productivityScore * 0.3 + qualityScore * 0.25
    );

    const overallScore = Math.round(
        attendanceScore * 0.3 +
        productivityScore * 0.35 +
        qualityScore * 0.2 +
        reliabilityScore * 0.15
    );

    return WorkerPerformanceProfile.findOneAndUpdate(
        { workerId },
        {
            $set: {
                attendanceScore,
                productivityScore,
                qualityScore,
                reliabilityScore,
                overallScore,
                lastCalculatedAt: new Date(),
                isActive: true,
            },
            $inc: {
                totalWorkDays: 1,
            },
        },
        { new: true, upsert: true, runValidators: true }
    );
}

export async function upsertWorkerProductivityLog({
    workerJobId,
    plannedQty = 0,
    actualQty = 0,
    unit = "",
    plannedHours = 8,
    actualHours = 0,
    attendanceStatus = "PRESENT",
    qualityIssues = 0,
    reworkRequired = false,
    remarks = "",
    dateKey = todayKey(),
}) {
    const job = await WorkerJob.findById(workerJobId).lean();

    if (!job) {
        const error = new Error("Worker job not found.");
        error.statusCode = 404;
        throw error;
    }

    const productivityScore = calculateProductivityScore(actualQty, plannedQty);
    const attendanceScore = calculateAttendanceScore(attendanceStatus);
    const qualityScore = calculateQualityScore({ qualityIssues, reworkRequired });

    const overallScore = clamp(
        productivityScore * 0.4 + attendanceScore * 0.35 + qualityScore * 0.25
    );

    const log = await WorkerProductivityLog.findOneAndUpdate(
        {
            workerJobId: job._id,
            dateKey,
        },
        {
            $set: {
                workerId: job.workerId,
                workOrderId: job.workOrderId,
                workerJobId: job._id,
                tradeKey: job.tradeKey || "",
                roleKey: job.roleKey || "",
                dateKey,
                plannedQty,
                actualQty,
                unit,
                plannedHours,
                actualHours,
                attendanceStatus,
                qualityIssues,
                reworkRequired,
                productivityScore,
                attendanceScore,
                qualityScore,
                overallScore,
                remarks,
            },
        },
        { new: true, upsert: true, runValidators: true }
    );

    await refreshWorkerPerformanceProfile(job.workerId);

    return log;
}

export async function recalculateSupervisorProductivity({
    workOrderId,
    dateKey = todayKey(),
}) {
    const supervisorTask = await SupervisorTask.findOne({
        workOrderId,
        isActive: true,
    }).lean();

    if (!supervisorTask?.supervisorId) return null;

    const jobs = await WorkerJob.find({
        workOrderId,
        isActive: true,
    }).lean();

    const totalWorkersAssigned = jobs.length;
    const totalWorkersReached = jobs.filter((job) =>
        ["REACHED_SITE", "WORK_STARTED", "WORK_COMPLETED"].includes(job.status)
    ).length;
    const totalWorkersStarted = jobs.filter((job) =>
        ["WORK_STARTED", "WORK_COMPLETED"].includes(job.status)
    ).length;
    const totalWorkersCompleted = jobs.filter(
        (job) => job.status === "WORK_COMPLETED"
    ).length;

    const workerLogs = await WorkerProductivityLog.find({
        workOrderId,
        dateKey,
    }).lean();

    const plannedQty = workerLogs.reduce(
        (sum, item) => sum + Number(item.plannedQty || 0),
        0
    );
    const actualQty = workerLogs.reduce(
        (sum, item) => sum + Number(item.actualQty || 0),
        0
    );

    const siteDisciplineScore = totalWorkersAssigned
        ? clamp((totalWorkersReached / totalWorkersAssigned) * 100)
        : 0;

    const completionScore = totalWorkersAssigned
        ? clamp((totalWorkersCompleted / totalWorkersAssigned) * 100)
        : 0;

    const productivityScore = calculateProductivityScore(actualQty, plannedQty);

    const overallScore = clamp(
        siteDisciplineScore * 0.35 +
        completionScore * 0.3 +
        productivityScore * 0.35
    );

    return SupervisorProductivityLog.findOneAndUpdate(
        {
            supervisorId: supervisorTask.supervisorId,
            workOrderId,
            dateKey,
        },
        {
            $set: {
                supervisorId: supervisorTask.supervisorId,
                workOrderId,
                dateKey,
                totalWorkersAssigned,
                totalWorkersReached,
                totalWorkersStarted,
                totalWorkersCompleted,
                plannedQty,
                actualQty,
                unit: workerLogs[0]?.unit || "",
                siteDisciplineScore,
                completionScore,
                productivityScore,
                overallScore,
            },
        },
        { new: true, upsert: true, runValidators: true }
    );
}