import mongoose from "mongoose";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import WorkerAllocation from "../../models/intelligence/WorkerAllocation.js";
import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import {
    createWorkerJobFromAllocation,
} from "./workerJob.service.js";
import {
    refreshPoolOfferCounters,
} from "./workerPoolOfferWave.service.js";
import {
    optimizeWorkerPool,
} from "./workerPoolReplacement.service.js";
import { handleCrewLockedForExecution } from "../operations/operationExecutionPlan.service.js";

function safeNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function getSelectedStatuses() {
    return ["SELECTED"];
}

function getStandbyStatuses() {
    return ["STANDBY"];
}

function isPoolLockableStatus(status) {
    return [
        "OPEN",
        "PARTIAL",
        "FULL",
        "FILLED",
        "FULL_WITH_STANDBY",
        "LOCK_READY",
    ].includes(String(status || ""));
}

function selectedCountForRole(role) {
    return safeNumber(role.selectedWorkers);
}

function requiredCountForRole(role) {
    return safeNumber(role.requiredWorkers);
}

function getRoleShortage(role) {
    return Math.max(0, requiredCountForRole(role) - selectedCountForRole(role));
}

function getPoolShortages(pool) {
    return (pool.roles || [])
        .map((role) => ({
            roleKey: role.roleKey,
            roleName: role.roleName,
            requiredWorkers: requiredCountForRole(role),
            selectedWorkers: selectedCountForRole(role),
            shortage: getRoleShortage(role),
        }))
        .filter((item) => item.shortage > 0);
}

function recomputeRoleAfterLock(role) {
    const required = safeNumber(role.requiredWorkers);
    const locked = safeNumber(role.lockedWorkers);
    const confirmed = safeNumber(role.confirmedWorkers);

    role.availableSpots = Math.max(0, required - Math.max(locked, confirmed));

    if (required > 0 && locked >= required) {
        role.status = "LOCKED";
        return role;
    }

    if (required > 0 && confirmed >= required) {
        role.status = "FULL";
        return role;
    }

    if (locked > 0 || confirmed > 0) {
        role.status = "PARTIAL";
        return role;
    }

    role.status = "OPEN";
    return role;
}

function recomputePoolSummaryAfterLock(pool) {
    const roles = pool.roles || [];

    pool.summary = {
        totalRoles: roles.length,

        totalRequiredWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.requiredWorkers),
            0
        ),

        totalOfferedWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.offeredWorkers),
            0
        ),

        totalViewedWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.viewedWorkers),
            0
        ),

        totalAcceptedWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.acceptedWorkers),
            0
        ),

        totalJoinedWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.joinedWorkers),
            0
        ),

        totalSelectedWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.selectedWorkers),
            0
        ),

        totalStandbyWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.standbyWorkers),
            0
        ),

        totalConfirmedWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.confirmedWorkers),
            0
        ),

        totalLockedWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.lockedWorkers),
            0
        ),

        totalReplacedWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.replacedWorkers),
            0
        ),

        totalNoShowWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.noShowWorkers),
            0
        ),

        totalCompletedWorkers: roles.reduce(
            (sum, role) => sum + safeNumber(role.completedWorkers),
            0
        ),
    };

    const required = safeNumber(pool.summary.totalRequiredWorkers);
    const locked = safeNumber(pool.summary.totalLockedWorkers);

    if (required > 0 && locked >= required) {
        pool.status = "LOCKED";
        pool.lockedAt = pool.lockedAt || new Date();
        return pool;
    }

    pool.status = "PARTIAL";
    return pool;
}

function buildAllocationPayload({ participation, pool, role }) {
    return {
        workOrderId: participation.workOrderId,
        poolId: participation.poolId,
        participationId: participation._id,

        workerId: participation.workerId,

        roleKey: participation.roleKey,
        roleName: participation.roleName || role?.roleName || "",
        tradeKey: participation.tradeKey || role?.tradeKey || "",

        allocationStatus: "LOCKED",

        crewRole: participation.crewRole || "WORKER",

        isTrialWorker: Boolean(participation.isTrialWorker),
        isNewExperiencedWorker: Boolean(participation.isNewExperiencedWorker),
        isLowLevelUtilizationWorker: Boolean(participation.isLowLevelUtilizationWorker),

        mentorWorkerId: participation.mentorWorkerId || null,
        utilizationReason: participation.utilizationReason || "",

        packageId: role?.packageId || null,
        packageType: role?.packageType || "",
        packageTitle: role?.packageTitle || "",

        scoreSnapshot: participation.scoreSnapshot || {},

        workWindow: participation.workWindow || pool.workWindow || {},

        allocatedAt: participation.selectedAt || participation.joinedAt || new Date(),
        confirmedAt: new Date(),
        lockedAt: new Date(),

        isActive: true,
    };
}

async function createAllocationAndJob({ participation, pool, role }) {
    let allocation = await WorkerAllocation.findOne({
        participationId: participation._id,
    });

    let isNewAllocation = false;

    if (!allocation) {
        allocation = await WorkerAllocation.create(
            buildAllocationPayload({
                participation,
                pool,
                role,
            })
        );

        isNewAllocation = true;
    } else {
        allocation.allocationStatus = "LOCKED";
        allocation.roleName = participation.roleName || role?.roleName || allocation.roleName || "";
        allocation.tradeKey = participation.tradeKey || role?.tradeKey || allocation.tradeKey || "";
        allocation.crewRole = participation.crewRole || allocation.crewRole || "WORKER";
        allocation.confirmedAt = allocation.confirmedAt || new Date();
        allocation.lockedAt = allocation.lockedAt || new Date();
        allocation.workWindow = participation.workWindow || pool.workWindow || allocation.workWindow || {};
        allocation.isActive = true;

        await allocation.save();
    }

    const workerJob = await createWorkerJobFromAllocation(allocation._id);

    if (isNewAllocation) {
        await WorkerAvailability.updateOne(
            {
                workerId: participation.workerId,
            },
            {
                $inc: {
                    activeAssignmentCount: 1,
                },
                $set: {
                    currentStatus: "BOOKED",
                    lastBookedAt: new Date(),
                },
            },
            {
                upsert: true,
            }
        );
    }

    return {
        allocation,
        workerJob,
        isNewAllocation,
    };
}

async function lockSelectedParticipations({ pool }) {
    const locked = [];

    for (const role of pool.roles || []) {
        const selected = await WorkerPoolParticipation.find({
            poolId: pool._id,
            roleKey: role.roleKey,
            status: { $in: getSelectedStatuses() },
            isActive: true,
        })
            .sort({
                matchScore: -1,
                selectedAt: 1,
                createdAt: 1,
            });

        const required = safeNumber(role.requiredWorkers);
        const selectedToLock = selected.slice(0, required);
        const overflowSelected = selected.slice(required);

        for (const participation of selectedToLock) {
            const now = new Date();

            participation.status = "LOCKED";
            participation.confirmedAt = participation.confirmedAt || now;
            participation.lockedAt = now;
            participation.selectionReason = [
                participation.selectionReason || "",
                "Crew locked by system",
            ]
                .filter(Boolean)
                .join(" | ");

            await participation.save();

            const { allocation, workerJob, isNewAllocation } =
                await createAllocationAndJob({
                    participation,
                    pool,
                    role,
                });

            locked.push({
                participationId: participation._id,
                workerId: participation.workerId,
                roleKey: participation.roleKey,
                allocationId: allocation._id,
                workerJobId: workerJob._id,
                isNewAllocation,
            });
        }

        for (const participation of overflowSelected) {
            participation.status = "BACKUP";
            participation.backupAt = new Date();
            participation.selectionReason = [
                participation.selectionReason || "",
                "Moved to backup because selected count exceeded role requirement during crew lock",
            ]
                .filter(Boolean)
                .join(" | ");

            await participation.save();
        }
    }

    return locked;
}

async function finalizeStandbyWorkers({ pool }) {
    const backup = [];
    const notSelected = [];

    for (const role of pool.roles || []) {
        const standbyWorkers = await WorkerPoolParticipation.find({
            poolId: pool._id,
            roleKey: role.roleKey,
            status: { $in: getStandbyStatuses() },
            isActive: true,
        })
            .sort({
                matchScore: -1,
                standbyAt: 1,
                createdAt: 1,
            });

        const standbyLimit = Math.max(
            1,
            Math.ceil(safeNumber(role.requiredWorkers) * 0.2)
        );

        const keepAsBackup = standbyWorkers.slice(0, standbyLimit);
        const markNotSelected = standbyWorkers.slice(standbyLimit);

        for (const participation of keepAsBackup) {
            participation.status = "BACKUP";
            participation.backupAt = new Date();
            participation.selectionReason = [
                participation.selectionReason || "",
                "Kept as backup after crew lock",
            ]
                .filter(Boolean)
                .join(" | ");

            await participation.save();

            backup.push({
                participationId: participation._id,
                workerId: participation.workerId,
                roleKey: participation.roleKey,
            });
        }

        for (const participation of markNotSelected) {
            participation.status = "NOT_SELECTED";
            participation.notSelectedAt = new Date();
            participation.isActive = false;
            participation.selectionReason = [
                participation.selectionReason || "",
                "Work is full now. Worker will receive another matching work.",
            ]
                .filter(Boolean)
                .join(" | ");

            await participation.save();

            notSelected.push({
                participationId: participation._id,
                workerId: participation.workerId,
                roleKey: participation.roleKey,
            });
        }
    }

    return {
        backup,
        notSelected,
    };
}

export async function dryRunCrewLock({ poolId, force = false }) {
    if (!mongoose.Types.ObjectId.isValid(poolId)) {
        const error = new Error("Invalid poolId");
        error.statusCode = 400;
        throw error;
    }

    const pool = await WorkerPool.findById(poolId).lean();

    if (!pool || !pool.isActive) {
        const error = new Error("Worker pool not found");
        error.statusCode = 404;
        throw error;
    }

    if (!isPoolLockableStatus(pool.status)) {
        return {
            success: true,
            canLock: false,
            reason: `Pool is ${pool.status}`,
            shortages: [],
        };
    }

    const shortages = getPoolShortages(pool);

    if (shortages.length > 0 && !force) {
        return {
            success: true,
            canLock: false,
            reason: "Crew has shortages",
            shortages,
        };
    }

    const selectedCount = await WorkerPoolParticipation.countDocuments({
        poolId,
        status: "SELECTED",
        isActive: true,
    });

    const standbyCount = await WorkerPoolParticipation.countDocuments({
        poolId,
        status: "STANDBY",
        isActive: true,
    });

    return {
        success: true,
        canLock: true,
        force,
        poolId,
        poolStatus: pool.status,
        selectedCount,
        standbyCount,
        shortages,
        message: force
            ? "Crew can be force locked with shortages"
            : "Crew is ready for lock",
    };
}

export async function lockWorkerPoolCrew({
    poolId,
    force = false,
    runOptimization = true,
}) {
    if (!mongoose.Types.ObjectId.isValid(poolId)) {
        const error = new Error("Invalid poolId");
        error.statusCode = 400;
        throw error;
    }

    if (runOptimization) {
        await optimizeWorkerPool({
            poolId,
            dryRun: false,
        });
    }

    let pool = await WorkerPool.findById(poolId);

    if (!pool || !pool.isActive) {
        const error = new Error("Worker pool not found");
        error.statusCode = 404;
        throw error;
    }

    if (!isPoolLockableStatus(pool.status)) {
        const error = new Error(`Pool cannot be locked because it is ${pool.status}`);
        error.statusCode = 400;
        throw error;
    }

    const shortages = getPoolShortages(pool);

    if (shortages.length > 0 && !force) {
        const error = new Error("Crew cannot be locked because some roles have shortage.");
        error.statusCode = 409;
        error.shortages = shortages;
        throw error;
    }

    const lockedWorkers = await lockSelectedParticipations({
        pool,
    });

    const standbyFinalization = await finalizeStandbyWorkers({
        pool,
    });

    await refreshPoolOfferCounters({
        poolId: pool._id,
    });

    pool = await WorkerPool.findById(poolId);

    for (const role of pool.roles || []) {
        recomputeRoleAfterLock(role);
    }

    recomputePoolSummaryAfterLock(pool);

    pool.status = "LOCKED";
    pool.lockedAt = pool.lockedAt || new Date();
    pool.lockReadyAt = pool.lockReadyAt || new Date();

    await pool.save();

    let operationExecution = null;
    let operationExecutionError = null;

    try {
        operationExecution = await handleCrewLockedForExecution({
            workOrderId: pool.workOrderId,
            poolId: pool._id,
        });
    } catch (opsError) {
        operationExecutionError = opsError?.message || String(opsError);
        console.error("[OPS3][CREW_LOCK_EXECUTION_TRIGGER_FAILED]", operationExecutionError);
    }

    return {
        success: true,
        poolId: pool._id,
        status: pool.status,
        lockedAt: pool.lockedAt,
        lockedWorkers,
        backupWorkers: standbyFinalization.backup,
        notSelectedWorkers: standbyFinalization.notSelected,
        shortages,
        operationExecution,
        operationExecutionError,
    };
}