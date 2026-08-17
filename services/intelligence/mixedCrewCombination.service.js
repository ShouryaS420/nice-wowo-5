function safeNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function normalizeUpper(value = "") {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function getRiskLevel(role = {}) {
    const roleRisk = normalizeUpper(role.riskLevel || "");

    if (["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(roleRisk)) {
        return roleRisk;
    }

    const roleKey = normalizeUpper(role.roleKey || "");
    const tradeKey = normalizeUpper(role.tradeKey || "");
    const packageType = normalizeUpper(role.packageType || "");
    const packageTitle = normalizeUpper(role.packageTitle || "");
    const text = `${roleKey} ${tradeKey} ${packageType} ${packageTitle}`;

    if (
        text.includes("LIFT_CORE") ||
        text.includes("HEIGHT") ||
        text.includes("ELECTRICAL_LIVE") ||
        text.includes("RETAINING") ||
        text.includes("HEAVY_REINFORCEMENT")
    ) {
        return "CRITICAL";
    }

    if (
        text.includes("SLAB") ||
        text.includes("COLUMN") ||
        text.includes("BEAM") ||
        text.includes("FOOTING") ||
        text.includes("BAR_BENDING") ||
        text.includes("SHUTTERING") ||
        text.includes("CONCRETE")
    ) {
        return "HIGH";
    }

    if (
        text.includes("CONDUIT") ||
        text.includes("MASONRY") ||
        text.includes("PLASTER") ||
        text.includes("TILING") ||
        text.includes("PAINT")
    ) {
        return "MEDIUM";
    }

    return "LOW";
}

function getCandidateLevelGroup(candidate = {}) {
    const band = String(candidate.workerBand || "");
    const skillBand = String(candidate.workerSnapshot?.skillBand || "");
    const trustLevel = String(candidate.workerSnapshot?.warkrTrustLevel || "");

    if (band === "HIGH_SKILL_HIGH_TRUST") return "HIGH";
    if (band === "HIGH_SKILL_LOW_TRUST") return "NEW_EXPERIENCED";
    if (band === "NEW_EXPERIENCED_TRIAL") return "NEW_EXPERIENCED";

    if (band === "MEDIUM_SKILL_TRUSTED" || band === "MEDIUM_SKILL_IDLE") {
        return "MEDIUM";
    }

    if (band === "LOW_LEVEL_VERIFIED" || band === "HELPER_GENERAL") {
        return "LOW";
    }

    if (["MASTER", "SENIOR"].includes(skillBand) && ["TRIAL", "UNKNOWN"].includes(trustLevel)) {
        return "NEW_EXPERIENCED";
    }

    if (["MASTER", "SENIOR"].includes(skillBand)) return "HIGH";
    if (["SKILLED", "SEMI_SKILLED"].includes(skillBand)) return "MEDIUM";
    if (skillBand === "HELPER") return "LOW";

    return "LOW";
}

function getCrewRatioPolicy({ role = {} }) {
    const roleKey = normalizeUpper(role.roleKey || "");
    const tradeKey = normalizeUpper(role.tradeKey || "");
    const roleName = normalizeUpper(role.roleName || "");

    // Helper role is itself a helper requirement.
    // Do not force senior/medium ratio for a helper-only seat.
    if (
        roleKey === "HELPER" ||
        tradeKey === "HELPER" ||
        roleName.includes("HELPER")
    ) {
        return {
            riskLevel: "LOW",
            minHighRatio: 0,
            minMediumRatio: 0,
            maxLowRatio: 1,
            maxNewExperiencedRatio: 0.35,
            lowOnlyAsHelper: false,
            newWorkerOnlyWithSenior: false,
            requireSeniorAnchor: false,
        };
    }

    const riskLevel = getRiskLevel(role);

    if (riskLevel === "CRITICAL") {
        return {
            riskLevel,
            minHighRatio: 0.6,
            minMediumRatio: 0.3,
            maxLowRatio: 0.1,
            maxNewExperiencedRatio: 0.1,
            lowOnlyAsHelper: true,
            newWorkerOnlyWithSenior: true,
            requireSeniorAnchor: true,
        };
    }

    if (riskLevel === "HIGH") {
        return {
            riskLevel,
            minHighRatio: 0.4,
            minMediumRatio: 0.35,
            maxLowRatio: 0.2,
            maxNewExperiencedRatio: 0.2,
            lowOnlyAsHelper: true,
            newWorkerOnlyWithSenior: true,
            requireSeniorAnchor: true,
        };
    }

    if (riskLevel === "MEDIUM") {
        return {
            riskLevel,
            minHighRatio: 0.25,
            minMediumRatio: 0.25,
            maxLowRatio: 0.45,
            maxNewExperiencedRatio: 0.25,
            lowOnlyAsHelper: true,
            newWorkerOnlyWithSenior: true,
            requireSeniorAnchor: false,
        };
    }

    return {
        riskLevel,
        minHighRatio: 0.15,
        minMediumRatio: 0.25,
        maxLowRatio: 0.6,
        maxNewExperiencedRatio: 0.35,
        lowOnlyAsHelper: false,
        newWorkerOnlyWithSenior: false,
        requireSeniorAnchor: false,
    };
}

function getRequiredCounts({ requiredWorkers, policy }) {
    const required = Math.max(1, safeNumber(requiredWorkers, 1));

    return {
        minHigh: Math.floor(required * policy.minHighRatio),
        minMedium: Math.floor(required * policy.minMediumRatio),
        maxLow: Math.max(0, Math.ceil(required * policy.maxLowRatio)),
        maxNewExperienced: Math.max(
            0,
            Math.floor(required * policy.maxNewExperiencedRatio)
        ),
    };
}

function countGroups(candidates = []) {
    const counts = {
        HIGH: 0,
        MEDIUM: 0,
        LOW: 0,
        NEW_EXPERIENCED: 0,
        TOTAL: 0,
    };

    for (const candidate of candidates) {
        const group = candidate.levelGroup || getCandidateLevelGroup(candidate);
        if (counts[group] != null) counts[group] += 1;
        counts.TOTAL += 1;
    }

    return counts;
}

function annotateCandidate(candidate, role, policy) {
    const levelGroup = getCandidateLevelGroup(candidate);

    let crewRole = "WORKER";
    let utilizationReason = "";
    let isTrialWorker = false;
    let isNewExperiencedWorker = false;
    let isLowLevelUtilizationWorker = false;

    if (levelGroup === "HIGH") {
        crewRole = "LEAD";
    }

    if (levelGroup === "MEDIUM") {
        crewRole = "WORKER";
    }

    if (levelGroup === "LOW") {
        crewRole = policy.lowOnlyAsHelper ? "HELPER" : "SUPPORT";
        utilizationReason = "LOW_LEVEL_HELPER";
        isLowLevelUtilizationWorker = true;
    }

    if (levelGroup === "NEW_EXPERIENCED") {
        crewRole = policy.newWorkerOnlyWithSenior ? "WORKER" : "LEAD";
        utilizationReason = "NEW_WORKER_TRIAL";
        isTrialWorker = true;
        isNewExperiencedWorker = true;
    }

    return {
        ...candidate,
        levelGroup,
        crewRole,
        utilizationReason,
        isTrialWorker,
        isNewExperiencedWorker,
        isLowLevelUtilizationWorker,
        riskLevel: policy.riskLevel,
    };
}

function splitCandidates(candidates = [], role, policy) {
    const annotated = candidates.map((candidate) =>
        annotateCandidate(candidate, role, policy)
    );

    return {
        high: annotated
            .filter((candidate) => candidate.levelGroup === "HIGH")
            .sort((a, b) => Number(b.finalScore || 0) - Number(a.finalScore || 0)),

        medium: annotated
            .filter((candidate) => candidate.levelGroup === "MEDIUM")
            .sort((a, b) => Number(b.finalScore || 0) - Number(a.finalScore || 0)),

        low: annotated
            .filter((candidate) => candidate.levelGroup === "LOW")
            .sort((a, b) => Number(b.finalScore || 0) - Number(a.finalScore || 0)),

        newExperienced: annotated
            .filter((candidate) => candidate.levelGroup === "NEW_EXPERIENCED")
            .sort((a, b) => Number(b.finalScore || 0) - Number(a.finalScore || 0)),
    };
}

function pickFromGroup(group, count, selectedWorkerIds) {
    const picked = [];

    for (const candidate of group) {
        if (picked.length >= count) break;

        if (selectedWorkerIds.has(String(candidate.workerId))) continue;

        picked.push(candidate);
        selectedWorkerIds.add(String(candidate.workerId));
    }

    return picked;
}

function attachMentors(selected = []) {
    const seniorAnchors = selected.filter((item) =>
        ["HIGH", "MEDIUM"].includes(item.levelGroup)
    );

    if (!seniorAnchors.length) return selected;

    let anchorIndex = 0;

    return selected.map((candidate) => {
        if (
            !["LOW", "NEW_EXPERIENCED"].includes(candidate.levelGroup) ||
            candidate.mentorWorkerId
        ) {
            return candidate;
        }

        const mentor = seniorAnchors[anchorIndex % seniorAnchors.length];
        anchorIndex += 1;

        return {
            ...candidate,
            mentorWorkerId: mentor.workerId,
            matchReasons: [
                ...(candidate.matchReasons || []),
                `Attached under senior/verified worker ${mentor.workerSnapshot?.name || ""}`.trim(),
            ].filter(Boolean),
        };
    });
}

function fillRemaining({
    selected,
    groups,
    required,
    selectedWorkerIds,
    policy,
    requiredCounts,
}) {
    const remainingSlots = () => Math.max(0, required - selected.length);

    // Prefer more medium/high first.
    if (remainingSlots() > 0) {
        selected.push(
            ...pickFromGroup(groups.high, remainingSlots(), selectedWorkerIds)
        );
    }

    if (remainingSlots() > 0) {
        selected.push(
            ...pickFromGroup(groups.medium, remainingSlots(), selectedWorkerIds)
        );
    }

    const currentCounts = countGroups(selected);

    const remainingNewAllowed = Math.max(
        0,
        requiredCounts.maxNewExperienced - currentCounts.NEW_EXPERIENCED
    );

    if (remainingSlots() > 0 && remainingNewAllowed > 0) {
        selected.push(
            ...pickFromGroup(
                groups.newExperienced,
                Math.min(remainingSlots(), remainingNewAllowed),
                selectedWorkerIds
            )
        );
    }

    const countsAfterNew = countGroups(selected);
    const remainingLowAllowed = Math.max(
        0,
        requiredCounts.maxLow - countsAfterNew.LOW
    );

    if (remainingSlots() > 0 && remainingLowAllowed > 0) {
        selected.push(
            ...pickFromGroup(
                groups.low,
                Math.min(remainingSlots(), remainingLowAllowed),
                selectedWorkerIds
            )
        );
    }

    return selected;
}

export function buildMixedCrewCandidateCombination({
    role,
    candidates = [],
    requiredWorkers = null,
    limit = null,
}) {
    const required = Math.max(
        1,
        safeNumber(requiredWorkers ?? role?.requiredWorkers, 1)
    );

    const policy = getCrewRatioPolicy({ role });
    const requiredCounts = getRequiredCounts({
        requiredWorkers: required,
        policy,
    });

    const groups = splitCandidates(candidates, role, policy);
    const selectedWorkerIds = new Set();
    const selected = [];

    // 1. Pick senior/high anchors first for high-risk and critical work.
    if (policy.requireSeniorAnchor) {
        selected.push(
            ...pickFromGroup(groups.high, requiredCounts.minHigh, selectedWorkerIds)
        );
    } else {
        selected.push(
            ...pickFromGroup(
                groups.high,
                Math.min(groups.high.length, requiredCounts.minHigh),
                selectedWorkerIds
            )
        );
    }

    // 2. Pick medium workers for stability.
    selected.push(
        ...pickFromGroup(groups.medium, requiredCounts.minMedium, selectedWorkerIds)
    );

    // 3. If high anchors are not enough, compensate with medium workers.
    const counts = countGroups(selected);
    const highShortage = Math.max(0, requiredCounts.minHigh - counts.HIGH);

    if (highShortage > 0) {
        selected.push(
            ...pickFromGroup(groups.medium, highShortage, selectedWorkerIds)
        );
    }

    // 4. Fill remaining using safe ratio limits.
    fillRemaining({
        selected,
        groups,
        required: limit ? Math.min(limit, required) : required,
        selectedWorkerIds,
        policy,
        requiredCounts,
    });

    const finalSelected = attachMentors(selected).slice(0, limit || required);
    const finalCounts = countGroups(finalSelected);

    const hasEnoughSeniorAnchor =
        !policy.requireSeniorAnchor || finalCounts.HIGH >= 1 || finalCounts.MEDIUM >= 2;

    const safetyOk =
        hasEnoughSeniorAnchor &&
        finalCounts.LOW <= requiredCounts.maxLow &&
        finalCounts.NEW_EXPERIENCED <= requiredCounts.maxNewExperienced;

    return {
        selectedCandidates: finalSelected,
        policy,
        requiredCounts,
        finalCounts,
        safetyOk,
        shortage: Math.max(0, required - finalSelected.length),
        notes: [
            `Risk level: ${policy.riskLevel}`,
            `Required: ${required}`,
            `Selected high: ${finalCounts.HIGH}`,
            `Selected medium: ${finalCounts.MEDIUM}`,
            `Selected low/helper: ${finalCounts.LOW}`,
            `Selected new experienced trial: ${finalCounts.NEW_EXPERIENCED}`,
            safetyOk ? "Crew combination is safe" : "Crew combination needs stronger senior/medium balance",
        ],
    };
}

export function shouldUseMixedCrewLayer({ waveLayer, role }) {
    if (waveLayer === "MIXED_UTILIZATION") return true;

    const riskLevel = getRiskLevel(role);

    // For critical/high roles, even expanded waves should preserve ratio safety.
    if (["HIGH", "CRITICAL"].includes(riskLevel) && waveLayer === "EXPANDED_STATION") {
        return true;
    }

    return false;
}

export function decorateCandidateForParticipation(candidate) {
    return {
        crewRole: candidate.crewRole || "WORKER",
        isTrialWorker: Boolean(candidate.isTrialWorker),
        isNewExperiencedWorker: Boolean(candidate.isNewExperiencedWorker),
        isLowLevelUtilizationWorker: Boolean(candidate.isLowLevelUtilizationWorker),
        mentorWorkerId: candidate.mentorWorkerId || null,
        utilizationReason: candidate.utilizationReason || "",
    };
}