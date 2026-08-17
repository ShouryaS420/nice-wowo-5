import mongoose from "mongoose";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import {
    assertWorkerCanJoinPool,
} from "./workerCapacityBlocker.service.js";
import {
    generateNextOfferWaveIfNeeded,
    refreshPoolOfferCounters,
} from "./workerPoolOfferWave.service.js";
import {
    lockWorkerPoolCrew,
} from "./workerPoolCrewLock.service.js";

function safeNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function isExpired(offer) {
    if (!offer?.expiresAt) return false;
    return new Date(offer.expiresAt).getTime() <= Date.now();
}

function getRoleFilledCount(role) {
    return Math.max(
        safeNumber(role?.selectedWorkers),
        safeNumber(role?.confirmedWorkers),
        safeNumber(role?.lockedWorkers),
        safeNumber(role?.joinedWorkers)
    );
}

function getRoleAvailableSpots(role) {
    const required = safeNumber(role?.requiredWorkers);
    const filled = getRoleFilledCount(role);
    return Math.max(0, required - filled);
}

function getRoleStandbyLimit(pool, role) {
    const required = safeNumber(role?.requiredWorkers);
    const roleLimit = safeNumber(role?.standbyLimit);
    const strategyLimit = Math.ceil(
        required * safeNumber(pool?.offerStrategy?.standbyMultiplier, 0.3)
    );

    return Math.max(roleLimit, strategyLimit, required > 0 ? 1 : 0);
}

function getRoleStandbyAvailable(pool, role) {
    if (!pool?.offerStrategy?.allowStandby) return 0;

    const standbyLimit = getRoleStandbyLimit(pool, role);
    const currentStandby = safeNumber(role?.standbyWorkers);

    return Math.max(0, standbyLimit - currentStandby);
}

function recomputeRoleStatus(role) {
    const required = safeNumber(role.requiredWorkers);
    const selected = safeNumber(role.selectedWorkers);
    const confirmed = safeNumber(role.confirmedWorkers);
    const locked = safeNumber(role.lockedWorkers);
    const standby = safeNumber(role.standbyWorkers);

    const filled = Math.max(selected, confirmed, locked);

    role.availableSpots = Math.max(0, required - filled);

    if (role.status === "LOCKED" || locked >= required) {
        role.status = "LOCKED";
        return role;
    }

    if (required > 0 && filled >= required && standby > 0) {
        role.status = "FULL_WITH_STANDBY";
        return role;
    }

    if (required > 0 && filled >= required) {
        role.status = "FULL";
        return role;
    }

    if (filled > 0 || safeNumber(role.offeredWorkers) > 0) {
        role.status = "PARTIAL";
        return role;
    }

    role.status = "OPEN";
    return role;
}

function recomputePoolSummary(pool) {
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

    const totalRequired = safeNumber(pool.summary.totalRequiredWorkers);
    const totalSelected = Math.max(
        safeNumber(pool.summary.totalSelectedWorkers),
        safeNumber(pool.summary.totalConfirmedWorkers),
        safeNumber(pool.summary.totalLockedWorkers)
    );

    if (totalRequired > 0 && totalSelected >= totalRequired) {
        pool.status =
            safeNumber(pool.summary.totalStandbyWorkers) > 0
                ? "FULL_WITH_STANDBY"
                : "FULL";

        pool.filledAt = pool.filledAt || new Date();
        return pool;
    }

    if (totalSelected > 0 || safeNumber(pool.summary.totalOfferedWorkers) > 0) {
        pool.status = "PARTIAL";
        return pool;
    }

    pool.status = "OPEN";
    return pool;
}

function isPoolReadyForAutoCrewLock(pool) {
    if (!pool || !pool.isActive) return false;

    if (["LOCKED", "COMPLETED", "CANCELLED"].includes(String(pool.status || ""))) {
        return false;
    }

    if (pool.lockedAt) return false;

    const roles = pool.roles || [];
    if (!roles.length) return false;

    const requiredTotal = roles.reduce(
        (sum, role) => sum + safeNumber(role.requiredWorkers),
        0
    );

    if (requiredTotal <= 0) return false;

    return roles.every((role) => {
        const required = safeNumber(role.requiredWorkers);
        const selected = safeNumber(role.selectedWorkers);
        const locked = safeNumber(role.lockedWorkers);

        return required > 0 && Math.max(selected, locked) >= required;
    });
}

async function autoCrewLockIfReady({ poolId }) {
    const latestPool = await WorkerPool.findById(poolId);

    if (!isPoolReadyForAutoCrewLock(latestPool)) {
        return {
            attempted: false,
            reason: "POOL_NOT_READY",
            poolStatus: latestPool?.status || null,
            selectedWorkers: latestPool?.summary?.totalSelectedWorkers || 0,
            requiredWorkers: latestPool?.summary?.totalRequiredWorkers || 0,
        };
    }

    latestPool.lockReadyAt = latestPool.lockReadyAt || new Date();
    latestPool.status = safeNumber(latestPool?.summary?.totalStandbyWorkers) > 0
        ? "FULL_WITH_STANDBY"
        : "FULL";
    await latestPool.save();

    const lockResult = await lockWorkerPoolCrew({
        poolId: latestPool._id,
        force: false,
        runOptimization: false,
    });

    return {
        attempted: true,
        success: true,
        ...lockResult,
    };
}

function getSoftMessage(status) {
    if (status === "SELECTED") {
        return "Your spot is selected. Final confirmation will be shared before work starts.";
    }

    if (status === "STANDBY") {
        return "You are on standby. If a spot opens, Warkr will confirm your work.";
    }

    return "Your response has been recorded.";
}

async function cancelOtherActiveOffersForWorkerInPool({ poolId, workerId, keepOfferId }) {
    await WorkerPoolOffer.updateMany(
        {
            poolId,
            workerId,
            _id: { $ne: keepOfferId },
            isActive: true,
            status: { $in: ["OFFERED", "VIEWED"] },
        },
        {
            $set: {
                status: "CANCELLED",
                cancelledAt: new Date(),
                isActive: false,
                updatedAt: new Date(),
            },
        }
    );
}

function buildParticipationPayload({
    offer,
    pool,
    role,
    workerId,
    status,
}) {
    const isStandby = status === "STANDBY";
    const now = new Date();

    const crewRole = offer?.workerSnapshot?.crewRole || "WORKER";
    const utilizationReason = offer?.workerSnapshot?.utilizationReason || "";
    const mentorWorkerId = offer?.workerSnapshot?.mentorWorkerId || null;

    return {
        poolId: pool._id,
        offerId: offer._id,
        workOrderId: pool.workOrderId,
        requirementPlanId: pool.requirementPlanId || null,

        workerId,

        roleId: role?._id || offer.roleId || null,
        tradeKey: offer.tradeKey,
        roleKey: offer.roleKey,
        roleName: offer.roleName || role?.roleName || "",

        skillLevel: role?.skillLevel || "UNKNOWN",

        workerSnapshot: offer.workerSnapshot || {},

        selectionLayer: offer.offerLayer || "",
        selectionReason:
            status === "SELECTED"
                ? "Worker accepted offered job and role spot was available"
                : "Worker accepted offered job after role was full, added to standby",

        waveNo: offer.waveNo || 0,
        rank: offer.rank || 0,
        matchScore: offer.rankScore || offer.scoreSnapshot?.finalScore || 0,

        scoreSnapshot: offer.scoreSnapshot || {},

        scoreBreakdown: {
            skill: offer.scoreSnapshot?.skillScore || 0,
            distance: offer.scoreSnapshot?.distanceScore || 0,
            attendance: offer.scoreSnapshot?.attendanceScore || 0,
            reliability: offer.scoreSnapshot?.reliabilityScore || 0,
            productivity: offer.scoreSnapshot?.productivityScore || 0,
        },

        workWindow: {
            startAt: pool?.workWindow?.startAt || null,
            endAt: pool?.workWindow?.endAt || null,
            reportAt: pool?.workWindow?.reportAt || null,
            crewLockAt: pool?.workWindow?.crewLockAt || null,
        },

        crewRole,

        isTrialWorker: utilizationReason === "NEW_WORKER_TRIAL",
        isNewExperiencedWorker: utilizationReason === "NEW_WORKER_TRIAL",
        isLowLevelUtilizationWorker: utilizationReason === "LOW_LEVEL_HELPER",

        mentorWorkerId,
        utilizationReason,

        status,

        joinedAt: now,
        selectedAt: status === "SELECTED" ? now : null,
        standbyAt: isStandby ? now : null,

        isActive: true,
    };
}

export async function acceptWorkerPoolOffer({
    offerId,
    workerId,
}) {
    if (!mongoose.Types.ObjectId.isValid(offerId)) {
        const error = new Error("Invalid offer ID.");
        error.statusCode = 400;
        throw error;
    }

    const offer = await WorkerPoolOffer.findOne({
        _id: offerId,
        workerId,
        isActive: true,
    });

    if (!offer) {
        const error = new Error("This work offer was not found.");
        error.statusCode = 404;
        throw error;
    }

    if (offer.status === "ACCEPTED") {
        const existing = await WorkerPoolParticipation.findOne({
            offerId: offer._id,
            workerId,
            isActive: true,
        }).lean();

        return {
            success: true,
            alreadyAccepted: true,
            participation: existing,
            status: existing?.status || "ACCEPTED",
            message: getSoftMessage(existing?.status),
        };
    }

    if (!["OFFERED", "VIEWED"].includes(String(offer.status || ""))) {
        const error = new Error("This work offer is no longer available. We will show another matching work soon.");
        error.statusCode = 400;
        throw error;
    }

    if (isExpired(offer)) {
        offer.status = "EXPIRED";
        offer.expiredAt = new Date();
        offer.isActive = false;
        await offer.save();

        const error = new Error("This work offer has expired. We will show another matching work soon.");
        error.statusCode = 410;
        throw error;
    }

    const pool = await WorkerPool.findOne({
        _id: offer.poolId,
        isActive: true,
    });

    if (!pool) {
        const error = new Error("This work pool is no longer available.");
        error.statusCode = 404;
        throw error;
    }

    if (["LOCKED", "COMPLETED", "CANCELLED"].includes(pool.status)) {
        const error = new Error("This work is no longer open. We will show another matching work soon.");
        error.statusCode = 400;
        throw error;
    }

    const role = (pool.roles || []).find(
        (item) => String(item.roleKey) === String(offer.roleKey)
    );

    if (!role) {
        const error = new Error("This work role is no longer available.");
        error.statusCode = 404;
        throw error;
    }

    if (["LOCKED", "CANCELLED"].includes(String(role.status || ""))) {
        const error = new Error("This work role is now closed. We will show another matching work soon.");
        error.statusCode = 400;
        throw error;
    }

    const existingParticipation = await WorkerPoolParticipation.findOne({
        poolId: pool._id,
        workerId,
        isActive: true,
    });

    if (existingParticipation) {
        await cancelOtherActiveOffersForWorkerInPool({
            poolId: pool._id,
            workerId,
            keepOfferId: existingParticipation.offerId || offer._id,
        });

        if (String(existingParticipation.offerId || "") === String(offer._id)) {
            if (offer.status !== "ACCEPTED") {
                offer.status = "ACCEPTED";
                offer.acceptedAt = new Date();
                await offer.save();
            }

            return {
                success: true,
                alreadyAccepted: true,
                participation: existingParticipation,
                status: existingParticipation.status,
                message: getSoftMessage(existingParticipation.status),
            };
        }

        const error = new Error("You already have another role offer selected for this same work. Please continue with that role.");
        error.statusCode = 409;
        throw error;
    }

    await assertWorkerCanJoinPool({
        workerId,
        poolId: pool._id,
        workOrderId: pool.workOrderId,
        roleKey: offer.roleKey,
        workWindow: pool.workWindow || {},
    });

    const availableSpots = getRoleAvailableSpots(role);
    const standbyAvailable = getRoleStandbyAvailable(pool, role);

    let participationStatus = null;

    if (availableSpots > 0) {
        participationStatus = "SELECTED";
    } else if (standbyAvailable > 0) {
        participationStatus = "STANDBY";
    } else {
        const error = new Error("This work is already full. We will show another matching work soon.");
        error.statusCode = 409;
        throw error;
    }

    const participationPayload = buildParticipationPayload({
        offer,
        pool,
        role,
        workerId,
        status: participationStatus,
    });

    const participation = await WorkerPoolParticipation.create(participationPayload);

    offer.status = "ACCEPTED";
    offer.acceptedAt = new Date();
    await offer.save();

    await cancelOtherActiveOffersForWorkerInPool({
        poolId: pool._id,
        workerId,
        keepOfferId: offer._id,
    });

    role.acceptedWorkers = safeNumber(role.acceptedWorkers) + 1;
    role.joinedWorkers = safeNumber(role.joinedWorkers) + 1;

    if (participationStatus === "SELECTED") {
        role.selectedWorkers = safeNumber(role.selectedWorkers) + 1;
    }

    if (participationStatus === "STANDBY") {
        role.standbyWorkers = safeNumber(role.standbyWorkers) + 1;
    }

    recomputeRoleStatus(role);
    recomputePoolSummary(pool);

    await pool.save();

    // Keep counters fully accurate if parallel accepts happened.
    await refreshPoolOfferCounters({ poolId: pool._id });

    let shortageOfferWave = {
        attempted: false,
        reason: "NOT_CHECKED",
    };

    try {
        shortageOfferWave = await generateNextOfferWaveIfNeeded({
            poolId: pool._id,
            bypassCooldownOnOfferDeficit: true,
        });
    } catch (error) {
        shortageOfferWave = {
            attempted: true,
            success: false,
            reason: error?.message || "SHORTAGE_OFFER_WAVE_FAILED",
            statusCode: error?.statusCode || 500,
        };

        console.error("[workerOfferAccept] Shortage offer wave failed", {
            poolId: String(pool._id),
            workerId: String(workerId),
            error: error?.message,
        });
    }

    let autoCrewLock = {
        attempted: false,
        reason: "NOT_SELECTED_OR_NOT_FULL",
    };

    try {
        autoCrewLock = await autoCrewLockIfReady({
            poolId: pool._id,
        });
    } catch (error) {
        autoCrewLock = {
            attempted: true,
            success: false,
            reason: error?.message || "AUTO_CREW_LOCK_FAILED",
            statusCode: error?.statusCode || 500,
            shortages: error?.shortages || [],
        };

        console.error("[workerOfferAccept] Auto crew lock failed", {
            poolId: String(pool._id),
            workerId: String(workerId),
            error: error?.message,
        });
    }

    return {
        success: true,
        alreadyAccepted: false,
        participation,
        status: participationStatus,
        shortageOfferWave,
        autoCrewLock,
        message: autoCrewLock?.attempted && autoCrewLock?.success
            ? "Your crew is locked and your work has been assigned."
            : getSoftMessage(participationStatus),
    };
}