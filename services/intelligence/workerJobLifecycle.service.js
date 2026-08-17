import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkOrder from "../../models/workOrder/WorkOrder.js";
import {
    recalculateWorkOrderProgress,
} from "./workOrderProgress.service.js";
import {
    recalculatePackageProgress,
} from "./packageProgress.service.js";

async function emitJobUpdate(job) {
    const io = global.io;

    if (!io) return;

    io.to(`worker:${job.workerId}`).emit(
        "worker:job-updated",
        job
    );

    io.to(`workOrder:${job.workOrderId}`).emit(
        "workOrder:worker-status-updated",
        {
            workOrderId: job.workOrderId,
            workerId: job.workerId,
            status: job.status,
        }
    );
}

export async function acceptJob(jobId) {
    const job = await WorkerJob.findById(jobId);

    if (!job) {
        throw new Error("Job not found");
    }

    job.status = "ACCEPTED";
    job.acceptedAt = new Date();

    await job.save();

    await recalculateWorkOrderProgress(
        job.workOrderId
    );
    await recalculatePackageProgress(
        job.workOrderId
    );

    await emitJobUpdate(job);

    return job;
}

export async function markReachedSite(
    jobId,
    location
) {
    const job = await WorkerJob.findById(jobId);

    if (!job) {
        throw new Error("Job not found");
    }

    job.status = "REACHED_SITE";

    job.siteReachedAt = new Date();

    job.siteReachedLocation = {
        latitude: location.latitude,
        longitude: location.longitude,
        accuracy: location.accuracy,
    };

    await job.save();

    await recalculateWorkOrderProgress(
        job.workOrderId
    );
    await recalculatePackageProgress(
        job.workOrderId
    );

    await emitJobUpdate(job);

    return job;
}

export async function startWork(
    jobId,
    location
) {
    const job = await WorkerJob.findById(jobId);

    if (!job) {
        throw new Error("Job not found");
    }

    job.status = "WORK_STARTED";

    job.startedAt = new Date();

    job.workStartedLocation = {
        latitude: location.latitude,
        longitude: location.longitude,
        accuracy: location.accuracy,
    };

    await job.save();

    await recalculateWorkOrderProgress(
        job.workOrderId
    );
    await recalculatePackageProgress(
        job.workOrderId
    );

    await emitJobUpdate(job);

    return job;
}

export async function completeWork(
    jobId,
    location
) {
    const job = await WorkerJob.findById(jobId);

    if (!job) {
        throw new Error("Job not found");
    }

    job.status = "WORK_COMPLETED";

    job.completedAt = new Date();

    job.workCompletedLocation = {
        latitude: location.latitude,
        longitude: location.longitude,
        accuracy: location.accuracy,
    };

    await job.save();

    await recalculateWorkOrderProgress(
        job.workOrderId
    );
    await recalculatePackageProgress(
        job.workOrderId
    );

    await emitJobUpdate(job);

    return job;
}