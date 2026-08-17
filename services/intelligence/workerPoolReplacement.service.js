import mongoose from "mongoose";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import {
    refreshPoolOfferCounters,
} from "./workerPoolOfferWave.service.js";

function safeNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function getScore(participation) {
    return safeNumber(
        participation?.matchScore ||
        participation?.scoreSnapshot?.finalScore ||
        0
    );
}

function isSelectedReplaceable(participation) {
    const status = String(participation?.status || "");

    if (!["SELECTED", "STANDBY"].includes(status)) {
        return false;
    }

    if (["CONFIRMED", "LOCKED", "CHECKED_IN", "WORKING", "COMPLETED"].includes(status)) {
        return false;
    }

    if (participation?.lockedAt || participation?.confirmedAt || participation?.checkedInAt) {
        return false;
    }

    return true;
}

function selectedRiskScore(participation) {
    let risk = 0;

    const snapshot = participation?.scoreSnapshot || {};

    const reliabilityScore = safeNumber(snapshot.reliabilityScore, 60);
    const attendanceScore = safeNumber(snapshot.attendanceScore, 60);
    const safetyScore = safeNumber(snapshot.safetyScore, 60);
    const noShowPenalty = safeNumber(snapshot.noShowPenalty, 0);
    const complaintPenalty = safeNumber(snapshot.complaintPenalty, 0);
    const overworkPenalty = safeNumber(snapshot.overworkPenalty, 0);

    if (reliabilityScore < 45) risk += 15;
    if (attendanceScore < 45) risk += 12;
    if (safetyScore < 45) risk += 10;

    risk += noShowPenalty;
    risk += complaintPenalty;
    risk += overworkPenalty;

    if (participation?.isTrialWorker) risk += 4;
    if (participation?.isLowLevelUtilizationWorker) risk += 5;

    return risk;
}

function shouldReplaceWorker({
    selectedParticipation,
    standbyParticipation,
    minScoreGap = 18,
}) {
    const selectedScore = getScore(selectedParticipation);
    const standbyScore = getScore(standbyParticipation);

    const scoreGap = standbyScore - selectedScore;
    const riskScore = selectedRiskScore(selectedParticipation);

    if (!isSelectedReplaceable(selectedParticipation)) {
        return {
            replace: false,
            scoreGap,
            reason: "Selected worker is not replaceable",
        };
    }

    if (!isSelectedReplaceable(standbyParticipation)) {
        return {
            replace: false,
            scoreGap,
            reason: "Standby worker is not usable",
        };
    }

    if (standbyParticipation.status !== "STANDBY") {
        return {
            replace: false,
            scoreGap,
            reason: "Candidate is not standby",
        };
    }

    if (scoreGap >= minScoreGap) {
        return {
            replace: true,
            scoreGap,
            reason: `Standby worker score is ${scoreGap} points higher`,
        };
    }

    if (scoreGap >= 10 && riskScore >= 20) {
        return {
            replace: true,
            scoreGap,
            reason: `Selected worker has risk score ${riskScore} and standby is stronger`,
        };
    }

    return {
        replace: false,
        scoreGap,
        reason: "No clear replacement benefit",
    };
}

function getReplacementConfig(pool) {
    return {
        enabled: pool?.offerStrategy?.autoReplacementEnabled !== false,
        minScoreGap: safeNumber(pool?.offerStrategy?.replacementScoreGap, 18),
        maxReplacementsPerRole: safeNumber(pool?.offerStrategy?.maxReplacementsPerRole, 2),
    };
}

async function getParticipationGroups({ poolId, roleKey }) {
    const participations = await WorkerPoolParticipation.find({
        poolId,
        roleKey,
        isActive: true,
        status: {
            $in: ["SELECTED", "STANDBY"],
        },
    })
        .sort({
            matchScore: -1,
            createdAt: 1,
        });

    const selected = participations
        .filter((item) => item.status === "SELECTED")
        .sort((a, b) => getScore(a) - getScore(b)); // weakest selected first

    const standby = participations
        .filter((item) => item.status === "STANDBY")
        .sort((a, b) => getScore(b) - getScore(a)); // strongest standby first

    return {
        selected,
        standby,
    };
}

async function replaceOneWorker({
    selectedParticipation,
    standbyParticipation,
    reason,
    scoreGap,
}) {
    const now = new Date();

    selectedParticipation.status = "REPLACED";
    selectedParticipation.replacedAt = now;
    selectedParticipation.replacement = {
        ...(selectedParticipation.replacement?.toObject?.() ||
            selectedParticipation.replacement ||
            {}),
        replacedByWorkerId: standbyParticipation.workerId,
        replacedParticipationId: standbyParticipation._id,
        replacementReason: reason,
        scoreDifference: scoreGap,
    };

    selectedParticipation.selectionReason = [
        selectedParticipation.selectionReason || "",
        `Replaced by system: ${reason}`,
    ]
        .filter(Boolean)
        .join(" | ");

    standbyParticipation.status = "SELECTED";
    standbyParticipation.selectedAt = now;
    standbyParticipation.selectionReason = [
        standbyParticipation.selectionReason || "",
        `Promoted from standby by system: ${reason}`,
    ]
        .filter(Boolean)
        .join(" | ");

    standbyParticipation.replacement = {
        ...(standbyParticipation.replacement?.toObject?.() ||
            standbyParticipation.replacement ||
            {}),
        replacedByWorkerId: null,
        replacedParticipationId: selectedParticipation._id,
        replacementReason: `Promoted to replace weaker/risky selected worker`,
        scoreDifference: scoreGap,
    };

    await Promise.all([
        selectedParticipation.save(),
        standbyParticipation.save(),
    ]);

    return {
        replacedParticipationId: selectedParticipation._id,
        replacedWorkerId: selectedParticipation.workerId,
        promotedParticipationId: standbyParticipation._id,
        promotedWorkerId: standbyParticipation.workerId,
        reason,
        scoreGap,
    };
}

export async function optimizeWorkerPoolRole({
    poolId,
    roleKey,
    dryRun = false,
}) {
    if (!mongoose.Types.ObjectId.isValid(poolId)) {
        const error = new Error("Invalid poolId");
        error.statusCode = 400;
        throw error;
    }

    const pool = await WorkerPool.findById(poolId);

    if (!pool || !pool.isActive) {
        const error = new Error("Worker pool not found");
        error.statusCode = 404;
        throw error;
    }

    if (["LOCKED", "IN_PROGRESS", "COMPLETED", "CANCELLED"].includes(pool.status)) {
        return {
            success: true,
            skipped: true,
            reason: `Pool is ${pool.status}`,
            replacements: [],
        };
    }

    const role = (pool.roles || []).find(
        (item) => String(item.roleKey) === String(roleKey)
    );

    if (!role) {
        const error = new Error("Role not found in pool");
        error.statusCode = 404;
        throw error;
    }

    if (["LOCKED", "CANCELLED"].includes(role.status)) {
        return {
            success: true,
            skipped: true,
            reason: `Role is ${role.status}`,
            replacements: [],
        };
    }

    const config = getReplacementConfig(pool);

    if (!config.enabled) {
        return {
            success: true,
            skipped: true,
            reason: "Auto replacement disabled for this pool",
            replacements: [],
        };
    }

    const { selected, standby } = await getParticipationGroups({
        poolId,
        roleKey,
    });

    if (!selected.length || !standby.length) {
        return {
            success: true,
            skipped: true,
            reason: "No selected/standby comparison possible",
            selectedCount: selected.length,
            standbyCount: standby.length,
            replacements: [],
        };
    }

    const replacements = [];
    const usedStandbyIds = new Set();
    const usedSelectedIds = new Set();

    for (const selectedParticipation of selected) {
        if (replacements.length >= config.maxReplacementsPerRole) break;

        if (usedSelectedIds.has(String(selectedParticipation._id))) continue;

        const standbyParticipation = standby.find((item) => {
            if (usedStandbyIds.has(String(item._id))) return false;
            return true;
        });

        if (!standbyParticipation) break;

        const decision = shouldReplaceWorker({
            selectedParticipation,
            standbyParticipation,
            minScoreGap: config.minScoreGap,
        });

        if (!decision.replace) {
            continue;
        }

        usedSelectedIds.add(String(selectedParticipation._id));
        usedStandbyIds.add(String(standbyParticipation._id));

        if (dryRun) {
            replacements.push({
                dryRun: true,
                selectedParticipationId: selectedParticipation._id,
                selectedWorkerId: selectedParticipation.workerId,
                selectedScore: getScore(selectedParticipation),
                standbyParticipationId: standbyParticipation._id,
                standbyWorkerId: standbyParticipation.workerId,
                standbyScore: getScore(standbyParticipation),
                reason: decision.reason,
                scoreGap: decision.scoreGap,
            });
            continue;
        }

        const replacement = await replaceOneWorker({
            selectedParticipation,
            standbyParticipation,
            reason: decision.reason,
            scoreGap: decision.scoreGap,
        });

        replacements.push(replacement);
    }

    if (!dryRun && replacements.length > 0) {
        await refreshPoolOfferCounters({ poolId });
    }

    return {
        success: true,
        skipped: false,
        poolId,
        roleKey,
        dryRun,
        selectedCount: selected.length,
        standbyCount: standby.length,
        replacementCount: replacements.length,
        replacements,
    };
}

export async function optimizeWorkerPool({
    poolId,
    dryRun = false,
}) {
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

    const roleResults = [];

    for (const role of pool.roles || []) {
        if (!role?.roleKey) continue;

        const result = await optimizeWorkerPoolRole({
            poolId,
            roleKey: role.roleKey,
            dryRun,
        });

        roleResults.push(result);
    }

    const totalReplacements = roleResults.reduce(
        (sum, item) => sum + safeNumber(item.replacementCount),
        0
    );

    return {
        success: true,
        poolId,
        dryRun,
        totalReplacements,
        roleResults,
    };
}