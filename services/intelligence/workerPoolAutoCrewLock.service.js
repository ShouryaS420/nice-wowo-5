import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import { lockWorkerPoolCrew } from "./workerPoolCrewLock.service.js";
import { refreshPoolOfferCounters } from "./workerPoolOfferWave.service.js";

const LOCKABLE_POOL_STATUSES = [
    "OPEN",
    "PARTIAL",
    "FULL",
    "FILLED",
    "FULL_WITH_STANDBY",
    "LOCK_READY",
];

function safeNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function roleRequired(role) {
    return safeNumber(role?.requiredWorkers);
}

function roleSelected(role) {
    return Math.max(
        safeNumber(role?.selectedWorkers),
        safeNumber(role?.confirmedWorkers),
        safeNumber(role?.lockedWorkers)
    );
}

function getPoolCrewLockAt(pool) {
    const value = pool?.workWindow?.crewLockAt;
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function getSelectedTotal(pool) {
    return Math.max(
        safeNumber(pool?.summary?.totalSelectedWorkers),
        safeNumber(pool?.summary?.totalConfirmedWorkers),
        safeNumber(pool?.summary?.totalLockedWorkers)
    );
}

function isCrewLockDue(pool, now = new Date()) {
    const crewLockAt = getPoolCrewLockAt(pool);
    return Boolean(crewLockAt && crewLockAt.getTime() <= now.getTime());
}

function getCrewLockDecision(pool, { allowPartialAtCrewLock = true, forcePartial = false, now = new Date() } = {}) {
    if (!pool || !pool.isActive) {
        return { ready: false, force: false, reason: "POOL_INACTIVE", shortages: [] };
    }

    if (pool.lockedAt) {
        return { ready: false, force: false, reason: "ALREADY_LOCKED", shortages: [] };
    }

    if (!LOCKABLE_POOL_STATUSES.includes(String(pool.status || ""))) {
        return { ready: false, force: false, reason: `POOL_STATUS_${pool.status || "UNKNOWN"}`, shortages: [] };
    }

    const requiredTotal = safeNumber(pool?.summary?.totalRequiredWorkers);
    const selectedTotal = getSelectedTotal(pool);
    const shortages = getRoleShortages(pool);

    if (requiredTotal > 0 && selectedTotal >= requiredTotal && shortages.length === 0) {
        return { ready: true, force: false, reason: "FULL_CREW_READY", shortages: [] };
    }

    if (selectedTotal > 0 && (forcePartial || (allowPartialAtCrewLock && isCrewLockDue(pool, now)))) {
        return {
            ready: true,
            force: true,
            reason: forcePartial ? "PARTIAL_FORCE_LOCK_REQUESTED" : "PARTIAL_CREW_LOCK_DUE",
            shortages,
        };
    }

    return {
        ready: false,
        force: false,
        reason: selectedTotal <= 0 ? "NO_SELECTED_WORKERS" : "WAITING_FOR_FULL_CREW_OR_CREW_LOCK_TIME",
        shortages,
    };
}

function getRoleShortages(pool) {
    return (pool?.roles || [])
        .map((role) => {
            const requiredWorkers = roleRequired(role);
            const selectedWorkers = roleSelected(role);

            return {
                roleKey: role.roleKey,
                roleName: role.roleName,
                requiredWorkers,
                selectedWorkers,
                shortage: Math.max(0, requiredWorkers - selectedWorkers),
            };
        })
        .filter((item) => item.shortage > 0);
}

function isPoolReadyForAutoCrewLock(pool, options = {}) {
    return getCrewLockDecision(pool, options).ready;
}

async function acquireAutoCrewLock(poolId) {
    const now = new Date();

    return WorkerPool.findOneAndUpdate(
        {
            _id: poolId,
            isActive: true,
            lockedAt: null,
            status: { $in: LOCKABLE_POOL_STATUSES },
            $or: [
                { "autoCrewLock.isRunning": { $ne: true } },
                { "autoCrewLock.startedAt": { $lte: new Date(Date.now() - 5 * 60 * 1000) } },
            ],
        },
        {
            $set: {
                status: "LOCK_READY",
                lockReadyAt: now,
                "autoCrewLock.isRunning": true,
                "autoCrewLock.startedAt": now,
                "autoCrewLock.lastError": "",
                "autoCrewLock.lastErrorAt": null,
            },
            $inc: {
                "autoCrewLock.runCount": 1,
            },
        },
        {
            new: true,
        }
    );
}

async function releaseAutoCrewLock(poolId, extraSet = {}) {
    await WorkerPool.updateOne(
        { _id: poolId },
        {
            $set: {
                "autoCrewLock.isRunning": false,
                ...extraSet,
            },
        }
    );
}

async function countWorkerJobs(poolId) {
    return WorkerJob.countDocuments({
        poolId,
        isActive: true,
    });
}

export async function autoLockSingleWorkerPool({
    poolId,
    source = "cron",
    allowPartialAtCrewLock = true,
    forcePartial = false,
} = {}) {
    await refreshPoolOfferCounters({ poolId });

    const freshPool = await WorkerPool.findById(poolId);
    const decision = getCrewLockDecision(freshPool, {
        allowPartialAtCrewLock,
        forcePartial,
    });

    if (!decision.ready) {
        return {
            success: true,
            locked: false,
            skipped: true,
            reason: decision.reason || "Pool is not ready for auto crew lock",
            poolId,
            status: freshPool?.status || null,
            selectedWorkers: getSelectedTotal(freshPool),
            crewLockAt: getPoolCrewLockAt(freshPool),
            shortages: decision.shortages || getRoleShortages(freshPool),
        };
    }

    const acquiredPool = await acquireAutoCrewLock(poolId);

    if (!acquiredPool) {
        return {
            success: true,
            locked: false,
            skipped: true,
            reason: "Another auto crew lock process already owns this pool",
            poolId,
        };
    }

    try {
        const result = await lockWorkerPoolCrew({
            poolId,
            force: Boolean(decision.force),
            runOptimization: false,
        });

        await releaseAutoCrewLock(poolId, {
            "autoCrewLock.completedAt": new Date(),
            "autoCrewLock.lastError": "",
            "autoCrewLock.lastErrorAt": null,
        });

        return {
            success: true,
            locked: true,
            source,
            poolId,
            lockReason: decision.reason,
            forceLock: Boolean(decision.force),
            shortages: decision.shortages || [],
            status: result.status,
            lockedWorkers: result.lockedWorkers || [],
            backupWorkers: result.backupWorkers || [],
            notSelectedWorkers: result.notSelectedWorkers || [],
            workerJobCount: await countWorkerJobs(poolId),
        };
    } catch (err) {
        await releaseAutoCrewLock(poolId, {
            "autoCrewLock.lastErrorAt": new Date(),
            "autoCrewLock.lastError": err?.message || String(err),
        });

        throw err;
    }
}

export async function runWorkerPoolAutoCrewLockJob({ limit = 25 } = {}) {
    const candidatePools = await WorkerPool.find({
        isActive: true,
        lockedAt: null,
        status: { $in: LOCKABLE_POOL_STATUSES },
    })
        .sort({ filledAt: 1, updatedAt: 1 })
        .limit(limit)
        .lean();

    const results = {
        checked: candidatePools.length,
        locked: 0,
        skipped: 0,
        failed: 0,
        details: [],
    };

    for (const pool of candidatePools) {
        const decision = getCrewLockDecision(pool, { allowPartialAtCrewLock: true });
        if (!decision.ready) {
            results.skipped += 1;
            results.details.push({
                success: true,
                locked: false,
                skipped: true,
                poolId: pool._id,
                reason: decision.reason,
                selectedWorkers: getSelectedTotal(pool),
                crewLockAt: getPoolCrewLockAt(pool),
                shortages: decision.shortages || [],
            });
            continue;
        }

        try {
            const result = await autoLockSingleWorkerPool({
                poolId: pool._id,
                source: "cron",
                allowPartialAtCrewLock: true,
            });

            if (result.locked) {
                results.locked += 1;
            } else {
                results.skipped += 1;
            }

            results.details.push(result);
        } catch (err) {
            results.failed += 1;
            results.details.push({
                success: false,
                poolId: pool._id,
                error: err?.message || String(err),
            });
        }
    }

    return results;
}
