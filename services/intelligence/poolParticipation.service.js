import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import { getEligibleJobsForWorker } from "./eligibleJobs.service.js";
import { assertWorkerCanJoinPool } from "./workerCapacityBlocker.service.js";

function recalculateRoleStatus(role) {
    const joined = Number(role.joinedWorkers || 0);
    const required = Number(role.requiredWorkers || 0);

    if (joined >= required) return "FILLED";
    if (joined > 0) return "PARTIAL";
    return "OPEN";
}

export async function joinEligibleWorkOrderPool({
    workerId,
    poolId,
    roleKey,
}) {
    const eligibleJobs = await getEligibleJobsForWorker({ workerId });

    const eligible = eligibleJobs.find(
        (job) =>
            String(job.poolId) === String(poolId) &&
            String(job.roleKey) === String(roleKey)
    );

    if (!eligible) {
        const error = new Error("You are not eligible for this job or pool is already filled.");
        error.statusCode = 403;
        throw error;
    }

    if (eligible.alreadyJoined) {
        const existing = await WorkerPoolParticipation.findOne({
            poolId,
            workerId,
            roleKey,
            isActive: true,
        });

        return {
            participation: existing,
            alreadyJoined: true,
        };
    }

    const pool = await WorkerPool.findOne({
        _id: poolId,
        isActive: true,
        status: { $in: ["OPEN", "PARTIAL"] },
    });

    if (!pool) {
        const error = new Error("Worker pool not found or closed.");
        error.statusCode = 404;
        throw error;
    }

    const roleIndex = pool.roles.findIndex(
        (role) => String(role.roleKey) === String(roleKey)
    );

    if (roleIndex === -1) {
        const error = new Error("Role not found in worker pool.");
        error.statusCode = 404;
        throw error;
    }

    const role = pool.roles[roleIndex];

    if (Number(role.joinedWorkers || 0) >= Number(role.requiredWorkers || 0)) {
        const error = new Error("This role is already filled.");
        error.statusCode = 400;
        throw error;
    }

    const capacityCheck = await assertWorkerCanJoinPool({
        workerId,
        poolId,
        workOrderId: pool.workOrderId,
        roleKey,
        workWindow: {
            startAt: pool.workWindow?.startAt || null,
            endAt: pool.workWindow?.endAt || null,
        },
    });

    if (capacityCheck.alreadyJoined) {
        return {
            participation: capacityCheck.participation,
            alreadyJoined: true,
            pool,
        };
    }

    const participation = await WorkerPoolParticipation.findOneAndUpdate(
        {
            poolId,
            workerId,
            roleKey,
        },
        {
            $setOnInsert: {
                poolId,
                workOrderId: pool.workOrderId,
                workerId,
                tradeKey: role.tradeKey,
                roleKey: role.roleKey,
                roleName: role.roleName,
                matchScore:
                    eligible.matchScore || 0,

                scoreBreakdown:
                    eligible.scoreBreakdown || {},
                workWindow: {
                    startAt: pool.workWindow?.startAt || null,
                    endAt: pool.workWindow?.endAt || null,
                },
                joinedAt: new Date(),
            },
            $set: {
                status: "JOINED",
                isActive: true,
            },
        },
        {
            new: true,
            upsert: true,
            runValidators: true,
        }
    );

    const joinedCount = await WorkerPoolParticipation.countDocuments({
        poolId,
        roleKey,
        isActive: true,
        status: { $in: ["JOINED", "SHORTLISTED", "ALLOCATED"] },
    });

    pool.roles[roleIndex].joinedWorkers = joinedCount;
    pool.roles[roleIndex].status = recalculateRoleStatus(pool.roles[roleIndex]);

    const allFilled = pool.roles.every((item) => item.status === "FILLED");
    const anyJoined = pool.roles.some((item) => Number(item.joinedWorkers || 0) > 0);

    pool.status = allFilled ? "FILLED" : anyJoined ? "PARTIAL" : "OPEN";
    pool.filledAt = allFilled ? new Date() : null;

    await pool.save();

    return {
        participation,
        alreadyJoined: false,
        pool,
    };
}