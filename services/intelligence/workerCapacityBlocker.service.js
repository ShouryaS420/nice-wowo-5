import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";

function safeDate(value) {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function hasOverlap(aStart, aEnd, bStart, bEnd) {
    const startA = safeDate(aStart);
    const endA = safeDate(aEnd);
    const startB = safeDate(bStart);
    const endB = safeDate(bEnd);

    if (!startA || !endA || !startB || !endB) return false;

    return startA.getTime() < endB.getTime() && startB.getTime() < endA.getTime();
}

/**
 * These statuses mean the worker has only shown interest / been shortlisted.
 * They should NOT consume hard assignment capacity because no WorkerJob exists yet.
 */
const SOFT_POOL_STATUSES = [
    "SELECTED",
    "STANDBY",
    "BACKUP",
    "SHORTLISTED",
];

/**
 * These statuses are real commitments and can block another overlapping job.
 */
const HARD_POOL_STATUSES = [
    "CONFIRMED",
    "LOCKED",
    "JOINED",
    "ALLOCATED",
];

const ACTIVE_POOL_STATUSES = [
    ...SOFT_POOL_STATUSES,
    ...HARD_POOL_STATUSES,
];

const ACTIVE_WORKER_JOB_STATUSES = [
    "ASSIGNED",
    "ACCEPTED",
    "REACHED_SITE",
    "CHECKED_IN",
    "WORK_STARTED",
];

function overlapsWorkWindow(item, workWindow = {}) {
    const nextStart = workWindow?.startAt || null;
    const nextEnd = workWindow?.endAt || null;

    // If the incoming pool does not have a window, keep the check conservative.
    if (!nextStart || !nextEnd) return true;

    return hasOverlap(
        nextStart,
        nextEnd,
        item?.workWindow?.startAt,
        item?.workWindow?.endAt
    );
}

async function countRealOverlappingAssignments({
    workerId,
    poolId,
    workOrderId,
    workWindow = {},
}) {
    const [hardParticipations, activeJobs] = await Promise.all([
        WorkerPoolParticipation.find({
            workerId,
            isActive: true,
            status: { $in: HARD_POOL_STATUSES },
            poolId: { $ne: poolId },
        })
            .select("poolId workOrderId status workWindow")
            .lean(),

        WorkerJob.find({
            workerId,
            isActive: true,
            status: { $in: ACTIVE_WORKER_JOB_STATUSES },
            workOrderId: { $ne: workOrderId },
        })
            .select("workOrderId status workWindow")
            .lean(),
    ]);

    const overlappingHardParticipations = hardParticipations.filter((item) =>
        overlapsWorkWindow(item, workWindow)
    );

    const overlappingJobs = activeJobs.filter((item) =>
        overlapsWorkWindow(item, workWindow)
    );

    return {
        count: overlappingHardParticipations.length + overlappingJobs.length,
        hardParticipationCount: overlappingHardParticipations.length,
        workerJobCount: overlappingJobs.length,
    };
}

async function getOrRepairAvailability({
    workerId,
    poolId,
    workOrderId,
    workWindow = {},
}) {
    let availability = await WorkerAvailability.findOne({
        workerId,
        isActive: true,
    });

    const realAssignments = await countRealOverlappingAssignments({
        workerId,
        poolId,
        workOrderId,
        workWindow,
    });

    if (!availability) {
        availability = await WorkerAvailability.findOneAndUpdate(
            { workerId },
            {
                $setOnInsert: {
                    workerId,
                    maxActiveAssignments: 1,
                    isActive: true,
                },
                $set: {
                    currentStatus: realAssignments.count > 0 ? "BOOKED" : "AVAILABLE",
                    activeAssignmentCount: realAssignments.count,
                    lastStatusChangedAt: new Date(),
                },
            },
            { upsert: true, new: true }
        );

        return { availability, realAssignments, repaired: true };
    }

    const storedCount = Number(availability.activeAssignmentCount || 0);

    // Critical fix:
    // Old test pools / failed lock attempts can leave activeAssignmentCount=1
    // even when the worker has no real locked WorkerJob/locked participation.
    // Do not block offer accept from stale counters. Repair the counter first.
    if (storedCount !== realAssignments.count) {
        availability.activeAssignmentCount = realAssignments.count;
        availability.currentStatus = realAssignments.count > 0 ? "BOOKED" : "AVAILABLE";
        availability.lastStatusChangedAt = new Date();
        await availability.save();

        return { availability, realAssignments, repaired: true };
    }

    return { availability, realAssignments, repaired: false };
}

export async function assertWorkerCanJoinPool({
    workerId,
    poolId,
    workOrderId,
    roleKey,
    workWindow = {},
}) {
    const { availability, realAssignments } = await getOrRepairAvailability({
        workerId,
        poolId,
        workOrderId,
        workWindow,
    });

    const currentStatus = String(availability?.currentStatus || "AVAILABLE").toUpperCase();

    if (["ON_LEAVE", "BLOCKED", "INACTIVE"].includes(currentStatus)) {
        const error = new Error(`Worker is currently ${currentStatus}.`);
        error.statusCode = 400;
        throw error;
    }

    const maxActiveAssignments = Number(availability?.maxActiveAssignments || 1);

    if (realAssignments.count >= maxActiveAssignments) {
        const error = new Error("Worker assignment capacity is already full.");
        error.statusCode = 400;
        error.details = {
            realAssignmentCount: realAssignments.count,
            hardParticipationCount: realAssignments.hardParticipationCount,
            workerJobCount: realAssignments.workerJobCount,
            maxActiveAssignments,
        };
        throw error;
    }

    const duplicate = await WorkerPoolParticipation.findOne({
        poolId,
        workerId,
        roleKey,
        isActive: true,
        status: { $in: ACTIVE_POOL_STATUSES },
    }).lean();

    if (duplicate) {
        return {
            allowed: true,
            alreadyJoined: true,
            participation: duplicate,
        };
    }

    const activeParticipations = await WorkerPoolParticipation.find({
        workerId,
        isActive: true,
        status: { $in: HARD_POOL_STATUSES },
        workOrderId: { $ne: workOrderId },
    }).lean();

    const nextStart = workWindow.startAt || null;
    const nextEnd = workWindow.endAt || null;

    if (nextStart && nextEnd) {
        const conflicting = activeParticipations.find((item) =>
            hasOverlap(
                nextStart,
                nextEnd,
                item.workWindow?.startAt,
                item.workWindow?.endAt
            )
        );

        if (conflicting) {
            const error = new Error("Worker already has another confirmed job in this time window.");
            error.statusCode = 409;
            throw error;
        }
    }

    return {
        allowed: true,
        alreadyJoined: false,
        capacity: {
            activeAssignmentCount: realAssignments.count,
            maxActiveAssignments,
        },
    };
}
