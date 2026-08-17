import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";

function getShortlistLimit(requiredWorkers) {
    const required = Math.max(Number(requiredWorkers || 1), 1);
    return Math.max(required * 2, required + 2);
}

export async function shortlistWorkersForPool({ poolId, mode = "SYSTEM" }) {
    const pool = await WorkerPool.findOne({
        _id: poolId,
        isActive: true,
        status: { $in: ["OPEN", "PARTIAL", "FILLED"] },
    });

    if (!pool) {
        const error = new Error("Worker pool not found.");
        error.statusCode = 404;
        throw error;
    }

    const results = [];

    for (const role of pool.roles || []) {
        const requiredWorkers = Number(role.requiredWorkers || 0);
        if (!requiredWorkers) continue;

        const limit = getShortlistLimit(requiredWorkers);

        const joinedWorkers = await WorkerPoolParticipation.find({
            poolId: pool._id,
            roleKey: role.roleKey,
            isActive: true,
            status: "JOINED",
        })
            .sort({
                matchScore: -1,
                joinedAt: 1,
            })
            .limit(limit);

        for (let index = 0; index < joinedWorkers.length; index += 1) {
            const participation = joinedWorkers[index];

            participation.status = "SHORTLISTED";
            participation.shortlistRank = index + 1;
            participation.shortlistedAt = new Date();
            participation.shortlistedBy = mode;

            await participation.save();

            results.push(participation);
        }
    }

    return {
        poolId: pool._id,
        shortlistedCount: results.length,
        shortlisted: results,
    };
}

export async function getShortlistedWorkersForPool({ poolId }) {
    const pool = await WorkerPool.findOne({
        _id: poolId,
        isActive: true,
    }).lean();

    if (!pool) {
        const error = new Error("Worker pool not found.");
        error.statusCode = 404;
        throw error;
    }

    const shortlisted = await WorkerPoolParticipation.find({
        poolId,
        isActive: true,
        status: { $in: ["SHORTLISTED", "ALLOCATED"] },
    })
        .sort({
            roleKey: 1,
            shortlistRank: 1,
            matchScore: -1,
        })
        .lean();

    return {
        pool,
        shortlisted,
    };
}