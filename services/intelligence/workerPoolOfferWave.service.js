import mongoose from "mongoose";
import WorkOrder from "../../models/workOrder/WorkOrder.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import { publishWorkerPoolOfferBatch } from "../realtime/workerAppEvent.service.js";
import {
    findEligibleWorkersForPoolRole,
    resolveOfferLayerFromWorkerBand,
} from "./workerScoring.service.js";
import {
    buildMixedCrewCandidateCombination,
    decorateCandidateForParticipation,
    shouldUseMixedCrewLayer,
} from "./mixedCrewCombination.service.js";

function safeNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function addMinutes(date, minutes) {
    return new Date(new Date(date).getTime() + Number(minutes || 0) * 60 * 1000);
}

function getLayerByWaveNo(waveNo) {
    switch (Number(waveNo || 1)) {
        case 1:
            return "BEST_MATCH";
        case 2:
            return "IDLE_RELIABLE";
        case 3:
            return "NEARBY_VERIFIED";
        case 4:
            return "EXPANDED_STATION";
        case 5:
            return "MIXED_UTILIZATION";
        default:
            return "MIXED_UTILIZATION";
    }
}

function getWaveLabel(layer) {
    switch (layer) {
        case "BEST_MATCH":
            return "Wave 1: Best matching workers";
        case "IDLE_RELIABLE":
            return "Wave 2: Reliable idle workers";
        case "NEARBY_VERIFIED":
            return "Wave 3: Nearby verified workers";
        case "EXPANDED_STATION":
            return "Wave 4: Expanded station workers";
        case "MIXED_UTILIZATION":
            return "Wave 5: Mixed utilization workers";
        default:
            return "Worker offer wave";
    }
}

function isRoleClosed(role) {
    return ["LOCKED", "CANCELLED", "FILLED"].includes(String(role?.status || ""));
}

function getRoleFilledCount(role) {
    return Math.max(
        safeNumber(role?.selectedWorkers),
        safeNumber(role?.confirmedWorkers),
        safeNumber(role?.lockedWorkers),
        safeNumber(role?.joinedWorkers)
    );
}

function getRoleNeed(role) {
    const required = safeNumber(role?.requiredWorkers);
    const filled = getRoleFilledCount(role);
    return Math.max(0, required - filled);
}

function getRoleOfferCoverage(role) {
    return Math.max(
        safeNumber(role?.offeredWorkers),
        safeNumber(role?.selectedWorkers),
        safeNumber(role?.confirmedWorkers),
        safeNumber(role?.lockedWorkers)
    );
}

function getRoleOfferDeficit(role) {
    const required = safeNumber(role?.requiredWorkers);
    if (required <= 0 || isRoleClosed(role)) return 0;
    return Math.max(0, required - getRoleOfferCoverage(role));
}

function getPoolOfferDeficits(pool) {
    return (pool?.roles || [])
        .map((role) => ({
            roleKey: role.roleKey,
            roleName: role.roleName || role.roleKey,
            requiredWorkers: safeNumber(role.requiredWorkers),
            offeredWorkers: safeNumber(role.offeredWorkers),
            selectedWorkers: safeNumber(role.selectedWorkers),
            confirmedWorkers: safeNumber(role.confirmedWorkers),
            lockedWorkers: safeNumber(role.lockedWorkers),
            deficit: getRoleOfferDeficit(role),
        }))
        .filter((item) => item.deficit > 0);
}

function hasPoolOfferDeficit(pool) {
    return getPoolOfferDeficits(pool).length > 0;
}

function getEffectiveMaxWaveNo(pool) {
    // Older pools may still contain maxWaveNo: 3. For live execution
    // marketplace filling, we need all five layers so shortage roles can
    // expand beyond BEST_MATCH / nearby workers before crew lock time.
    return Math.max(5, safeNumber(pool?.offerStrategy?.maxWaveNo, 5));
}

function mergeWaveResults(results = []) {
    const successful = results.filter(Boolean);
    const createdOffers = successful.flatMap((item) => item.createdOffers || []);
    const skippedRoles = successful.flatMap((item) => item.skippedRoles || []);
    const last = successful[successful.length - 1] || {};

    return {
        ...(last || {}),
        success: true,
        createdOfferCount: createdOffers.length,
        createdOffers,
        skippedRoles,
        waves: successful.map((item) => ({
            waveNo: item.waveNo,
            waveLayer: item.waveLayer,
            createdOfferCount: item.createdOfferCount || 0,
            skippedRoles: item.skippedRoles || [],
        })),
    };
}

function getStandbyLimit(pool, role) {
    const required = safeNumber(role?.requiredWorkers);
    const roleLimit = safeNumber(role?.standbyLimit);
    const strategyLimit = Math.ceil(
        required * safeNumber(pool?.offerStrategy?.standbyMultiplier, 0.3)
    );

    return Math.max(roleLimit, strategyLimit, required > 0 ? 1 : 0);
}

function getActiveOfferStatuses() {
    return ["OFFERED", "VIEWED"];
}

function getAcceptedParticipationStatuses() {
    return [
        "SELECTED",
        "STANDBY",
        "BACKUP",
        "CONFIRMED",
        "LOCKED",

        // old compatibility
        "JOINED",
        "SHORTLISTED",
        "ALLOCATED",
    ];
}

function normalizeRoleToken(value = "") {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/-/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function isHelperRole(role = {}) {
    const tokens = [role.tradeKey, role.roleKey, role.roleName]
        .map(normalizeRoleToken)
        .filter(Boolean);

    return tokens.some((token) =>
        token === "HELPER" ||
        token === "GENERAL_HELPER" ||
        token.endsWith("_HELPER") ||
        token.endsWith("_LABOUR") ||
        token.endsWith("_LABOR")
    );
}

function getRoleOfferPriority(role = {}) {
    // Skilled/main roles must reserve workers first. Helper is filled after that,
    // so a skilled worker cannot be wasted by a helper offer in the same pool.
    return isHelperRole(role) ? 2 : 1;
}


function isHelperWorkerSnapshot(snapshot = {}) {
    const tokens = [
        snapshot.department,
        snapshot.skillCategory,
        snapshot.skillBand,
        ...(Array.isArray(snapshot.skills) ? snapshot.skills : []),
    ]
        .map(normalizeRoleToken)
        .filter(Boolean);

    return tokens.some((token) =>
        [
            "HELPER",
            "GENERAL_HELPER",
            "LABOUR",
            "LABOR",
            "MATERIAL_HANDLING",
            "CLEANING",
            "LOADING_UNLOADING",
        ].includes(token)
    );
}

async function cancelInvalidHelperOffersForPoolRole({ poolId, roleKey }) {
    return WorkerPoolOffer.updateMany(
        {
            poolId,
            roleKey,
            isActive: true,
            status: { $in: ["OFFERED", "VIEWED"] },
            $and: [
                { "workerSnapshot.skillBand": { $ne: "HELPER" } },
                { "workerSnapshot.department": { $ne: "HELPER" } },
                { "workerSnapshot.skillCategory": { $ne: "HELPER" } },
            ],
        },
        {
            $set: {
                status: "CANCELLED",
                isActive: false,
                cancelledAt: new Date(),
                updatedAt: new Date(),
                cancellationReason: "INVALID_HELPER_ROLE_MATCH",
            },
        }
    );
}

function canWorkerBandEnterLayer({ workerBand, waveLayer, score }) {
    const finalScore = safeNumber(score);

    if (workerBand === "BLOCKED") return false;

    if (waveLayer === "BEST_MATCH") {
        return [
            "HIGH_SKILL_HIGH_TRUST",
            "HIGH_SKILL_LOW_TRUST",
            "MEDIUM_SKILL_TRUSTED",
            "MEDIUM_SKILL_IDLE",
            "LOW_LEVEL_VERIFIED",
            "HELPER_GENERAL",
        ].includes(workerBand) && finalScore >= 40;
    }

    if (waveLayer === "IDLE_RELIABLE") {
        return [
            "HIGH_SKILL_HIGH_TRUST",
            "MEDIUM_SKILL_TRUSTED",
            "MEDIUM_SKILL_IDLE",
        ].includes(workerBand) && finalScore >= 50;
    }

    if (waveLayer === "NEARBY_VERIFIED") {
        return [
            "HIGH_SKILL_HIGH_TRUST",
            "MEDIUM_SKILL_TRUSTED",
            "MEDIUM_SKILL_IDLE",
            "LOW_LEVEL_VERIFIED",
            "HELPER_GENERAL",
        ].includes(workerBand) && finalScore >= 42;
    }

    if (waveLayer === "EXPANDED_STATION") {
        return [
            "HIGH_SKILL_HIGH_TRUST",
            "HIGH_SKILL_LOW_TRUST",
            "MEDIUM_SKILL_TRUSTED",
            "MEDIUM_SKILL_IDLE",
            "LOW_LEVEL_VERIFIED",
            "HELPER_GENERAL",
            "NEW_EXPERIENCED_TRIAL",
        ].includes(workerBand) && finalScore >= 38;
    }

    if (waveLayer === "MIXED_UTILIZATION") {
        return [
            "HIGH_SKILL_HIGH_TRUST",
            "HIGH_SKILL_LOW_TRUST",
            "MEDIUM_SKILL_TRUSTED",
            "MEDIUM_SKILL_IDLE",
            "LOW_LEVEL_VERIFIED",
            "HELPER_GENERAL",
            "NEW_EXPERIENCED_TRIAL",
        ].includes(workerBand) && finalScore >= 30;
    }

    return false;
}

function resolveOfferLayerForCandidate({ workerBand, waveLayer }) {
    const candidateLayer = resolveOfferLayerFromWorkerBand(workerBand);

    // New experienced trial workers should be marked clearly,
    // but they may enter during expanded/mixed waves.
    if (
        ["NEW_EXPERIENCED_TRIAL", "HIGH_SKILL_LOW_TRUST"].includes(workerBand) &&
        ["EXPANDED_STATION", "MIXED_UTILIZATION"].includes(waveLayer)
    ) {
        return "NEW_WORKER_TRIAL";
    }

    // In first 4 waves, keep the wave layer as primary.
    if (waveLayer !== "MIXED_UTILIZATION") {
        return waveLayer;
    }

    // In final wave, keep mixed utilization unless candidate is new-trial.
    if (candidateLayer === "NEW_WORKER_TRIAL") {
        return "NEW_WORKER_TRIAL";
    }

    return "MIXED_UTILIZATION";
}

function calculateOfferLimitForRole({ pool, role, waveNo }) {
    const required = safeNumber(role?.requiredWorkers);
    const selected = safeNumber(role?.selectedWorkers);
    const confirmed = safeNumber(role?.confirmedWorkers);
    const locked = safeNumber(role?.lockedWorkers);
    const accepted = safeNumber(role?.acceptedWorkers);
    const offered = safeNumber(role?.offeredWorkers);

    const currentCommitted = Math.max(selected, confirmed, locked);
    const remainingNeed = Math.max(0, required - currentCommitted);

    const offerMultiplier = safeNumber(pool?.offerStrategy?.offerMultiplier, 1.4);
    const offerBuffer = safeNumber(pool?.offerStrategy?.offerBuffer, 2);

    // Wave 1 creates a controlled over-offer.
    if (Number(waveNo) === 1) {
        return Math.max(
            remainingNeed + offerBuffer,
            Math.ceil(required * offerMultiplier) - offered
        );
    }

    // Later waves focus on filling missing seats fast.
    if (remainingNeed > 0) {
        return Math.max(remainingNeed + offerBuffer, Math.ceil(remainingNeed * 1.5));
    }

    // If role is full but standby is allowed, allow a very small standby.
    if (pool?.offerStrategy?.allowStandby) {
        const standbyLimit = getStandbyLimit(pool, role);
        const currentStandby = safeNumber(role?.standbyWorkers);
        return Math.max(0, standbyLimit - currentStandby);
    }

    return 0;
}

async function getExistingWorkerKeysForRole({ poolId, roleKey }) {
    const [offers, participations] = await Promise.all([
        WorkerPoolOffer.find({
            poolId,
            roleKey,
            isActive: true,
            status: {
                $in: ["OFFERED", "VIEWED", "ACCEPTED"],
            },
        })
            .select("workerId")
            .lean(),

        WorkerPoolParticipation.find({
            poolId,
            roleKey,
            isActive: true,
            status: {
                $in: getAcceptedParticipationStatuses(),
            },
        })
            .select("workerId")
            .lean(),
    ]);

    const keys = new Set();

    for (const offer of offers) {
        keys.add(String(offer.workerId));
    }

    for (const participation of participations) {
        keys.add(String(participation.workerId));
    }

    return keys;
}

async function getExistingWorkerKeysForPool({ poolId }) {
    const [offers, participations] = await Promise.all([
        WorkerPoolOffer.find({
            poolId,
            isActive: true,
            status: {
                $in: ["OFFERED", "VIEWED", "ACCEPTED"],
            },
        })
            .select("workerId")
            .lean(),

        WorkerPoolParticipation.find({
            poolId,
            isActive: true,
            status: {
                $in: getAcceptedParticipationStatuses(),
            },
        })
            .select("workerId")
            .lean(),
    ]);

    const keys = new Set();

    for (const offer of offers) {
        keys.add(String(offer.workerId));
    }

    for (const participation of participations) {
        keys.add(String(participation.workerId));
    }

    return keys;
}

async function countActiveOffersForRole({ poolId, roleKey }) {
    return WorkerPoolOffer.countDocuments({
        poolId,
        roleKey,
        isActive: true,
        status: { $in: getActiveOfferStatuses() },
    });
}

function buildOfferDocument({
    pool,
    workOrder,
    role,
    candidate,
    waveNo,
    waveLayer,
    rank,
    expiresAt,
}) {
    const offerLayer = resolveOfferLayerForCandidate({
        workerBand: candidate.workerBand,
        waveLayer,
    });

    const crewMeta = decorateCandidateForParticipation(candidate);

    const matchReasons = [
        ...(candidate.matchReasons || []),
    ];

    if (candidate.riskLevel) {
        matchReasons.push(`Crew risk policy: ${candidate.riskLevel}`);
    }

    if (candidate.crewRole && candidate.crewRole !== "WORKER") {
        matchReasons.push(`Crew role: ${candidate.crewRole}`);
    }

    if (candidate.utilizationReason) {
        matchReasons.push(`Utilization reason: ${candidate.utilizationReason}`);
    }

    return {
        poolId: pool._id,
        workOrderId: pool.workOrderId,
        requirementPlanId: pool.requirementPlanId || null,

        workerId: candidate.workerId,

        roleId: role._id || null,
        tradeKey: role.tradeKey,
        roleKey: role.roleKey,
        roleName: role.roleName || "",

        waveNo,
        offerLayer,

        rank,
        rankScore: candidate.finalScore || 0,

        scoreSnapshot: candidate.scoreSnapshot || {},
        matchReasons,

        distanceSnapshot: candidate.distanceSnapshot || {},
        workerSnapshot: {
            ...(candidate.workerSnapshot || {}),
            department: candidate.worker?.department || candidate.workerSnapshot?.department || "",
            skillCategory: candidate.worker?.skillCategory || candidate.workerSnapshot?.skillCategory || "",
            skills: candidate.worker?.skills || candidate.workerSnapshot?.skills || [],
            crewRole: crewMeta.crewRole,
            utilizationReason: crewMeta.utilizationReason,
            mentorWorkerId: crewMeta.mentorWorkerId,
        },

        status: "OFFERED",
        offeredAt: new Date(),
        expiresAt,

        isActive: true,
    };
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

    const allRolesLocked =
        roles.length > 0 && roles.every((role) => role.status === "LOCKED");

    if (allRolesLocked) {
        pool.status = "LOCKED";
        return pool;
    }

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

export async function expireOldWorkerPoolOffers({ now = new Date() } = {}) {
    const expired = await WorkerPoolOffer.updateMany(
        {
            isActive: true,
            status: { $in: ["OFFERED", "VIEWED"] },
            expiresAt: { $lte: now },
        },
        {
            $set: {
                status: "EXPIRED",
                expiredAt: now,
                isActive: false,
            },
        }
    );

    return {
        expiredCount: expired.modifiedCount || 0,
    };
}

export async function generateOfferWaveForPool({
    poolId,
    waveNo = null,
    force = false,
} = {}) {
    if (!mongoose.Types.ObjectId.isValid(poolId)) {
        const error = new Error("Invalid poolId");
        error.statusCode = 400;
        throw error;
    }

    await expireOldWorkerPoolOffers();

    const pool = await WorkerPool.findById(poolId);

    if (!pool || !pool.isActive) {
        const error = new Error("Worker pool not found");
        error.statusCode = 404;
        throw error;
    }

    if (["LOCKED", "COMPLETED", "CANCELLED"].includes(pool.status)) {
        const error = new Error(`Cannot generate offers because pool is ${pool.status}`);
        error.statusCode = 400;
        throw error;
    }

    if (pool.waveState?.isWaveRunning && !force) {
        return {
            success: true,
            skipped: true,
            reason: "Wave is already running",
            poolId: pool._id,
        };
    }

    const nextWaveNo =
        waveNo ||
        Math.min(
            safeNumber(pool.waveState?.currentWaveNo, 0) + 1,
            safeNumber(pool.offerStrategy?.maxWaveNo, 5)
        );

    const maxWaveNo = getEffectiveMaxWaveNo(pool);

    if (nextWaveNo > maxWaveNo && !force) {
        return {
            success: true,
            skipped: true,
            reason: "Maximum wave reached",
            poolId: pool._id,
            currentWaveNo: pool.waveState?.currentWaveNo || 0,
        };
    }

    const waveLayer = getLayerByWaveNo(nextWaveNo);

    pool.waveState = {
        ...(pool.waveState?.toObject?.() || pool.waveState || {}),
        isWaveRunning: true,
        currentWaveNo: nextWaveNo,
        currentLayer: waveLayer,
        lastWaveRunAt: new Date(),
    };

    await pool.save();

    const workOrder = await WorkOrder.findById(pool.workOrderId).lean();

    if (!workOrder) {
        pool.waveState.isWaveRunning = false;
        await pool.save();

        const error = new Error("Work order not found for pool");
        error.statusCode = 404;
        throw error;
    }

    const now = new Date();
    const offerExpiryMinutes = safeNumber(pool.offerStrategy?.offerExpiryMinutes, 15);
    const expiresAt = addMinutes(now, offerExpiryMinutes);

    const createdOffers = [];
    const skippedRoles = [];
    const reservedWorkerKeysForPool = await getExistingWorkerKeysForPool({
        poolId: pool._id,
    });

    const rolesToOffer = [...(pool.roles || [])].sort((a, b) => {
        const priorityDiff = getRoleOfferPriority(a) - getRoleOfferPriority(b);
        if (priorityDiff !== 0) return priorityDiff;
        return safeNumber(b?.requiredWorkers) - safeNumber(a?.requiredWorkers);
    });

    try {
        for (const role of rolesToOffer) {
            if (isRoleClosed(role)) {
                skippedRoles.push({
                    roleKey: role.roleKey,
                    reason: `Role is ${role.status}`,
                });
                continue;
            }

            const offerLimit = calculateOfferLimitForRole({
                pool,
                role,
                waveNo: nextWaveNo,
            });

            if (offerLimit <= 0) {
                skippedRoles.push({
                    roleKey: role.roleKey,
                    reason: "No offer capacity required",
                });
                continue;
            }

            const existingWorkerKeys = await getExistingWorkerKeysForRole({
                poolId: pool._id,
                roleKey: role.roleKey,
            });

            if (isHelperRole(role)) {
                await cancelInvalidHelperOffersForPoolRole({
                    poolId: pool._id,
                    roleKey: role.roleKey,
                });
            }

            const activeOfferCount = await countActiveOffersForRole({
                poolId: pool._id,
                roleKey: role.roleKey,
            });

            const remainingOfferLimit = Math.max(0, offerLimit - activeOfferCount);

            if (remainingOfferLimit <= 0 && !force) {
                skippedRoles.push({
                    roleKey: role.roleKey,
                    reason: "Enough active offers already exist",
                });
                continue;
            }

            const candidates = await findEligibleWorkersForPoolRole({
                pool: pool.toObject(),
                role: role.toObject?.() || role,
                workOrder,
                limit: 150,
                includeIneligible: false,
            });

            const baseFilteredCandidates = candidates
                .filter((candidate) => {
                    const workerKey = String(candidate.workerId);

                    // Hard rule: one worker can receive only one active offer per pool,
                    // even if multiple roles exist in the same work pool.
                    if (reservedWorkerKeysForPool.has(workerKey)) {
                        return false;
                    }

                    if (existingWorkerKeys.has(workerKey)) {
                        return false;
                    }

                    // Helper role must not compete on skilled-worker ranking bands.
                    // If the worker matched the strict helper query and scoring marked him eligible,
                    // allow him into the helper offer list even with LOW_LEVEL/HELPER score.
                    if (isHelperRole(role)) {
                        return true;
                    }

                    return canWorkerBandEnterLayer({
                        workerBand: candidate.workerBand,
                        waveLayer,
                        score: candidate.finalScore,
                    });
                })
                .sort((a, b) => Number(b.finalScore || 0) - Number(a.finalScore || 0));

            let filteredCandidates = baseFilteredCandidates.slice(
                0,
                force ? offerLimit : remainingOfferLimit
            );

            // ✅ PHASE 5:
            // In final/expanded utilization layers, do not simply take top score.
            // Build a safe crew combination: senior + medium + helper/new trial.
            if (
                shouldUseMixedCrewLayer({
                    waveLayer,
                    role: role.toObject?.() || role,
                })
            ) {
                const combination = buildMixedCrewCandidateCombination({
                    role: role.toObject?.() || role,
                    candidates: baseFilteredCandidates,
                    requiredWorkers: Math.max(
                        1,
                        Math.min(
                            calculateOfferLimitForRole({
                                pool,
                                role,
                                waveNo: nextWaveNo,
                            }),
                            remainingOfferLimit || offerLimit
                        )
                    ),
                    limit: force ? offerLimit : remainingOfferLimit,
                });

                filteredCandidates = combination.selectedCandidates;

                if (!filteredCandidates.length && baseFilteredCandidates.length) {
                    console.log(
                        "[MIXED_CREW_COMBINATION_FALLBACK]",
                        role.roleKey,
                        "Mixed crew returned empty. Falling back to top filtered candidates."
                    );

                    filteredCandidates = baseFilteredCandidates.slice(
                        0,
                        force ? offerLimit : remainingOfferLimit
                    );
                }

                if (combination.notes?.length) {
                    console.log(
                        "[MIXED_CREW_COMBINATION]",
                        role.roleKey,
                        combination.notes.join(" | ")
                    );
                }
            }

            if (!filteredCandidates.length) {
                skippedRoles.push({
                    roleKey: role.roleKey,
                    reason: `No candidates for ${waveLayer}`,
                });
                continue;
            }

            const docs = [];

            for (const candidate of filteredCandidates) {
                const workerKey = String(candidate.workerId);

                if (reservedWorkerKeysForPool.has(workerKey)) {
                    continue;
                }

                reservedWorkerKeysForPool.add(workerKey);

                docs.push(
                    buildOfferDocument({
                        pool,
                        workOrder,
                        role,
                        candidate,
                        waveNo: nextWaveNo,
                        waveLayer,
                        rank: docs.length + 1,
                        expiresAt,
                    })
                );
            }

            if (!docs.length) {
                skippedRoles.push({
                    roleKey: role.roleKey,
                    reason: "All candidates were already reserved by another role in this pool",
                });
                continue;
            }

            const inserted = await WorkerPoolOffer.insertMany(docs, {
                ordered: false,
            });

            await publishWorkerPoolOfferBatch({
                offers: inserted,
                pool,
                workOrder,
            }).catch((error) => {
                console.error(
                    "[WORKER_POOL_OFFER_APP_EVENT]",
                    error?.message || error
                );
            });

            role.offeredWorkers = safeNumber(role.offeredWorkers) + inserted.length;
            role.waveNo = nextWaveNo;

            recomputeRoleStatus(role);

            createdOffers.push(
                ...inserted.map((offer) => ({
                    offerId: offer._id,
                    poolId: offer.poolId,
                    workerId: offer.workerId,
                    roleKey: offer.roleKey,
                    tradeKey: offer.tradeKey,
                    waveNo: offer.waveNo,
                    offerLayer: offer.offerLayer,
                    rankScore: offer.rankScore,
                    expiresAt: offer.expiresAt,
                }))
            );
        }

        pool.waveState.isWaveRunning = false;
        pool.waveState.nextWaveEligibleAt = addMinutes(now, offerExpiryMinutes);
        pool.waveState.currentWaveNo = nextWaveNo;
        pool.waveState.currentLayer = waveLayer;
        pool.waveState.lastWaveRunAt = now;

        recomputePoolSummary(pool);

        await pool.save();

        return {
            success: true,
            poolId: pool._id,
            waveNo: nextWaveNo,
            waveLayer,
            waveLabel: getWaveLabel(waveLayer),
            createdOfferCount: createdOffers.length,
            createdOffers,
            skippedRoles,
            nextWaveEligibleAt: pool.waveState.nextWaveEligibleAt,
        };
    } catch (error) {
        pool.waveState.isWaveRunning = false;
        await pool.save();

        throw error;
    }
}

export async function generateInitialOfferWaveForPool({ poolId }) {
    const waveResults = [];

    const waveOne = await generateOfferWaveForPool({
        poolId,
        waveNo: 1,
        force: false,
    });
    waveResults.push(waveOne);

    let latestPool = await refreshPoolOfferCounters({ poolId });
    const maxWaveNo = getEffectiveMaxWaveNo(latestPool);

    // Important OPS fix:
    // If wave 1 creates some offers but still fewer than required for any role,
    // do not wait 4 hours for the next wave. Immediately broaden the search
    // layer until active offers/selected workers cover the required count,
    // or until all configured waves are exhausted.
    for (let waveNo = 2; waveNo <= maxWaveNo && hasPoolOfferDeficit(latestPool); waveNo += 1) {
        const nextWave = await generateOfferWaveForPool({
            poolId,
            waveNo,
            force: false,
        });
        waveResults.push(nextWave);

        latestPool = await refreshPoolOfferCounters({ poolId });

        // Keep moving to the next broader wave when a role is still short.
        // We intentionally do not break on createdOfferCount=0, because the
        // next wave may loosen the layer enough to find workers.
    }

    const finalPool = await refreshPoolOfferCounters({ poolId });
    const merged = mergeWaveResults(waveResults);

    return {
        ...merged,
        poolId,
        finalWaveNo: finalPool?.waveState?.currentWaveNo || merged.waveNo || 1,
        remainingOfferDeficits: getPoolOfferDeficits(finalPool),
        fallbackFromWaveOne: Number(waveOne?.createdOfferCount || 0) === 0,
        firstWaveResult: waveOne,
    };
}

export async function generateNextOfferWaveIfNeeded({
    poolId,
    bypassCooldownOnOfferDeficit = true,
} = {}) {
    const pool = await WorkerPool.findById(poolId);

    if (!pool || !pool.isActive) {
        const error = new Error("Worker pool not found");
        error.statusCode = 404;
        throw error;
    }

    const now = new Date();
    const offerDeficits = getPoolOfferDeficits(pool);
    const hasOfferDeficit = offerDeficits.length > 0;

    if (
        !hasOfferDeficit &&
        pool.waveState?.nextWaveEligibleAt &&
        new Date(pool.waveState.nextWaveEligibleAt).getTime() > now.getTime()
    ) {
        return {
            success: true,
            skipped: true,
            reason: "Next wave is not eligible yet",
            nextWaveEligibleAt: pool.waveState.nextWaveEligibleAt,
        };
    }

    if (
        hasOfferDeficit &&
        !bypassCooldownOnOfferDeficit &&
        pool.waveState?.nextWaveEligibleAt &&
        new Date(pool.waveState.nextWaveEligibleAt).getTime() > now.getTime()
    ) {
        return {
            success: true,
            skipped: true,
            reason: "Next wave is not eligible yet",
            nextWaveEligibleAt: pool.waveState.nextWaveEligibleAt,
            offerDeficits,
        };
    }

    const needsMoreWorkers = (pool.roles || []).some((role) => {
        if (isRoleClosed(role)) return false;
        return getRoleNeed(role) > 0 || getRoleOfferDeficit(role) > 0;
    });

    if (!needsMoreWorkers) {
        return {
            success: true,
            skipped: true,
            reason: "Pool roles are already filled or standby-only",
        };
    }

    const currentWaveNo = safeNumber(pool.waveState?.currentWaveNo, 0);
    const maxWaveNo = getEffectiveMaxWaveNo(pool);
    const nextWaveNo = Math.min(currentWaveNo + 1, maxWaveNo);

    if (currentWaveNo >= maxWaveNo) {
        return {
            success: true,
            skipped: true,
            reason: "Maximum wave reached",
            offerDeficits,
            currentWaveNo,
            maxWaveNo,
        };
    }

    return generateOfferWaveForPool({
        poolId,
        waveNo: nextWaveNo,
        force: false,
    });
}

export async function refreshPoolOfferCounters({ poolId }) {
    const pool = await WorkerPool.findById(poolId);

    if (!pool) {
        const error = new Error("Worker pool not found");
        error.statusCode = 404;
        throw error;
    }

    for (const role of pool.roles || []) {
        const [
            offered,
            viewed,
            acceptedOffers,
            selected,
            standby,
            backup,
            confirmed,
            locked,
            replaced,
            noShow,
            completed,
        ] = await Promise.all([
            WorkerPoolOffer.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: { $in: ["OFFERED", "VIEWED", "ACCEPTED"] },
            }),

            WorkerPoolOffer.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "VIEWED",
            }),

            WorkerPoolOffer.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "ACCEPTED",
            }),

            WorkerPoolParticipation.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "SELECTED",
                isActive: true,
            }),

            WorkerPoolParticipation.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "STANDBY",
                isActive: true,
            }),

            WorkerPoolParticipation.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "BACKUP",
                isActive: true,
            }),

            WorkerPoolParticipation.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "CONFIRMED",
                isActive: true,
            }),

            WorkerPoolParticipation.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "LOCKED",
                isActive: true,
            }),

            WorkerPoolParticipation.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "REPLACED",
                isActive: true,
            }),

            WorkerPoolParticipation.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "NO_SHOW",
                isActive: true,
            }),

            WorkerPoolParticipation.countDocuments({
                poolId,
                roleKey: role.roleKey,
                status: "COMPLETED",
                isActive: true,
            }),
        ]);

        role.offeredWorkers = offered;
        role.viewedWorkers = viewed;
        role.acceptedWorkers = acceptedOffers;
        role.selectedWorkers = selected;
        role.standbyWorkers = standby + backup;
        role.confirmedWorkers = confirmed;
        role.lockedWorkers = locked;
        role.replacedWorkers = replaced;
        role.noShowWorkers = noShow;
        role.completedWorkers = completed;
        role.joinedWorkers = selected + standby + backup + confirmed + locked;

        recomputeRoleStatus(role);
    }

    recomputePoolSummary(pool);

    await pool.save();

    return pool;
}