import VendorUsers from "../../models/VendorUsers.js";
import WorkerSkillProfile from "../../models/intelligence/WorkerSkillProfile.js";
import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import WorkerPerformanceProfile from "../../models/intelligence/WorkerPerformanceProfile.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";

const LEGACY_TRADE_ALIASES = {
    TILING: [
        "TILING",
        "TILE_MASON",
        "TILE",
        "TILES",
        "FLOOR_TILING",
        "BATHROOM_TILING",
        "WALL_TILING",
        "TILE_GROUTING",
        "STONE_WORK",
    ],

    TILE_MASON: [
        "TILING",
        "TILE_MASON",
        "FLOOR_TILING",
        "BATHROOM_TILING",
        "WALL_TILING",
        "TILE_GROUTING",
        "STONE_WORK",
    ],

    HELPER: [
        "HELPER",
        "GENERAL_HELPER",
        "MATERIAL_HANDLING",
        "CLEANING",
        "LOADING_UNLOADING",
        "LABOUR",
        "LABOR",
    ],

    RCC: [
        "RCC",
        "SHUTTERING",
        "BAR_BENDING",
        "CONCRETE_POUR",
        "VIBRATOR_OPERATOR",
        "SLAB_WORK",
    ],

    SHUTTERING: [
        "RCC",
        "SHUTTERING",
        "SHUTTERING_CARPENTER",
        "CARPENTER",
        "SLAB_WORK",
        "COLUMN",
        "BEAM",
    ],

    SHUTTERING_CARPENTER: [
        "RCC",
        "SHUTTERING",
        "SHUTTERING_CARPENTER",
        "CARPENTER",
        "SLAB_WORK",
    ],

    BAR_BENDING: [
        "RCC",
        "BAR_BENDING",
        "BAR_BENDER",
        "STEEL_FIXING",
        "REINFORCEMENT",
        "SLAB_WORK",
    ],

    BAR_BENDER: [
        "RCC",
        "BAR_BENDING",
        "BAR_BENDER",
        "STEEL_FIXING",
        "REINFORCEMENT",
        "SLAB_WORK",
    ],

    MASONRY: [
        "MASONRY",
        "BRICKWORK",
        "BLOCKWORK",
        "PLASTERING",
        "PCC_BED",
    ],

    PAINTING: [
        "PAINTING",
        "PUTTY",
        "PRIMER",
        "TEXTURE_PAINT",
    ],

    ELECTRICAL: [
        "ELECTRICAL",
        "CONCEALED_WIRING",
        "DB_INSTALLATION",
        "CONDUIT_WORK",
        "SWITCH_SOCKET_FIXING",
    ],

    PLUMBING: [
        "PLUMBING",
        "PIPELINE_LAYOUT",
        "BATHROOM_FITTINGS",
        "CPVC_WORK",
        "UPVC_DRAINAGE",
    ],

    INTERIOR: [
        "INTERIOR",
        "GYPSUM_WORK",
        "FALSE_CEILING",
        "MODULAR_CARPENTER",
        "PANEL_WORK",
    ],
};

function normalizeSkillToken(value = "") {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/-/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function expandTradeAliases(value = "") {
    const key = normalizeSkillToken(value);

    const aliases = new Set();

    if (key) aliases.add(key);

    const direct = LEGACY_TRADE_ALIASES[key] || [];

    for (const item of direct) {
        aliases.add(normalizeSkillToken(item));
    }

    // Reverse lookup: if roleKey is TILE_MASON, include parent TILING aliases.
    for (const [tradeKey, values] of Object.entries(LEGACY_TRADE_ALIASES)) {
        const normalizedValues = values.map(normalizeSkillToken);

        if (normalizedValues.includes(key)) {
            aliases.add(normalizeSkillToken(tradeKey));

            for (const item of values) {
                aliases.add(normalizeSkillToken(item));
            }
        }
    }

    return [...aliases].filter(Boolean);
}

function isHelperRole(role = {}) {
    const tokens = [role.tradeKey, role.roleKey, role.roleName]
        .map(normalizeSkillToken)
        .filter(Boolean);

    return tokens.includes("HELPER") || tokens.includes("GENERAL_HELPER");
}

function buildRoleSkillAliases(role = {}) {
    const aliases = new Set();

    const addAliases = (value) => {
        for (const alias of expandTradeAliases(value)) {
            aliases.add(alias);
        }
    };

    // IMPORTANT: Helper must remain a real helper role.
    // Do not inherit packageType/packageTitle such as BAR_BENDING/SHUTTERING,
    // otherwise skilled workers receive helper offers for the same pool.
    if (isHelperRole(role)) {
        addAliases("HELPER");
        addAliases("GENERAL_HELPER");
        addAliases("LABOUR");
        addAliases("LABOR");
        addAliases("MATERIAL_HANDLING");
        addAliases("LOADING_UNLOADING");
        addAliases("CLEANING");
        return [...aliases].filter(Boolean);
    }

    addAliases(role.tradeKey);
    addAliases(role.roleKey);
    addAliases(role.roleName);
    addAliases(role.packageType);
    addAliases(role.packageTitle);

    return [...aliases].filter(Boolean);
}

function collectWorkerLegacySkillTokens(worker = {}) {
    const tokens = new Set();

    const add = (value) => {
        const token = normalizeSkillToken(value);
        if (token) tokens.add(token);
    };

    add(worker.department);
    add(worker.skillCategory);
    add(worker.externalExperience?.claimedTrade);
    add(worker.externalExperience?.previousRole);

    for (const skill of worker.skills || []) {
        add(skill);
    }

    for (const skill of worker.externalExperience?.claimedSkills || []) {
        add(skill);
    }

    for (const skill of worker.externalExperience?.previousWorkTypes || []) {
        add(skill);
    }

    for (const skill of worker.externalExperience?.toolsKnowledge || []) {
        add(skill);
    }

    const skillsV2 = worker.skillsV2 || {};

    for (const domain of Object.values(skillsV2)) {
        if (!domain || typeof domain !== "object") continue;

        for (const [mainSkill, subSkills] of Object.entries(domain)) {
            add(mainSkill);

            if (Array.isArray(subSkills)) {
                for (const subSkill of subSkills) {
                    add(subSkill);
                }
            }
        }
    }

    return [...tokens];
}

function workerMatchesRoleLegacy(worker = {}, role = {}) {
    const roleAliases = new Set(buildRoleSkillAliases(role));

    const workerTokens = collectWorkerLegacySkillTokens(worker);

    for (const token of workerTokens) {
        if (roleAliases.has(token)) {
            return true;
        }

        const tokenAliases = expandTradeAliases(token);

        for (const alias of tokenAliases) {
            if (roleAliases.has(alias)) {
                return true;
            }
        }
    }

    return false;
}

function resolveLegacySkillBand(worker = {}) {
    const category = normalizeSkillToken(worker.skillCategory);
    const level = Number(worker.skillLevel || 0);

    // Helper must remain HELPER even if seed gave skillLevel 2/3.
    if (category === "HELPER") return "HELPER";

    if (category === "EXPERT" || level >= 3) return "SENIOR";
    if (category === "SKILLED" || level === 2) return "SKILLED";

    if (
        category === "SEMISKILLED" ||
        category === "SEMI_SKILLED" ||
        level === 1
    ) {
        return "SEMI_SKILLED";
    }

    const externalBand = String(worker.externalExperience?.skillBand || "").toUpperCase();

    if (externalBand && externalBand !== "UNKNOWN") {
        return externalBand;
    }

    return "UNKNOWN";
}

function resolveLegacyTrustLevel(worker = {}) {
    const trust = String(worker.warkrTrust?.trustLevel || "").toUpperCase();

    if (trust === "BLOCKED") return "BLOCKED";
    if (trust === "RESTRICTED") return "RESTRICTED";
    if (trust === "ELITE") return "ELITE";
    if (trust === "TRUSTED") return "TRUSTED";
    if (trust === "VERIFIED") return "VERIFIED";
    if (trust === "TRIAL") return "TRIAL";

    // Current seeded workers are APPROVED but trustLevel is UNKNOWN.
    // For offer generation, approved active workers must be usable.
    if (worker.approvalStatus === "APPROVED" && worker.isActive) {
        return "VERIFIED";
    }

    return "UNKNOWN";
}

function clamp(value, min = 0, max = 100) {
    const num = Number(value || 0);
    return Math.max(min, Math.min(max, num));
}

function normalizeKey(value = "") {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function normalizeLowerKey(value = "") {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_]/g, "");
}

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

function haversineDistanceKm(lat1, lon1, lat2, lon2) {
    const toRad = (value) => (value * Math.PI) / 180;
    const R = 6371;

    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
}

function getWorkerBaseLocation(worker) {
    const operationBase = worker?.operationProfile?.baseLocation || {};
    const profileBase = worker?.baseLocation || {};
    const currentLocation = worker?.currentLocation || {};

    const latitude =
        operationBase.latitude ??
        profileBase.latitude ??
        currentLocation.latitude ??
        null;

    const longitude =
        operationBase.longitude ??
        profileBase.longitude ??
        currentLocation.longitude ??
        null;

    if (latitude == null || longitude == null) {
        return {
            latitude: null,
            longitude: null,
            fromType: "UNKNOWN",
        };
    }

    if (operationBase.latitude != null && operationBase.longitude != null) {
        return {
            latitude,
            longitude,
            fromType: "HOME",
        };
    }

    if (currentLocation.latitude != null && currentLocation.longitude != null) {
        return {
            latitude,
            longitude,
            fromType: "CURRENT_LOCATION",
        };
    }

    return {
        latitude,
        longitude,
        fromType: "UNKNOWN",
    };
}

function getSiteLocation({ pool, workOrder }) {
    const siteSnapshot = pool?.siteSnapshot || {};
    const addressSnapshot = workOrder?.addressSnapshot || {};

    const latitude =
        siteSnapshot.latitude ??
        addressSnapshot.latitude ??
        addressSnapshot.lat ??
        null;

    const longitude =
        siteSnapshot.longitude ??
        addressSnapshot.longitude ??
        addressSnapshot.lng ??
        null;

    return {
        latitude,
        longitude,
    };
}

function calculateDistance({ worker, pool, workOrder }) {
    const workerLocation = getWorkerBaseLocation(worker);
    const siteLocation = getSiteLocation({ pool, workOrder });

    if (
        workerLocation.latitude == null ||
        workerLocation.longitude == null ||
        siteLocation.latitude == null ||
        siteLocation.longitude == null
    ) {
        return {
            distanceKm: null,
            fromType: workerLocation.fromType || "UNKNOWN",
        };
    }

    const distanceKm = haversineDistanceKm(
        Number(workerLocation.latitude),
        Number(workerLocation.longitude),
        Number(siteLocation.latitude),
        Number(siteLocation.longitude)
    );

    return {
        distanceKm: Number(distanceKm.toFixed(2)),
        fromType: workerLocation.fromType || "UNKNOWN",
    };
}

function calculateDistanceScore(distanceKm) {
    if (distanceKm == null) return 45;

    if (distanceKm <= 3) return 100;
    if (distanceKm <= 5) return 92;
    if (distanceKm <= 8) return 84;
    if (distanceKm <= 12) return 74;
    if (distanceKm <= 18) return 62;
    if (distanceKm <= 25) return 50;
    if (distanceKm <= 35) return 36;

    return 20;
}

function getSkillBandValue(skillBand) {
    switch (skillBand) {
        case "MASTER":
            return 100;
        case "SENIOR":
            return 88;
        case "SKILLED":
            return 74;
        case "SEMI_SKILLED":
            return 55;
        case "HELPER":
            return 35;
        default:
            return 40;
    }
}

function getTrustLevelValue(trustLevel) {
    switch (trustLevel) {
        case "ELITE":
            return 100;
        case "TRUSTED":
            return 88;
        case "VERIFIED":
            return 74;
        case "TRIAL":
            return 52;
        case "UNKNOWN":
            return 45;
        case "RESTRICTED":
            return 20;
        case "BLOCKED":
            return 0;
        default:
            return 45;
    }
}

function getWorkerPrimarySkillTradeKeys({ worker, skillProfile }) {
    const keys = new Set();

    if (Array.isArray(skillProfile?.trades)) {
        for (const trade of skillProfile.trades) {
            if (trade?.tradeKey) {
                keys.add(normalizeLowerKey(trade.tradeKey));
                keys.add(normalizeKey(trade.tradeKey));
            }
        }
    }

    if (Array.isArray(worker?.skills)) {
        for (const skill of worker.skills) {
            keys.add(normalizeLowerKey(skill));
            keys.add(normalizeKey(skill));
        }
    }

    const externalTrade = worker?.externalExperience?.claimedTrade;
    if (externalTrade) {
        keys.add(normalizeLowerKey(externalTrade));
        keys.add(normalizeKey(externalTrade));
    }

    return Array.from(keys).filter(Boolean);
}

function findMatchingTrade({ role, worker, skillProfile }) {
    const roleTradeLower = normalizeLowerKey(role?.tradeKey);
    const roleTradeUpper = normalizeKey(role?.tradeKey);
    const roleKeyLower = normalizeLowerKey(role?.roleKey);

    const trades = Array.isArray(skillProfile?.trades)
        ? skillProfile.trades
        : [];

    const directTrade = trades.find((trade) => {
        const tradeKeyLower = normalizeLowerKey(trade?.tradeKey);
        const tradeKeyUpper = normalizeKey(trade?.tradeKey);

        return tradeKeyLower === roleTradeLower || tradeKeyUpper === roleTradeUpper;
    });

    if (directTrade) {
        return {
            matched: true,
            source: "WORKER_SKILL_PROFILE",
            trade: directTrade,
        };
    }

    const externalTradeLower = normalizeLowerKey(worker?.externalExperience?.claimedTrade);
    const externalTradeUpper = normalizeKey(worker?.externalExperience?.claimedTrade);

    if (
        externalTradeLower &&
        (externalTradeLower === roleTradeLower ||
            externalTradeUpper === roleTradeUpper ||
            roleKeyLower.includes(externalTradeLower))
    ) {
        return {
            matched: true,
            source: "EXTERNAL_EXPERIENCE",
            trade: null,
        };
    }

    const workerSkills = Array.isArray(worker?.skills) ? worker.skills : [];
    const hasLegacySkill = workerSkills.some((skill) => {
        const normalized = normalizeLowerKey(skill);
        return normalized === roleTradeLower || roleKeyLower.includes(normalized);
    });

    if (hasLegacySkill) {
        return {
            matched: true,
            source: "LEGACY_SKILLS",
            trade: null,
        };
    }

    return {
        matched: false,
        source: "NO_MATCH",
        trade: null,
    };
}

function calculateSkillScore({ worker, skillProfile, role }) {
    const legacyMatch = workerMatchesRoleLegacy(worker, role);

    if (!legacyMatch) {
        return {
            skillScore: 0,
            skillBand: "UNKNOWN",
            skillConfidence: "UNKNOWN",
            matchedSkills: [],
            skillMatched: false,
            skillSource: "NO_MATCH",
        };
    }

    const roleKey = normalizeSkillToken(role?.roleKey);
    const tradeKey = normalizeSkillToken(role?.tradeKey);

    const externalBand = String(worker.externalExperience?.skillBand || "").toUpperCase();

    const skillBand =
        skillProfile?.overallSkillBand ||
        (externalBand && externalBand !== "UNKNOWN"
            ? externalBand
            : resolveLegacySkillBand(worker));

    const externalConfidence = String(
        worker.externalExperience?.skillConfidence || ""
    ).toUpperCase();

    const skillConfidence =
        externalConfidence && externalConfidence !== "UNKNOWN"
            ? externalConfidence
            : skillProfile?.skillConfidence || "MEDIUM";

    let base = 45;

    if (skillBand === "MASTER") base = 95;
    else if (skillBand === "SENIOR") base = 85;
    else if (skillBand === "SKILLED") base = 72;
    else if (skillBand === "SEMI_SKILLED") base = 58;
    else if (skillBand === "HELPER") base = 55;

    // Direct helper role match should not be treated as low-quality mismatch.
    if (roleKey === "HELPER" || tradeKey === "HELPER") {
        if (normalizeSkillToken(worker.department) === "HELPER") {
            base = Math.max(base, 75);
        }

        if (skillBand === "HELPER") {
            base = Math.max(base, 72);
        }
    }

    // Direct tiling role match boost.
    if (roleKey === "TILE_MASON" || tradeKey === "TILING") {
        if (normalizeSkillToken(worker.department) === "TILING") {
            base = Math.max(base, 78);
        }
    }

    const roleAliases = buildRoleSkillAliases(role);

    const matchedSkills = collectWorkerLegacySkillTokens(worker).filter((token) =>
        roleAliases.includes(token)
    );

    return {
        skillScore: base,
        skillBand,
        skillConfidence,
        matchedSkills,
        skillMatched: true,
        skillSource: "LEGACY_VENDOR_USER",
    };
}

function calculateExternalExperienceScore(worker) {
    const external = worker?.externalExperience || {};
    const screenScore = Number(external.experienceScreenScore || 0);
    const bandScore = getSkillBandValue(external.skillBand || "UNKNOWN");

    if (!external.claimedTrade) return 40;

    return clamp(screenScore * 0.7 + bandScore * 0.3);
}

function calculateWarkrTrustScore(worker = {}) {
    const trustLevel = resolveLegacyTrustLevel(worker);
    const trustScore = Number(worker.warkrTrust?.trustScore || 50);

    if (trustLevel === "ELITE") return 95;
    if (trustLevel === "TRUSTED") return 88;
    if (trustLevel === "VERIFIED") return Math.max(72, trustScore);
    if (trustLevel === "TRIAL") return Math.max(55, trustScore);
    if (trustLevel === "UNKNOWN") {
        if (worker.approvalStatus === "APPROVED" && worker.isActive) {
            return 68;
        }

        return 45;
    }

    return 0;
}

function calculateAvailabilityScore(availability) {
    if (!availability) return 45;

    if (availability.currentStatus === "AVAILABLE") return 100;
    if (availability.currentStatus === "BOOKED") return 45;
    if (availability.currentStatus === "ON_SITE") return 10;
    if (availability.currentStatus === "ON_LEAVE") return 0;
    if (availability.currentStatus === "BLOCKED") return 0;
    if (availability.currentStatus === "INACTIVE") return 0;

    return 40;
}

function calculatePerformanceScore(performance, field, fallback = 65) {
    return clamp(performance?.[field] ?? fallback);
}

function calculateNoShowPenalty(performance) {
    const count = Number(performance?.noShowCount || 0);

    if (count >= 5) return 35;
    if (count >= 3) return 25;
    if (count >= 2) return 15;
    if (count >= 1) return 8;

    return 0;
}

function calculateComplaintPenalty(performance) {
    const cancelledJobs = Number(performance?.cancelledJobs || 0);

    if (cancelledJobs >= 5) return 20;
    if (cancelledJobs >= 3) return 12;
    if (cancelledJobs >= 1) return 5;

    return 0;
}

function calculateOverworkPenalty({ availability, activeFutureCount = 0 }) {
    const maxAssignments = Number(availability?.maxActiveAssignments || 1);
    const activeAssignments = Number(availability?.activeAssignmentCount || 0);

    if (activeAssignments + activeFutureCount >= maxAssignments) return 25;
    if (activeAssignments > 0) return 10;

    return 0;
}

function calculateIdleDays({ performance, latestParticipation, latestWorkerJob }) {
    const dateCandidates = [
        latestWorkerJob?.completedAt,
        latestWorkerJob?.updatedAt,
        latestWorkerJob?.createdAt,
        latestParticipation?.completedAt,
        latestParticipation?.updatedAt,
        latestParticipation?.createdAt,
        performance?.lastCalculatedAt,
    ]
        .map((item) => safeDate(item))
        .filter(Boolean);

    if (!dateCandidates.length) {
        return 2;
    }

    const latest = dateCandidates.sort((a, b) => b.getTime() - a.getTime())[0];
    const diffMs = Date.now() - latest.getTime();

    return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

function calculateIdlePriorityScore(idleDays) {
    const days = Number(idleDays || 0);

    if (days >= 7) return 35;
    if (days >= 5) return 28;
    if (days >= 3) return 20;
    if (days >= 2) return 14;
    if (days >= 1) return 7;

    return 0;
}

function calculateWorkerLevelScore({ worker, skillProfile }) {
    const legacySkillLevel = Number(worker?.skillLevel || 1);
    const skillProfileScore = Number(skillProfile?.skillScore || 40);
    const trustLevel = worker?.warkrTrust?.trustLevel || "UNKNOWN";

    const legacyLevelScore = clamp(legacySkillLevel * 20);
    const trustScore = getTrustLevelValue(trustLevel);

    return clamp(skillProfileScore * 0.45 + legacyLevelScore * 0.25 + trustScore * 0.3);
}

function buildWorkerBand({ worker, skillScore, warkrTrustScore, idleDays }) {
    const trustLevel = worker?.warkrTrust?.trustLevel || "UNKNOWN";
    const skillBand = worker?.externalExperience?.skillBand || "UNKNOWN";
    const platformHistory = worker?.warkrTrust?.platformHistoryStatus || "NO_DATA";
    const isTrial = trustLevel === "TRIAL" || platformHistory === "NO_DATA";

    if (trustLevel === "BLOCKED" || trustLevel === "RESTRICTED") {
        return "BLOCKED";
    }

    if (skillScore >= 78 && warkrTrustScore >= 72) {
        return "HIGH_SKILL_HIGH_TRUST";
    }

    if (skillScore >= 72 && isTrial) {
        return "HIGH_SKILL_LOW_TRUST";
    }

    if (skillScore >= 58 && warkrTrustScore >= 65) {
        return idleDays >= 1 ? "MEDIUM_SKILL_IDLE" : "MEDIUM_SKILL_TRUSTED";
    }

    if (["SENIOR", "MASTER", "SKILLED"].includes(skillBand) && isTrial) {
        return "NEW_EXPERIENCED_TRIAL";
    }

    if (skillScore >= 35 && warkrTrustScore >= 45) {
        return "LOW_LEVEL_VERIFIED";
    }

    return "HELPER_GENERAL";
}

function buildMatchReasons({
    role,
    skillMatched,
    skillSource,
    workerBand,
    distanceKm,
    idleDays,
    trustLevel,
    skillBand,
}) {
    const reasons = [];

    if (skillMatched) {
        reasons.push(`Skill matched for ${role.roleName || role.roleKey}`);
    }

    if (skillSource === "EXTERNAL_EXPERIENCE") {
        reasons.push("Real-world experience matched");
    }

    if (skillSource === "WORKER_SKILL_PROFILE") {
        reasons.push("Warkr skill profile matched");
    }

    if (distanceKm != null) {
        reasons.push(`Approx ${distanceKm} km from site`);
    }

    if (idleDays >= 2) {
        reasons.push(`Idle for ${idleDays} days`);
    }

    if (trustLevel && trustLevel !== "UNKNOWN") {
        reasons.push(`Warkr trust: ${trustLevel}`);
    }

    if (skillBand && skillBand !== "UNKNOWN") {
        reasons.push(`Skill band: ${skillBand}`);
    }

    if (workerBand) {
        reasons.push(`Worker band: ${workerBand}`);
    }

    return reasons;
}

function isHardReservationStatus(status = "") {
    return ["CONFIRMED", "LOCKED", "ALLOCATED", "JOINED", "CHECKED_IN", "WORK_STARTED"].includes(
        String(status || "").toUpperCase()
    );
}

function isSoftReservationStatus(status = "") {
    return ["SELECTED", "STANDBY", "BACKUP", "SHORTLISTED"].includes(
        String(status || "").toUpperCase()
    );
}

async function getWorkerConflictSummary({ workerId, workWindow, currentPoolId = null }) {
    const startAt = workWindow?.startAt || null;
    const endAt = workWindow?.endAt || null;

    if (!startAt || !endAt) {
        return {
            hardConflictCount: 0,
            softConflictCount: 0,
            ignoredConflictCount: 0,
            conflictPoolIds: [],
        };
    }

    const participations = await WorkerPoolParticipation.find({
        workerId,
        isActive: true,
        status: {
            $in: [
                "SELECTED",
                "STANDBY",
                "BACKUP",
                "CONFIRMED",
                "LOCKED",
                "JOINED",
                "SHORTLISTED",
                "ALLOCATED",
                "CHECKED_IN",
                "WORK_STARTED",
            ],
        },
    })
        .select("poolId workOrderId workWindow status")
        .lean();

    const overlapping = participations.filter((item) => {
        if (currentPoolId && String(item.poolId || "") === String(currentPoolId)) {
            return false;
        }

        return hasOverlap(
            startAt,
            endAt,
            item.workWindow?.startAt,
            item.workWindow?.endAt
        );
    });

    if (!overlapping.length) {
        return {
            hardConflictCount: 0,
            softConflictCount: 0,
            ignoredConflictCount: 0,
            conflictPoolIds: [],
        };
    }

    const poolIds = [...new Set(overlapping.map((item) => String(item.poolId || "")).filter(Boolean))];
    const pools = await WorkerPool.find({ _id: { $in: poolIds } })
        .select("status isActive lockedAt cancelledAt completedAt workWindow")
        .lean();
    const poolMap = new Map(pools.map((pool) => [String(pool._id), pool]));

    let hardConflictCount = 0;
    let softConflictCount = 0;
    let ignoredConflictCount = 0;
    const conflictPoolIds = [];

    for (const item of overlapping) {
        const pool = poolMap.get(String(item.poolId || ""));
        const poolStatus = String(pool?.status || "").toUpperCase();

        if (!pool || pool.isActive === false || ["CANCELLED", "COMPLETED"].includes(poolStatus)) {
            ignoredConflictCount += 1;
            continue;
        }

        if (isHardReservationStatus(item.status) || pool.lockedAt || poolStatus === "LOCKED") {
            hardConflictCount += 1;
            conflictPoolIds.push(String(item.poolId || ""));
            continue;
        }

        if (isSoftReservationStatus(item.status)) {
            softConflictCount += 1;
            conflictPoolIds.push(String(item.poolId || ""));
            continue;
        }
    }

    return {
        hardConflictCount,
        softConflictCount,
        ignoredConflictCount,
        conflictPoolIds: [...new Set(conflictPoolIds)].filter(Boolean),
    };
}

async function getLatestWorkerActivity({ workerId }) {
    const [latestParticipation, latestWorkerJob] = await Promise.all([
        WorkerPoolParticipation.findOne({
            workerId,
            isActive: true,
        })
            .sort({ updatedAt: -1 })
            .select("status updatedAt createdAt completedAt")
            .lean(),

        WorkerJob.findOne({
            workerId,
            isActive: true,
        })
            .sort({ updatedAt: -1 })
            .select("status updatedAt createdAt completedAt")
            .lean(),
    ]);

    return {
        latestParticipation,
        latestWorkerJob,
    };
}

export async function loadWorkerScoringContext(workerId) {
    const [worker, skillProfile, availability, performance] = await Promise.all([
        VendorUsers.findById(workerId).lean(),

        WorkerSkillProfile.findOne({
            workerId,
            isActive: true,
        }).lean(),

        WorkerAvailability.findOne({
            workerId,
            isActive: true,
        }).lean(),

        WorkerPerformanceProfile.findOne({
            workerId,
            isActive: true,
        }).lean(),
    ]);

    return {
        worker,
        skillProfile,
        availability,
        performance,
    };
}

export function assertWorkerBasicEligibility({
    worker,
    availability,
    skillProfile,
    pool,
    role,
}) {
    const fail = (reason) => ({
        eligible: false,
        reason,
        reasons: [reason],
    });

    if (!worker) {
        return fail("Worker not found");
    }

    if (!worker.isActive) {
        return fail("Worker is inactive");
    }

    if (worker.isRestricted) {
        return fail("Worker is restricted");
    }

    if (worker.role && worker.role !== "WORKER") {
        return fail("User is not a worker");
    }

    const trustLevel = resolveLegacyTrustLevel(worker);

    if (["BLOCKED", "RESTRICTED"].includes(trustLevel)) {
        return fail("Worker trust status is blocked/restricted");
    }

    const legacySkillMatch = workerMatchesRoleLegacy(worker, role);

    if (!legacySkillMatch) {
        return fail("Worker skill does not match role");
    }

    // ✅ Current seeded workers may not have WorkerAvailability records.
    // Active + approved worker should be treated as available.
    const currentStatus = String(
        availability?.currentStatus ||
        availability?.status ||
        "AVAILABLE"
    ).toUpperCase();

    const activeAssignmentCount = Number(
        availability?.activeAssignmentCount || 0
    );

    const maxActiveAssignments = Number(
        availability?.maxActiveAssignments || worker.dailyLimit || 1
    );

    if (
        !["AVAILABLE", "IDLE", "READY", "FREE"].includes(currentStatus) &&
        activeAssignmentCount >= maxActiveAssignments
    ) {
        return fail("Worker is not available");
    }

    if (activeAssignmentCount >= maxActiveAssignments) {
        return fail("Worker active assignment limit reached");
    }

    return {
        eligible: true,
        reason: "Eligible",
        reasons: [],
    };
}

export async function calculateWorkerPoolRoleScore({
    workerId,
    pool,
    role,
    workOrder = null,
    context = null,
}) {
    const scoringContext = context || (await loadWorkerScoringContext(workerId));

    const { worker, skillProfile, availability, performance } = scoringContext;

    const basicEligibility = await assertWorkerBasicEligibility({
        worker,
        availability,
        skillProfile,
        pool,
        role,
    });

    const workWindow = {
        startAt: pool?.workWindow?.startAt || null,
        endAt: pool?.workWindow?.endAt || null,
    };

    const [conflictSummary, latestActivity] = await Promise.all([
        getWorkerConflictSummary({
            workerId,
            workWindow,
            currentPoolId: pool?._id || null,
        }),

        getLatestWorkerActivity({
            workerId,
        }),
    ]);

    const hardConflictCount = Number(conflictSummary.hardConflictCount || 0);
    const softConflictCount = Number(conflictSummary.softConflictCount || 0);

    if (hardConflictCount > 0) {
        basicEligibility.reasons.push("Worker has overlapping confirmed/locked work");
    }

    if (softConflictCount > 0) {
        basicEligibility.reasons.push("Worker has overlapping selected pool reservation");
    }

    const skillResult = calculateSkillScore({
        worker,
        skillProfile,
        role,
    });

    const externalExperienceScore = calculateExternalExperienceScore(worker);
    const warkrTrustScore = calculateWarkrTrustScore(worker);
    const availabilityScore = calculateAvailabilityScore(availability);

    const distance = calculateDistance({
        worker,
        pool,
        workOrder,
    });

    const distanceScore = calculateDistanceScore(distance.distanceKm);

    const attendanceScore = calculatePerformanceScore(
        performance,
        "attendanceScore",
        worker?.warkrTrust?.platformHistoryStatus === "NO_DATA" ? 55 : 70
    );

    const safetyScore = calculatePerformanceScore(
        performance,
        "safetyScore",
        worker?.warkrTrust?.platformHistoryStatus === "NO_DATA" ? 55 : 70
    );

    const reliabilityScore = calculatePerformanceScore(
        performance,
        "reliabilityScore",
        worker?.warkrTrust?.platformHistoryStatus === "NO_DATA" ? 55 : 70
    );

    const qualityScore = calculatePerformanceScore(
        performance,
        "qualityScore",
        worker?.warkrTrust?.platformHistoryStatus === "NO_DATA" ? 55 : 70
    );

    const productivityScore = calculatePerformanceScore(
        performance,
        "productivityScore",
        60
    );

    const idleDays = calculateIdleDays({
        performance,
        latestParticipation: latestActivity.latestParticipation,
        latestWorkerJob: latestActivity.latestWorkerJob,
    });

    const idlePriorityScore = calculateIdlePriorityScore(idleDays);

    const workerLevelScore = calculateWorkerLevelScore({
        worker,
        skillProfile,
    });

    const noShowPenalty = calculateNoShowPenalty(performance);
    const complaintPenalty = calculateComplaintPenalty(performance);
    const overworkPenalty =
        calculateOverworkPenalty({
            availability,
            activeFutureCount: hardConflictCount,
        }) + hardConflictCount * 25 + softConflictCount * 6;

    const finalScoreRaw =
        skillResult.skillScore * 0.22 +
        externalExperienceScore * 0.1 +
        warkrTrustScore * 0.12 +
        availabilityScore * 0.16 +
        distanceScore * 0.1 +
        attendanceScore * 0.08 +
        safetyScore * 0.07 +
        reliabilityScore * 0.08 +
        qualityScore * 0.05 +
        idlePriorityScore * 0.08 +
        workerLevelScore * 0.04 -
        noShowPenalty -
        complaintPenalty -
        overworkPenalty;

    const finalScore = Math.round(clamp(finalScoreRaw));

    const resolvedTrustLevel = resolveLegacyTrustLevel(worker);

    const externalBand = String(
        worker?.externalExperience?.skillBand || ""
    ).toUpperCase();

    const resolvedSkillBand =
        externalBand && externalBand !== "UNKNOWN"
            ? externalBand
            : resolveLegacySkillBand(worker);

    const workerForBand = {
        ...worker,
        externalExperience: {
            ...(worker.externalExperience || {}),
            skillBand: resolvedSkillBand,
        },
        warkrTrust: {
            ...(worker.warkrTrust || {}),
            trustLevel: resolvedTrustLevel,
        },
    };

    const workerBand = buildWorkerBand({
        worker: workerForBand,
        skillScore: skillResult.skillScore,
        warkrTrustScore,
        idleDays,
    });

    const trustLevel = resolvedTrustLevel;
    const skillBand = resolvedSkillBand;

    const matchReasons = buildMatchReasons({
        role,
        skillMatched: skillResult.skillMatched,
        skillSource: skillResult.skillSource,
        workerBand,
        distanceKm: distance.distanceKm,
        idleDays,
        trustLevel,
        skillBand,
    });

    const eligible =
        basicEligibility.eligible &&
        hardConflictCount === 0 &&
        skillResult.skillMatched &&
        finalScore > 0;

    return {
        eligible,
        ineligibleReasons: eligible ? [] : basicEligibility.reasons,
        conflictSummary,

        finalScore,
        workerBand,

        skillMatched: skillResult.skillMatched,
        skillSource: skillResult.skillSource,

        matchReasons,

        distanceSnapshot: {
            distanceKm: distance.distanceKm,
            fromType: distance.fromType,
            cityKey: pool?.cityKey || worker?.city || "",
            stationKey:
                pool?.stationKey ||
                worker?.stationAssignment?.stationKey ||
                "",
        },

        workerSnapshot: {
            name: worker.fullName || worker.profile?.fullName || worker.username || "",
            mobile: worker.mobile || worker.username || "",
            skillBand: resolvedSkillBand,
            skillConfidence:
                worker.externalExperience?.skillConfidence &&
                    worker.externalExperience.skillConfidence !== "UNKNOWN"
                    ? worker.externalExperience.skillConfidence
                    : "MEDIUM",
            warkrTrustLevel: resolvedTrustLevel,
            claimedExperienceYears:
                worker.externalExperience?.claimedExperienceYears || 0,
        },

        scoreSnapshot: {
            finalScore,
            skillScore: Math.round(skillResult.skillScore),
            externalExperienceScore: Math.round(externalExperienceScore),
            warkrTrustScore: Math.round(warkrTrustScore),
            availabilityScore: Math.round(availabilityScore),
            distanceScore: Math.round(distanceScore),
            attendanceScore: Math.round(attendanceScore),
            safetyScore: Math.round(safetyScore),
            reliabilityScore: Math.round(reliabilityScore),
            qualityScore: Math.round(qualityScore),
            productivityScore: Math.round(productivityScore),
            idlePriorityScore: Math.round(idlePriorityScore),
            workerLevelScore: Math.round(workerLevelScore),
            noShowPenalty: Math.round(noShowPenalty),
            complaintPenalty: Math.round(complaintPenalty),
            overworkPenalty: Math.round(overworkPenalty),
        },

        scoreBreakdown: {
            skill: Math.round(skillResult.skillScore),
            distance: Math.round(distanceScore),
            attendance: Math.round(attendanceScore),
            reliability: Math.round(reliabilityScore),
            productivity: Math.round(productivityScore),
        },

        idleDays,
    };
}


function getStrictHelperCandidateQuery(roleTradeAliases = []) {
    const helperTokensUpper = [
        "HELPER",
        "GENERAL_HELPER",
        "LABOUR",
        "LABOR",
        "MATERIAL_HANDLING",
        "CLEANING",
        "LOADING_UNLOADING",
    ];

    const helperTokensLower = helperTokensUpper.map((item) => item.toLowerCase());

    const helperRegex = /^(HELPER|GENERAL|GENERAL_HELPER|LABOUR|LABOR)$/i;
    const helperSkillRegex = /(helper|labour|labor|loading|unloading|cleaning|material)/i;

    // IMPORTANT:
    // Helper workers in existing seed data are not always perfectly tagged.
    // Some have department=HELPER, some have skillCategory=HELPER, some only have
    // low skillLevel/default helper category. Keep this broad enough to find real
    // helpers, but still exclude skilled RCC/Bar Bending workers unless they are
    // explicitly tagged as helpers.
    return {
        isActive: true,
        $or: [
            { role: "WORKER" },
            { role: "" },
            { role: null },
            { role: { $exists: false } },
        ],
        isRestricted: { $ne: true },
        $or: [
            { department: { $in: helperTokensUpper } },
            { department: { $regex: helperRegex } },
            { skillCategory: { $in: ["HELPER"] } },
            { skillLevel: { $lte: 1 } },
            { skills: { $in: helperTokensLower } },
            { skills: { $in: helperTokensUpper } },
            { skills: { $elemMatch: { $regex: helperSkillRegex } } },
            { "externalExperience.claimedTrade": { $in: helperTokensUpper } },
            { "externalExperience.claimedTrade": { $regex: helperSkillRegex } },
            { "externalExperience.claimedSkills": { $in: [...helperTokensUpper, ...helperTokensLower] } },
            { "externalExperience.claimedSkills": { $elemMatch: { $regex: helperSkillRegex } } },
        ],
    };
}

export async function findEligibleWorkersForPoolRole({
    pool,
    role,
    workOrder = null,
    limit = 50,
    includeIneligible = false,
}) {
    const roleTradeAliases = buildRoleSkillAliases(role);

    // Helper role must be filled by real helper/labour workers only.
    // Do not let the package trade (BAR_BENDING/SHUTTERING/RCC) or skilled workers
    // compete for helper offers. This also prevents helper jobs from disappearing
    // when skilled workers already consumed the per-pool offer reservation.
    const candidateQuery = isHelperRole(role)
        ? getStrictHelperCandidateQuery(roleTradeAliases)
        : {
            isActive: true,
            $or: [
            { role: "WORKER" },
            { role: "" },
            { role: null },
            { role: { $exists: false } },
        ],
            isRestricted: { $ne: true },

            $or: [
                {
                    department: {
                        $in: roleTradeAliases,
                    },
                },
                {
                    skills: {
                        $in: roleTradeAliases.map((item) => item.toLowerCase()),
                    },
                },
                {
                    skills: {
                        $in: roleTradeAliases,
                    },
                },
                {
                    "externalExperience.claimedTrade": {
                        $in: roleTradeAliases,
                    },
                },
                {
                    "externalExperience.claimedSkills": {
                        $in: roleTradeAliases,
                    },
                },
            ],
        };

    const workerProjection = [
        "fullName",
        "username",
        "mobile",
        "role",
        "city",
        "serviceAreas",
        "department",
        "skills",
        "skillsV2",
        "skillsDomains",
        "skillCategory",
        "skillLevel",
        "approvalStatus",
        "dailyLimit",
        "assignedToday",
        "lastAssignedAt",
        "isActive",
        "isRestricted",
        "restrictionReason",
        "kyc",
        "externalExperience",
        "warkrTrust",
        "trialWork",
        "stationAssignment",
        "operationProfile",
        "baseLocation",
        "currentLocation",
        "profile",
    ].join(" ");

    let workers = await VendorUsers.find(candidateQuery)
        .select(workerProjection)
        .limit(300)
        .lean();

    if (!workers.length) {
        // Defensive fallback for legacy/seed data where skills may be lower-case,
        // nested under skillsV2, or not indexed consistently. We still run the
        // exact scoring/skill match below, so this broad query does not create
        // wrong offers; it only prevents the pre-query from hiding valid workers.
        workers = await VendorUsers.find({
            isActive: true,
            $or: [
            { role: "WORKER" },
            { role: "" },
            { role: null },
            { role: { $exists: false } },
        ],
            isRestricted: { $ne: true },
        })
            .select(workerProjection)
            .limit(700)
            .lean();
    }

    const workerIds = workers.map((worker) => worker._id);

    const [skillProfiles, availabilities, performances] = await Promise.all([
        WorkerSkillProfile.find({
            workerId: { $in: workerIds },
            isActive: true,
        }).lean(),

        WorkerAvailability.find({
            workerId: { $in: workerIds },
            isActive: true,
        }).lean(),

        WorkerPerformanceProfile.find({
            workerId: { $in: workerIds },
            isActive: true,
        }).lean(),
    ]);

    const skillProfileMap = new Map(
        skillProfiles.map((item) => [String(item.workerId), item])
    );

    const availabilityMap = new Map(
        availabilities.map((item) => [String(item.workerId), item])
    );

    const performanceMap = new Map(
        performances.map((item) => [String(item.workerId), item])
    );

    const scored = [];

    for (const worker of workers) {
        const workerId = worker._id;

        const result = await calculateWorkerPoolRoleScore({
            workerId,
            pool,
            role,
            workOrder,
            context: {
                worker,
                skillProfile: skillProfileMap.get(String(workerId)) || null,
                availability: availabilityMap.get(String(workerId)) || null,
                performance: performanceMap.get(String(workerId)) || null,
            },
        });

        if (result.eligible || includeIneligible) {
            scored.push({
                workerId,
                worker,
                ...result,
            });
        }
    }

    return scored
        .sort((a, b) => Number(b.finalScore || 0) - Number(a.finalScore || 0))
        .slice(0, limit);
}

export function resolveOfferLayerFromWorkerBand(workerBand) {
    switch (workerBand) {
        case "HIGH_SKILL_HIGH_TRUST":
            return "BEST_MATCH";

        case "MEDIUM_SKILL_TRUSTED":
        case "MEDIUM_SKILL_IDLE":
            return "IDLE_RELIABLE";

        case "LOW_LEVEL_VERIFIED":
        case "HELPER_GENERAL":
            return "MIXED_UTILIZATION";

        case "NEW_EXPERIENCED_TRIAL":
        case "HIGH_SKILL_LOW_TRUST":
            return "NEW_WORKER_TRIAL";

        default:
            return "NEARBY_VERIFIED";
    }
}

export function normalizeTradeKey(value = "") {
    return normalizeLowerKey(value);
}