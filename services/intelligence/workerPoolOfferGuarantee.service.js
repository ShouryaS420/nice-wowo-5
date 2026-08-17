import VendorUsers from "../../models/VendorUsers.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import {
    generateInitialOfferWaveForPool,
    generateNextOfferWaveIfNeeded,
    generateOfferWaveForPool,
    refreshPoolOfferCounters,
} from "./workerPoolOfferWave.service.js";

const OFFERABLE_POOL_STATUSES = [
    "OPEN",
    "PARTIAL",
    "FULL_WITH_STANDBY",
    "FULL",
    "FILLED",
];

const ACTIVE_OFFER_STATUSES = ["OFFERED", "VIEWED"];
const HARD_PARTICIPATION_STATUSES = [
    "CONFIRMED",
    "LOCKED",
    "ALLOCATED",
    "JOINED",
    "CHECKED_IN",
    "WORK_STARTED",
];

const TRADE_ALIASES = {
    RCC: ["RCC", "SHUTTERING", "BAR_BENDING", "BAR_BENDER", "CONCRETE_POUR", "VIBRATOR_OPERATOR", "SLAB_WORK"],
    SHUTTERING: ["RCC", "SHUTTERING", "SHUTTERING_CARPENTER", "CARPENTER", "SLAB_WORK", "COLUMN", "BEAM"],
    SHUTTERING_CARPENTER: ["RCC", "SHUTTERING", "SHUTTERING_CARPENTER", "CARPENTER", "SLAB_WORK"],
    BAR_BENDING: ["RCC", "BAR_BENDING", "BAR_BENDER", "STEEL_FIXING", "REINFORCEMENT", "SLAB_WORK"],
    BAR_BENDER: ["RCC", "BAR_BENDING", "BAR_BENDER", "STEEL_FIXING", "REINFORCEMENT", "SLAB_WORK"],
    HELPER: ["HELPER", "GENERAL_HELPER", "LABOUR", "LABOR", "MATERIAL_HANDLING", "CLEANING", "LOADING_UNLOADING"],
    GENERAL_HELPER: ["HELPER", "GENERAL_HELPER", "LABOUR", "LABOR", "MATERIAL_HANDLING", "CLEANING", "LOADING_UNLOADING"],
    MASONRY: ["MASONRY", "BRICKWORK", "BLOCKWORK", "PLASTERING", "PCC_BED"],
    TILING: ["TILING", "TILE_MASON", "FLOOR_TILING", "WALL_TILING", "TILE_GROUTING", "STONE_WORK"],
    ELECTRICAL: ["ELECTRICAL", "CONCEALED_WIRING", "DB_INSTALLATION", "CONDUIT_WORK", "SWITCH_SOCKET_FIXING"],
    PLUMBING: ["PLUMBING", "PIPELINE_LAYOUT", "BATHROOM_FITTINGS", "CPVC_WORK", "UPVC_DRAINAGE"],
    PAINTING: ["PAINTING", "PUTTY", "PRIMER", "TEXTURE_PAINT"],
    INTERIOR: ["INTERIOR", "GYPSUM_WORK", "FALSE_CEILING", "MODULAR_CARPENTER", "PANEL_WORK"],
};

function safeNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function normalizeToken(value = "") {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/&/g, "AND")
        .replace(/[\s-]+/g, "_")
        .replace(/[^A-Z0-9_]/g, "")
        .replace(/_+/g, "_");
}

function addAliases(target, value) {
    const token = normalizeToken(value);
    if (!token) return;

    target.add(token);

    const direct = TRADE_ALIASES[token] || [];
    for (const alias of direct) target.add(normalizeToken(alias));

    for (const [key, values] of Object.entries(TRADE_ALIASES)) {
        const normalizedValues = values.map(normalizeToken);
        if (normalizedValues.includes(token)) {
            target.add(normalizeToken(key));
            for (const alias of values) target.add(normalizeToken(alias));
        }
    }
}

function isHelperRole(role = {}) {
    const tokens = [role.tradeKey, role.roleKey, role.roleName]
        .map(normalizeToken)
        .filter(Boolean);
    return tokens.some((token) =>
        ["HELPER", "GENERAL_HELPER", "LABOUR", "LABOR"].includes(token) ||
        token.endsWith("_HELPER") ||
        token.endsWith("_LABOUR") ||
        token.endsWith("_LABOR")
    );
}

function buildRoleAliasSet(role = {}) {
    const aliases = new Set();

    if (isHelperRole(role)) {
        addAliases(aliases, "HELPER");
        addAliases(aliases, "GENERAL_HELPER");
        addAliases(aliases, "LABOUR");
        addAliases(aliases, "MATERIAL_HANDLING");
        return aliases;
    }

    addAliases(aliases, role.tradeKey);
    addAliases(aliases, role.roleKey);
    addAliases(aliases, role.roleName);
    addAliases(aliases, role.packageType);
    addAliases(aliases, role.packageTitle);

    return aliases;
}

function collectWorkerTokens(worker = {}) {
    const tokens = new Set();
    const add = (value) => addAliases(tokens, value);

    add(worker.department);
    add(worker.skillCategory);
    add(worker.externalExperience?.claimedTrade);
    add(worker.externalExperience?.previousRole);

    for (const skill of worker.skills || []) add(skill);
    for (const skill of worker.externalExperience?.claimedSkills || []) add(skill);
    for (const skill of worker.externalExperience?.previousWorkTypes || []) add(skill);
    for (const skill of worker.externalExperience?.toolsKnowledge || []) add(skill);

    const skillsV2 = worker.skillsV2 || {};
    for (const domain of Object.values(skillsV2)) {
        if (!domain || typeof domain !== "object") continue;
        for (const [mainSkill, subSkills] of Object.entries(domain)) {
            add(mainSkill);
            if (Array.isArray(subSkills)) {
                for (const subSkill of subSkills) add(subSkill);
            }
        }
    }

    return tokens;
}

function workerMatchesRole(worker = {}, role = {}) {
    const roleAliases = buildRoleAliasSet(role);
    const workerTokens = collectWorkerTokens(worker);

    if (isHelperRole(role)) {
        if (normalizeToken(worker.department) === "HELPER") return true;
        if (normalizeToken(worker.skillCategory) === "HELPER") return true;
        if (safeNumber(worker.skillLevel) <= 1 && workerTokens.has("HELPER")) return true;
    }

    for (const token of workerTokens) {
        if (roleAliases.has(token)) return true;
    }

    // RCC seed-data safety: RCC department workers with shuttering/bar-bending/slab skills
    // should be eligible for RCC sub-roles even if the role key is more specific.
    if (normalizeToken(worker.department) === "RCC") {
        const rccRole = ["RCC", "SHUTTERING", "SHUTTERING_CARPENTER", "BAR_BENDING", "BAR_BENDER", "CONCRETE_POUR", "SLAB_WORK"]
            .some((token) => roleAliases.has(token));
        if (rccRole) return true;
    }

    return false;
}

function resolveSkillBand(worker = {}) {
    const category = normalizeToken(worker.skillCategory);
    const level = safeNumber(worker.skillLevel);

    if (category === "HELPER") return "HELPER";
    if (category === "EXPERT" || level >= 3) return "SENIOR";
    if (category === "SKILLED" || level === 2) return "SKILLED";
    if (category === "SEMISKILLED" || category === "SEMI_SKILLED" || level === 1) return "SEMI_SKILLED";

    return "UNKNOWN";
}

function resolveTrustLevel(worker = {}) {
    const trust = normalizeToken(worker.warkrTrust?.trustLevel);
    if (["VERIFIED", "TRUSTED", "ELITE", "TRIAL", "RESTRICTED", "BLOCKED"].includes(trust)) return trust;
    if (worker.approvalStatus === "APPROVED" && worker.isActive) return "VERIFIED";
    return "UNKNOWN";
}

function scoreDirectCandidate(worker = {}, role = {}, pool = {}) {
    const skillBand = resolveSkillBand(worker);
    const trustLevel = resolveTrustLevel(worker);
    const workerTokens = collectWorkerTokens(worker);
    const roleAliases = buildRoleAliasSet(role);

    let score = 35;
    if (skillBand === "SENIOR" || skillBand === "MASTER") score += 35;
    else if (skillBand === "SKILLED") score += 28;
    else if (skillBand === "SEMI_SKILLED") score += 20;
    else if (skillBand === "HELPER") score += isHelperRole(role) ? 30 : 8;

    if (trustLevel === "ELITE") score += 20;
    else if (trustLevel === "TRUSTED") score += 16;
    else if (trustLevel === "VERIFIED") score += 12;

    if (normalizeToken(worker.department) && roleAliases.has(normalizeToken(worker.department))) score += 12;
    if (pool.stationKey && normalizeToken(pool.stationKey) === normalizeToken(worker.stationAssignment?.stationKey)) score += 8;

    for (const token of workerTokens) {
        if (roleAliases.has(token)) score += 2;
    }

    return Math.max(30, Math.min(98, score));
}

function addMinutes(date, minutes) {
    return new Date(new Date(date).getTime() + safeNumber(minutes) * 60 * 1000);
}

function getEffectiveMaxWaveNo(pool) {
    return Math.max(5, safeNumber(pool?.offerStrategy?.maxWaveNo, 5));
}

function roleCoverage(role = {}) {
    return Math.max(
        safeNumber(role.offeredWorkers),
        safeNumber(role.selectedWorkers),
        safeNumber(role.confirmedWorkers),
        safeNumber(role.lockedWorkers)
    );
}

function getOfferShortages(pool) {
    return (pool?.roles || [])
        .map((role) => {
            const requiredWorkers = safeNumber(role.requiredWorkers);
            const coveredWorkers = roleCoverage(role);

            return {
                roleKey: role.roleKey,
                roleName: role.roleName || role.roleKey,
                requiredWorkers,
                offeredWorkers: safeNumber(role.offeredWorkers),
                selectedWorkers: safeNumber(role.selectedWorkers),
                confirmedWorkers: safeNumber(role.confirmedWorkers),
                lockedWorkers: safeNumber(role.lockedWorkers),
                shortage: Math.max(0, requiredWorkers - coveredWorkers),
            };
        })
        .filter((item) => item.requiredWorkers > 0 && item.shortage > 0);
}

async function getReservedWorkerIdsForPool(poolId) {
    const [offers, participations] = await Promise.all([
        WorkerPoolOffer.find({ poolId, isActive: true }).select("workerId").lean(),
        WorkerPoolParticipation.find({ poolId, isActive: true }).select("workerId").lean(),
    ]);

    return new Set([
        ...offers.map((item) => String(item.workerId)),
        ...participations.map((item) => String(item.workerId)),
    ]);
}

async function getHardBlockedWorkerIds({ pool }) {
    const workStart = pool?.workWindow?.startAt;
    const workEnd = pool?.workWindow?.endAt;

    if (!workStart || !workEnd) return new Set();

    const hardParticipations = await WorkerPoolParticipation.find({
        isActive: true,
        poolId: { $ne: pool._id },
        status: { $in: HARD_PARTICIPATION_STATUSES },
        "workWindow.startAt": { $lt: workEnd },
        "workWindow.endAt": { $gt: workStart },
    })
        .select("workerId status poolId")
        .lean();

    return new Set(hardParticipations.map((item) => String(item.workerId)));
}

function buildDirectOfferDoc({ pool, role, worker, rank, score, expiresAt }) {
    const skillBand = resolveSkillBand(worker);
    const trustLevel = resolveTrustLevel(worker);

    return {
        poolId: pool._id,
        sourceType: pool.sourceType === "EXECUTION_JOB" ? "EXECUTION_JOB" : "WORK_ORDER",
        executionJobId: pool.executionJobId || null,
        workOrderId: pool.workOrderId || null,
        requirementPlanId: pool.requirementPlanId || null,
        workerId: worker._id,
        roleId: role._id || null,
        tradeKey: role.tradeKey,
        roleKey: role.roleKey,
        roleName: role.roleName || role.roleKey,
        waveNo: getEffectiveMaxWaveNo(pool),
        offerLayer: "MIXED_UTILIZATION",
        rank,
        rankScore: score,
        scoreSnapshot: {
            finalScore: score,
            skillScore: Math.min(95, Math.max(40, score - 15)),
            externalExperienceScore: 40,
            warkrTrustScore: trustLevel === "VERIFIED" ? 72 : 50,
            availabilityScore: 100,
            distanceScore: 45,
            attendanceScore: 55,
            safetyScore: 55,
            reliabilityScore: 55,
            qualityScore: 55,
            idlePriorityScore: 14,
            workerLevelScore: Math.min(80, Math.max(35, score - 20)),
            noShowPenalty: 0,
            complaintPenalty: 0,
            overworkPenalty: 0,
        },
        matchReasons: [
            `Direct recovery offer for ${role.roleName || role.roleKey}`,
            "Matched from VendorUsers department/skills/station data",
            "Offer-guarantee fallback used after wave engine returned zero offers",
        ],
        distanceSnapshot: {
            distanceKm: null,
            fromType: "STATION",
            cityKey: pool.cityKey || worker.city || "",
            stationKey: pool.stationKey || worker.stationAssignment?.stationKey || "",
        },
        workerSnapshot: {
            name: worker.fullName || worker.profile?.fullName || worker.username || "Worker",
            mobile: worker.mobile || worker.username || "",
            skillBand,
            skillConfidence: "MEDIUM",
            warkrTrustLevel: trustLevel,
            claimedExperienceYears: worker.externalExperience?.claimedExperienceYears || 0,
            department: worker.department || "",
            skillCategory: worker.skillCategory || "",
            skills: worker.skills || [],
        },
        status: "OFFERED",
        offeredAt: new Date(),
        expiresAt,
        isActive: true,
    };
}

async function createOfferIgnoreDuplicate(doc) {
    try {
        const created = await WorkerPoolOffer.create(doc);
        return { created, skipped: null };
    } catch (err) {
        if (err?.code === 11000) {
            return { created: null, skipped: "DUPLICATE_OFFER" };
        }
        return { created: null, skipped: err?.message || String(err) };
    }
}

async function runDirectRecoveryOfferFill({ pool }) {
    const latestPool = await WorkerPool.findById(pool._id);
    const shortages = getOfferShortages(latestPool);

    if (!shortages.length) {
        return { createdOfferCount: 0, createdOffers: [], skippedRoles: [], reason: "NO_SHORTAGE" };
    }

    const [reservedInPool, hardBlockedIds] = await Promise.all([
        getReservedWorkerIdsForPool(latestPool._id),
        getHardBlockedWorkerIds({ pool: latestPool }),
    ]);

    const workers = await VendorUsers.find({
        isActive: true,
        isRestricted: { $ne: true },
        $and: [
            {
                $or: [
                    { role: "WORKER" },
                    { role: "" },
                    { role: null },
                    { role: { $exists: false } },
                ],
            },
            {
                $or: [
                    { approvalStatus: "APPROVED" },
                    { onboardingStep: "DONE" },
                    { readOnly: true },
                ],
            },
        ],
    })
        .select("fullName username mobile role city serviceAreas department skills skillsV2 skillsDomains skillCategory skillLevel approvalStatus isActive isRestricted externalExperience warkrTrust stationAssignment profile")
        .limit(1000)
        .lean();

    const createdOffers = [];
    const skippedRoles = [];
    const now = new Date();
    const expiresAt = addMinutes(now, latestPool.offerStrategy?.offerExpiryMinutes || 240);

    for (const role of latestPool.roles || []) {
        const shortage = Math.max(0, safeNumber(role.requiredWorkers) - roleCoverage(role));
        if (shortage <= 0) continue;

        const candidates = workers
            .filter((worker) => {
                const key = String(worker._id);
                if (reservedInPool.has(key)) return false;
                if (hardBlockedIds.has(key)) return false;
                return workerMatchesRole(worker, role);
            })
            .map((worker) => ({
                worker,
                score: scoreDirectCandidate(worker, role, latestPool),
            }))
            .sort((a, b) => b.score - a.score);

        const take = candidates.slice(0, shortage);

        if (!take.length) {
            skippedRoles.push({
                roleKey: role.roleKey,
                reason: "DIRECT_RECOVERY_NO_MATCHING_VENDOR_USERS",
                candidatePoolSize: workers.length,
                reservedInPool: reservedInPool.size,
                hardBlocked: hardBlockedIds.size,
            });
            continue;
        }

        let rank = 1;
        for (const { worker, score } of take) {
            const doc = buildDirectOfferDoc({
                pool: latestPool,
                role,
                worker,
                rank,
                score,
                expiresAt,
            });

            const result = await createOfferIgnoreDuplicate(doc);
            if (result.created) {
                createdOffers.push(result.created);
                reservedInPool.add(String(worker._id));
                rank += 1;
            } else if (result.skipped) {
                skippedRoles.push({ roleKey: role.roleKey, workerId: String(worker._id), reason: result.skipped });
            }
        }
    }

    if (createdOffers.length) {
        const poolDoc = await WorkerPool.findById(latestPool._id);

        for (const role of poolDoc.roles || []) {
            const activeCount = await WorkerPoolOffer.countDocuments({
                poolId: poolDoc._id,
                roleKey: role.roleKey,
                isActive: true,
                status: { $in: ACTIVE_OFFER_STATUSES },
            });

            role.offeredWorkers = activeCount;
            role.waveNo = Math.max(safeNumber(role.waveNo), getEffectiveMaxWaveNo(poolDoc));
            const required = safeNumber(role.requiredWorkers);
            const selected = safeNumber(role.selectedWorkers);
            const coverage = Math.max(activeCount, selected, safeNumber(role.confirmedWorkers), safeNumber(role.lockedWorkers));
            role.availableSpots = Math.max(0, required - selected);
            role.status = coverage >= required ? "FULL" : coverage > 0 ? "PARTIAL" : "OPEN";
        }

        poolDoc.waveState = {
            ...(poolDoc.waveState || {}),
            currentWaveNo: getEffectiveMaxWaveNo(poolDoc),
            currentLayer: "MIXED_UTILIZATION",
            lastWaveRunAt: now,
            nextWaveEligibleAt: expiresAt,
            isWaveRunning: false,
        };

        poolDoc.summary.totalOfferedWorkers = await WorkerPoolOffer.countDocuments({
            poolId: poolDoc._id,
            isActive: true,
            status: { $in: ACTIVE_OFFER_STATUSES },
        });

        const totalRequired = (poolDoc.roles || []).reduce((sum, role) => sum + safeNumber(role.requiredWorkers), 0);
        const totalOffered = safeNumber(poolDoc.summary.totalOfferedWorkers);
        poolDoc.status = totalOffered >= totalRequired ? "FULL" : totalOffered > 0 ? "PARTIAL" : "OPEN";

        await poolDoc.save();
    }

    return {
        createdOfferCount: createdOffers.length,
        createdOffers: createdOffers.map((offer) => ({
            offerId: offer._id,
            workerId: offer.workerId,
            roleKey: offer.roleKey,
            rankScore: offer.rankScore,
        })),
        skippedRoles,
        reason: createdOffers.length ? "DIRECT_RECOVERY_CREATED_OFFERS" : "DIRECT_RECOVERY_ZERO_OFFERS",
    };
}

async function buildNoOfferDiagnostics(pool) {
    const poolId = pool?._id;
    if (!poolId) return {};

    const [offerCount, selectedCount, activeParticipationCount, activeWorkerCount] = await Promise.all([
        WorkerPoolOffer.countDocuments({ poolId, isActive: true }),
        WorkerPoolParticipation.countDocuments({
            poolId,
            isActive: true,
            status: { $in: ["SELECTED", "STANDBY", "CONFIRMED", "LOCKED"] },
        }),
        WorkerPoolParticipation.countDocuments({ poolId, isActive: true }),
        VendorUsers.countDocuments({
            isActive: true,
            isRestricted: { $ne: true },
            $or: [
                { role: "WORKER" },
                { role: "" },
                { role: null },
                { role: { $exists: false } },
            ],
        }),
    ]);

    return {
        offerCount,
        selectedCount,
        activeParticipationCount,
        activeWorkerCount,
        currentWaveNo: safeNumber(pool?.waveState?.currentWaveNo),
        currentLayer: pool?.waveState?.currentLayer || "",
        nextWaveEligibleAt: pool?.waveState?.nextWaveEligibleAt || null,
        shortages: getOfferShortages(pool),
    };
}

async function runGuaranteeForPoolDocument(pool, {
    source = "manual",
    forceFinalWave = true,
    maxWaveRuns = 6,
} = {}) {
    const poolId = pool?._id;

    if (!poolId) {
        return { success: false, skipped: true, reason: "POOL_ID_MISSING" };
    }

    let latestPool = await refreshPoolOfferCounters({ poolId });

    if (!latestPool?.isActive) {
        return { success: true, skipped: true, reason: "POOL_INACTIVE", poolId };
    }

    if (latestPool.lockedAt || ["LOCKED", "COMPLETED", "CANCELLED"].includes(String(latestPool.status || ""))) {
        return { success: true, skipped: true, reason: "POOL_NOT_OFFERABLE", poolId, status: latestPool.status };
    }

    if (latestPool.waveState?.isWaveRunning) {
        await WorkerPool.updateOne({ _id: poolId }, { $set: { "waveState.isWaveRunning": false } });
        latestPool = await WorkerPool.findById(poolId);
    }

    const beforeDiagnostics = await buildNoOfferDiagnostics(latestPool);
    const beforeShortages = getOfferShortages(latestPool);

    if (!beforeShortages.length) {
        return { success: true, skipped: true, reason: "OFFER_COVERAGE_OK", poolId, diagnostics: beforeDiagnostics };
    }

    const waveResults = [];
    const maxWaveNo = getEffectiveMaxWaveNo(latestPool);

    // The wave engine was originally built around WorkOrder and requires
    // pool.workOrderId. Execution-job pools intentionally have workOrderId=null,
    // so use the execution-safe direct recovery engine instead of allowing the
    // WorkOrder lookup to abort shortage filling.
    if (String(latestPool.sourceType || "").toUpperCase() === "EXECUTION_JOB") {
        const directRecovery = await runDirectRecoveryOfferFill({ pool: latestPool });
        latestPool = await refreshPoolOfferCounters({ poolId });
        const afterDiagnostics = await buildNoOfferDiagnostics(latestPool);
        return {
            success: true,
            poolId,
            source,
            before: beforeDiagnostics,
            after: afterDiagnostics,
            createdOfferCount: safeNumber(directRecovery?.createdOfferCount),
            remainingShortages: getOfferShortages(latestPool),
            directRecovery,
            waveResults: [],
        };
    }

    try {
        if (safeNumber(latestPool.waveState?.currentWaveNo) <= 0 || safeNumber(latestPool.summary?.totalOfferedWorkers) <= 0) {
            const initial = await generateInitialOfferWaveForPool({ poolId });
            waveResults.push({ type: "INITIAL", ...initial });
            latestPool = await refreshPoolOfferCounters({ poolId });
        }

        let guard = 0;
        while (getOfferShortages(latestPool).length && guard < maxWaveRuns) {
            guard += 1;
            const currentWaveNo = safeNumber(latestPool.waveState?.currentWaveNo, 0);

            if (currentWaveNo < maxWaveNo) {
                const next = await generateNextOfferWaveIfNeeded({
                    poolId,
                    bypassCooldownOnOfferDeficit: true,
                });
                waveResults.push({ type: "NEXT", ...next });
            } else if (forceFinalWave) {
                const forced = await generateOfferWaveForPool({ poolId, waveNo: maxWaveNo, force: true });
                waveResults.push({ type: "FORCE_FINAL", ...forced });
                break;
            } else {
                break;
            }

            latestPool = await refreshPoolOfferCounters({ poolId });
        }

        latestPool = await refreshPoolOfferCounters({ poolId });

        let directRecovery = null;
        const waveCreatedCount = waveResults.reduce((sum, item) => sum + safeNumber(item.createdOfferCount), 0);

        // Always run direct shortage recovery while any role is still below its
        // required offer coverage. A partially successful wave must never stop
        // the fill process (for example: 1/3 Tile Mason offers).
        if (getOfferShortages(latestPool).length) {
            directRecovery = await runDirectRecoveryOfferFill({ pool: latestPool });
            latestPool = await refreshPoolOfferCounters({ poolId });
        }

        const afterDiagnostics = await buildNoOfferDiagnostics(latestPool);

        return {
            success: true,
            poolId,
            source,
            before: beforeDiagnostics,
            after: afterDiagnostics,
            createdOfferCount: waveCreatedCount + safeNumber(directRecovery?.createdOfferCount),
            remainingShortages: getOfferShortages(latestPool),
            directRecovery,
            waveResults: waveResults.map((item) => ({
                type: item.type,
                waveNo: item.waveNo || item.finalWaveNo || null,
                waveLayer: item.waveLayer || item.currentLayer || null,
                createdOfferCount: item.createdOfferCount || 0,
                skipped: Boolean(item.skipped),
                reason: item.reason || "",
                skippedRoles: item.skippedRoles || [],
                remainingOfferDeficits: item.remainingOfferDeficits || [],
            })),
        };
    } catch (err) {
        return {
            success: false,
            poolId,
            source,
            error: err?.message || String(err),
            before: beforeDiagnostics,
            remainingShortages: getOfferShortages(await WorkerPool.findById(poolId)),
        };
    }
}

export async function ensureWorkerPoolOffers({
    poolId,
    source = "manual",
    forceFinalWave = true,
} = {}) {
    const pool = await WorkerPool.findById(poolId);

    if (!pool) {
        const error = new Error("Worker pool not found");
        error.statusCode = 404;
        throw error;
    }

    return runGuaranteeForPoolDocument(pool, { source, forceFinalWave });
}

export async function runWorkerPoolOfferGuaranteeJob({
    source = "cron",
    limit = 50,
    forceFinalWave = true,
} = {}) {
    const candidatePools = await WorkerPool.find({
        isActive: true,
        lockedAt: null,
        status: { $in: OFFERABLE_POOL_STATUSES },
        $or: [
            { "summary.totalOfferedWorkers": { $lte: 0 } },
            { status: { $in: ["OPEN", "PARTIAL"] } },
        ],
        $and: [
            {
                $or: [
                    { "waveState.isWaveRunning": { $ne: true } },
                    { "waveState.isWaveRunning": { $exists: false } },
                ],
            },
        ],
    })
        .sort({ createdAt: 1, updatedAt: 1 })
        .limit(limit);

    const results = {
        success: true,
        source,
        checked: candidatePools.length,
        recovered: 0,
        skipped: 0,
        failed: 0,
        createdOfferCount: 0,
        details: [],
    };

    for (const pool of candidatePools) {
        const result = await runGuaranteeForPoolDocument(pool, { source, forceFinalWave });

        if (!result.success) results.failed += 1;
        else if (result.skipped) results.skipped += 1;
        else results.recovered += 1;

        results.createdOfferCount += safeNumber(result.createdOfferCount);
        results.details.push(result);
    }

    return results;
}
