import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import VendorUsers from "../../models/VendorUsers.js";
import {
    acceptWorkerPoolOffer,
} from "../../services/intelligence/workerOfferAccept.service.js";
import {
    acquireWorkerPoolOfferActionLock,
    completeWorkerPoolOfferAction,
    releaseWorkerPoolOfferActionLock,
} from "../../services/intelligence/workerPoolOfferActionGuard.service.js";
import {
    closeWorkerPoolOfferAppEvent,
} from "../../services/realtime/workerPoolOfferEventReconciliation.service.js";
import {
    buildWorkerPoolOfferAcceptedAppEvent,
} from "../../services/realtime/workerAppEvent.service.js";
import {
    dispatchWorkerNotification,
} from "../../services/notifications/workerNotificationOrchestrator.service.js";


async function publishAcceptedConfirmation({ workerId, offerId }) {
    const offer = await WorkerPoolOffer.findOne({ _id: offerId, workerId }).lean();
    if (!offer || String(offer.status || "").toUpperCase() !== "ACCEPTED") {
        return { published: false, reason: "ACCEPTED_OFFER_NOT_FOUND" };
    }

    const pool = offer.poolId
        ? await WorkerPool.findById(offer.poolId).lean()
        : null;

    const built = buildWorkerPoolOfferAcceptedAppEvent({
        offer,
        pool,
        job: null,
        assignment: null,
    });

    if (!built.workerId || !built.event?.eventId) {
        return { published: false, reason: "INVALID_ACCEPTED_CONFIRMATION" };
    }

    const dispatched = await dispatchWorkerNotification({
        workerId: built.workerId,
        event: built.event,
        sendSocket: true,
        sendFcm: true,
    });

    return {
        published: !dispatched?.skipped,
        ...dispatched,
    };
}

function isExpired(offer) {
    if (!offer?.expiresAt) return false;
    return new Date(offer.expiresAt).getTime() <= Date.now();
}

function getWorkerId(req) {
    return req.vendor?._id || req.user?._id;
}

function normalizeRoleToken(value = "") {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/-/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function isHelperOffer(offer = {}) {
    const tokens = [offer.tradeKey, offer.roleKey, offer.roleName]
        .map(normalizeRoleToken)
        .filter(Boolean);

    return tokens.includes("HELPER") || tokens.includes("GENERAL_HELPER");
}

function chooseBestSingleOfferPerPool(offers = []) {
    const byPool = new Map();

    for (const offer of offers) {
        const poolKey = String(offer.poolId);
        const existing = byPool.get(poolKey);

        if (!existing) {
            byPool.set(poolKey, offer);
            continue;
        }

        // Safety fallback for old bad records: if the same worker already has
        // skilled + helper offers for one pool, show only the skilled/main role.
        if (isHelperOffer(existing) && !isHelperOffer(offer)) {
            byPool.set(poolKey, offer);
            continue;
        }

        if (isHelperOffer(existing) === isHelperOffer(offer)) {
            const existingScore = Number(existing.rankScore || existing.scoreSnapshot?.finalScore || 0);
            const offerScore = Number(offer.rankScore || offer.scoreSnapshot?.finalScore || 0);

            if (offerScore > existingScore) {
                byPool.set(poolKey, offer);
            }
        }
    }

    return [...byPool.values()];
}

function getLocationText(pool = {}) {
    return (
        pool?.siteSnapshot?.area ||
        pool?.siteSnapshot?.city ||
        pool?.siteSnapshot?.address ||
        "Location will be shared"
    );
}

function getOfferStatusForWorker(offer) {
    const status = String(offer?.status || "OFFERED").toUpperCase();

    if (["ACCEPTED", "DECLINED", "CANCELLED", "EXPIRED"].includes(status)) {
        return status;
    }

    if (isExpired(offer)) {
        return "EXPIRED";
    }

    return status;
}

function mapOfferCard({ offer, pool }) {
    const workerStatus = getOfferStatusForWorker(offer);
    const role = (pool?.roles || []).find(
        (item) => String(item.roleKey) === String(offer.roleKey)
    );

    const requiredWorkers = Number(role?.requiredWorkers || 0);
    const selectedWorkers = Number(role?.selectedWorkers || 0);
    const confirmedWorkers = Number(role?.confirmedWorkers || 0);
    const lockedWorkers = Number(role?.lockedWorkers || 0);
    const filledWorkers = Math.max(selectedWorkers, confirmedWorkers, lockedWorkers);
    const availableSpots = Math.max(0, requiredWorkers - filledWorkers);

    return {
        offerId: offer._id,
        poolId: offer.poolId,
        sourceType: offer.sourceType || pool?.sourceType || "WORK_ORDER",
        workOrderId: offer.workOrderId || null,
        executionJobId: offer.executionJobId || pool?.executionJobId || null,

        title: pool?.workTitle || "Work Order",
        location: getLocationText(pool),
        address: pool?.siteSnapshot?.address || "",
        city: pool?.siteSnapshot?.city || pool?.cityKey || "",
        area: pool?.siteSnapshot?.area || "",
        executionDateKey: pool?.executionDateKey || "",
        reportAt: pool?.workWindow?.reportAt || null,
        startAt: pool?.workWindow?.startAt || null,
        endAt: pool?.workWindow?.endAt || null,
        crewLockAt: pool?.workWindow?.crewLockAt || null,

        tradeKey: offer.tradeKey,
        roleKey: offer.roleKey,
        roleName: offer.roleName || role?.roleName || "Work Role",

        requiredWorkers,
        availableSpots,
        roleStatus: role?.status || "OPEN",

        waveNo: offer.waveNo,
        offerLayer: offer.offerLayer,
        rankScore: offer.rankScore || 0,
        matchScore: offer.scoreSnapshot?.finalScore || offer.rankScore || 0,
        matchReasons: offer.matchReasons || [],

        workerSnapshot: offer.workerSnapshot || {},
        distanceSnapshot: offer.distanceSnapshot || {},
        scoreSnapshot: offer.scoreSnapshot || {},

        expiresAt: offer.expiresAt,
        offeredAt: offer.offeredAt,
        viewedAt: offer.viewedAt,
        acceptedAt: offer.acceptedAt,
        status: workerStatus,

        bonusHints: {
            safetyBonusPerDay: 50,
            continuityBonus: 3000,
        },

        ui: {
            canView: ["OFFERED", "VIEWED"].includes(workerStatus),
            canAccept: ["OFFERED", "VIEWED"].includes(workerStatus),
            expired: workerStatus === "EXPIRED",
            primaryCta:
                workerStatus === "EXPIRED"
                    ? "Offer Expired"
                    : workerStatus === "ACCEPTED"
                        ? "Already Accepted"
                        : workerStatus === "DECLINED"
                            ? "Declined"
                            : "View Work",
        },
    };
}


const FINAL_CREW_STATUSES = new Set([
    "SELECTED",
    "CONFIRMED",
    "LOCKED",
    "CHECKED_IN",
    "WORKING",
    "COMPLETED",
    "JOINED",
    "ALLOCATED",
]);

const STARTED_EXECUTION_JOB_STATUSES = new Set([
    "IN_PROGRESS",
    "REWORK_REQUIRED",
    "SUBMITTED_FOR_COMPLETION",
    "COMPLETED",
    "EARNING_PENDING",
    "EARNING_APPROVED",
    "SETTLED",
    "PAID",
]);

const SKILL_PRIORITY = {
    UNKNOWN: 0,
    HELPER: 1,
    SEMI_SKILLED: 2,
    SKILLED: 3,
    SENIOR: 4,
    MASTER: 5,
    SUPERVISOR: 6,
};

const CREW_ROLE_PRIORITY = {
    SUPPORT: 0,
    TRAINEE: 1,
    HELPER: 2,
    WORKER: 3,
    LEAD: 4,
};

const PARTICIPATION_STATUS_PRIORITY = {
    SELECTED: 1,
    JOINED: 1,
    ALLOCATED: 2,
    CONFIRMED: 3,
    LOCKED: 4,
    CHECKED_IN: 5,
    WORKING: 6,
    COMPLETED: 7,
};

function safeNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeTeamRequirements({ pool, executionJob }) {
    if (Array.isArray(executionJob?.teamRequirements) && executionJob.teamRequirements.length) {
        return executionJob.teamRequirements.map((item) => ({
            roleKey: String(item.roleKey || "").trim(),
            roleName: String(item.roleName || "Worker").trim() || "Worker",
            tradeKey: String(item.tradeKey || "").trim(),
            requiredCount: Math.max(0, safeNumber(item.requiredCount)),
            minimumSkillLevel: String(item.minimumSkillLevel || "").trim(),
            targetAmountPerWorker: safeNumber(item.targetAmountPerWorker),
            hajariRate: safeNumber(item.hajariRate),
        }));
    }

    return (pool?.roles || []).map((item) => ({
        roleKey: String(item.roleKey || "").trim(),
        roleName: String(item.roleName || "Worker").trim() || "Worker",
        tradeKey: String(item.tradeKey || "").trim(),
        requiredCount: Math.max(0, safeNumber(item.requiredWorkers)),
        minimumSkillLevel: String(item.skillLevel || "").trim(),
        targetAmountPerWorker: 0,
        hajariRate: 0,
    }));
}

function dedupeActiveCrew(participations = []) {
    const map = new Map();

    for (const participation of participations) {
        if (participation?.isActive === false) continue;

        const status = String(participation?.status || "").toUpperCase();
        if (!FINAL_CREW_STATUSES.has(status)) continue;

        const workerId = String(participation?.workerId || "");
        if (!workerId) continue;

        const existing = map.get(workerId);
        if (!existing) {
            map.set(workerId, participation);
            continue;
        }

        const existingPriority = PARTICIPATION_STATUS_PRIORITY[String(existing?.status || "").toUpperCase()] || 0;
        const nextPriority = PARTICIPATION_STATUS_PRIORITY[status] || 0;

        if (nextPriority > existingPriority) {
            map.set(workerId, participation);
            continue;
        }

        if (
            nextPriority === existingPriority &&
            safeNumber(participation?.matchScore) > safeNumber(existing?.matchScore)
        ) {
            map.set(workerId, participation);
        }
    }

    return [...map.values()];
}

function buildRequiredCrew({ participations, requirements }) {
    const active = dedupeActiveCrew(participations);

    if (!requirements.length) {
        return active;
    }

    const selected = [];
    const selectedWorkerIds = new Set();

    for (const requirement of requirements) {
        const roleKey = normalizeRoleToken(requirement.roleKey);
        const requiredCount = Math.max(0, safeNumber(requirement.requiredCount));

        const candidates = active
            .filter((item) => normalizeRoleToken(item?.roleKey) === roleKey)
            .sort((a, b) => {
                const aStatus = PARTICIPATION_STATUS_PRIORITY[String(a?.status || "").toUpperCase()] || 0;
                const bStatus = PARTICIPATION_STATUS_PRIORITY[String(b?.status || "").toUpperCase()] || 0;
                if (aStatus !== bStatus) return bStatus - aStatus;

                const scoreDiff = safeNumber(b?.matchScore) - safeNumber(a?.matchScore);
                if (scoreDiff !== 0) return scoreDiff;

                return safeNumber(a?.rank, 9999) - safeNumber(b?.rank, 9999);
            });

        for (const candidate of candidates) {
            if (selected.length >= 1000) break;
            const workerId = String(candidate?.workerId || "");
            if (!workerId || selectedWorkerIds.has(workerId)) continue;

            const alreadyForRole = selected.filter(
                (item) => normalizeRoleToken(item?.roleKey) === roleKey
            ).length;

            if (alreadyForRole >= requiredCount) break;

            selected.push(candidate);
            selectedWorkerIds.add(workerId);
        }
    }

    return selected;
}

function isHelperLike(participation = {}) {
    const crewRole = normalizeRoleToken(
        participation?.crewRole || participation?.workerSnapshot?.crewRole
    );
    const skillLevel = normalizeRoleToken(
        participation?.skillLevel || participation?.workerSnapshot?.skillBand
    );
    const roleKey = normalizeRoleToken(participation?.roleKey);

    return (
        ["HELPER", "TRAINEE", "SUPPORT"].includes(crewRole) ||
        skillLevel === "HELPER" ||
        ["HELPER", "GENERAL_HELPER"].includes(roleKey)
    );
}

function chooseCaptain(crew = []) {
    if (!crew.length) return null;

    const nonHelpers = crew.filter((member) => !isHelperLike(member));
    const eligible = nonHelpers.length ? nonHelpers : crew;

    return [...eligible].sort((a, b) => {
        const aSkill = SKILL_PRIORITY[
            normalizeRoleToken(a?.skillLevel || a?.workerSnapshot?.skillBand)
        ] || 0;
        const bSkill = SKILL_PRIORITY[
            normalizeRoleToken(b?.skillLevel || b?.workerSnapshot?.skillBand)
        ] || 0;
        if (aSkill !== bSkill) return bSkill - aSkill;

        const aCrew = CREW_ROLE_PRIORITY[
            normalizeRoleToken(a?.crewRole || a?.workerSnapshot?.crewRole)
        ] || 0;
        const bCrew = CREW_ROLE_PRIORITY[
            normalizeRoleToken(b?.crewRole || b?.workerSnapshot?.crewRole)
        ] || 0;
        if (aCrew !== bCrew) return bCrew - aCrew;

        const experienceDiff =
            safeNumber(b?.workerSnapshot?.claimedExperienceYears) -
            safeNumber(a?.workerSnapshot?.claimedExperienceYears);
        if (experienceDiff !== 0) return experienceDiff;

        const scoreDiff = safeNumber(b?.matchScore) - safeNumber(a?.matchScore);
        if (scoreDiff !== 0) return scoreDiff;

        return String(a?.workerId || "").localeCompare(String(b?.workerId || ""));
    })[0];
}

function isExecutionJobStarted(executionJob, pool, crew = []) {
    const executionStatus = String(executionJob?.status || "").toUpperCase();
    if (STARTED_EXECUTION_JOB_STATUSES.has(executionStatus)) return true;

    if (String(pool?.status || "").toUpperCase() === "IN_PROGRESS") return true;

    return crew.some((item) => {
        const status = String(item?.status || "").toUpperCase();
        return status === "WORKING" || Boolean(item?.workStartedAt);
    });
}

function resolveRolePayment({ offer, executionJob, requirements }) {
    const role = requirements.find(
        (item) => normalizeRoleToken(item.roleKey) === normalizeRoleToken(offer?.roleKey)
    ) || {};

    const paymentType = String(
        executionJob?.paymentConfig?.paymentType ||
        offer?.acceptanceSnapshot?.paymentSnapshot?.paymentType ||
        "TARGET_BASED"
    ).toUpperCase();

    const acceptedPayment = offer?.acceptanceSnapshot?.paymentSnapshot || {};

    const targetAmountPerWorker = safeNumber(
        acceptedPayment?.targetAmountPerWorker ||
        acceptedPayment?.agreedTargetAmount ||
        role?.targetAmountPerWorker
    );

    const hajariRate = safeNumber(
        acceptedPayment?.hajariRate ||
        acceptedPayment?.dailyRate ||
        role?.hajariRate
    );

    return {
        paymentType,
        targetAmountPerWorker,
        hajariRate,
        amount: paymentType === "HAJARI_BASED" ? hajariRate : targetAmountPerWorker,
    };
}

export const listMyOfferedJobs = async (req, res) => {
    try {
        const workerId = getWorkerId(req);

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required",
            });
        }

        const status = String(req.query.status || "ACTIVE").toUpperCase();

        const query = {
            workerId,
            isActive: { $ne: false },
        };

        if (status === "ACTIVE") {
            query.status = {
                $in: [
                    "OFFERED",
                    "VIEWED",
                ],
            };

            query.$or = [
                {
                    expiresAt: null,
                },
                {
                    expiresAt: {
                        $exists: false,
                    },
                },
                {
                    expiresAt: {
                        $gt: new Date(),
                    },
                },
            ];
        } else if (status !== "ALL") {
            query.status = status;
        }

        const rawOffers = await WorkerPoolOffer.find(query)
            .sort({
                status: 1,
                expiresAt: 1,
                rankScore: -1,
                offeredAt: -1,
            })
            .lean();

        const offers = chooseBestSingleOfferPerPool(rawOffers);

        const poolIds = [...new Set(offers.map((offer) => String(offer.poolId)))];

        const pools = await WorkerPool.find({
            _id: {
                $in: poolIds,
            },
            isActive: {
                $ne: false,
            },
        }).lean();

        const poolMap = new Map(pools.map((pool) => [String(pool._id), pool]));

        const jobs = offers
            .map((offer) => {
                const pool = poolMap.get(String(offer.poolId));
                if (!pool) return null;
                return mapOfferCard({ offer, pool });
            })
            .filter(Boolean);

        return res.json({
            success: true,
            count: jobs.length,
            data: jobs,
            meta: {
                rawOfferCount:
                    rawOffers.length,
                resolvedPoolCount:
                    pools.length,
                hiddenBecausePoolMissing:
                    Math.max(
                        0,
                        offers.length -
                        jobs.length
                    ),
            },
        });
    } catch (error) {
        console.error("[WORKER_OFFERED_JOBS][LIST]", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load offered jobs",
            error: error.message,
        });
    }
};

export const getMyOfferedJobDetails = async (req, res) => {
    try {
        const workerId = getWorkerId(req);
        const { offerId } = req.params;

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required",
            });
        }

        // Accepted offers intentionally remain readable because this same screen
        // evolves from OFFER -> ACCEPTED -> TEAM CONFIRMED -> JOB STARTED.
        const offer = await WorkerPoolOffer.findOne({
            _id: offerId,
            workerId,
        }).lean();

        if (!offer) {
            return res.status(404).json({
                success: false,
                message: "Offer not found",
            });
        }

        const pool = await WorkerPool.findOne({
            _id: offer.poolId,
            isActive: { $ne: false },
        }).lean();

        if (!pool) {
            return res.status(404).json({
                success: false,
                message: "Worker pool not found",
            });
        }

        const now = new Date();
        if (
            ["OFFERED", "VIEWED"].includes(String(offer.status || "").toUpperCase()) &&
            offer.expiresAt &&
            new Date(offer.expiresAt).getTime() <= now.getTime()
        ) {
            await WorkerPoolOffer.updateOne(
                { _id: offer._id, status: { $in: ["OFFERED", "VIEWED"] } },
                {
                    $set: {
                        status: "EXPIRED",
                        expiredAt: now,
                        isActive: false,
                    },
                }
            );
            offer.status = "EXPIRED";
            offer.isActive = false;
        }

        const executionJob = pool.executionJobId
            ? await ExecutionJob.findById(pool.executionJobId).lean()
            : null;

        const participations = await WorkerPoolParticipation.find({
            poolId: pool._id,
            isActive: { $ne: false },
        }).lean();

        const requirements = normalizeTeamRequirements({
            pool,
            executionJob,
        });

        const requiredCrew = buildRequiredCrew({
            participations,
            requirements,
        });

        const totalRequiredWorkers = requirements.reduce(
            (sum, item) => sum + Math.max(0, safeNumber(item.requiredCount)),
            0
        );

        // Only selected/confirmed/locked members count toward the final gang.
        // Standby/backup workers are intentionally excluded from this number.
        const exactAcceptedWorkers = requiredCrew.length;
        const compatibilityAcceptedWorkers = Math.min(
            totalRequiredWorkers || Number.MAX_SAFE_INTEGER,
            Math.max(
                safeNumber(pool?.summary?.totalSelectedWorkers),
                safeNumber(pool?.summary?.totalConfirmedWorkers),
                safeNumber(pool?.summary?.totalLockedWorkers)
            )
        );

        const totalAcceptedWorkers = Math.max(
            exactAcceptedWorkers,
            compatibilityAcceptedWorkers
        );

        const allAccepted =
            totalRequiredWorkers > 0 &&
            totalAcceptedWorkers >= totalRequiredWorkers;

        const jobStarted = isExecutionJobStarted(
            executionJob,
            pool,
            requiredCrew
        );

        // Privacy gate: names/photos are not even returned to the app until
        // the required crew has accepted AND the work has actually started.
        const teamVisible =
            allAccepted &&
            jobStarted &&
            requiredCrew.length >= totalRequiredWorkers;

        const captain = teamVisible
            ? chooseCaptain(requiredCrew)
            : null;

        let members = [];

        if (teamVisible) {
            const workerIds = requiredCrew.map((item) => item.workerId).filter(Boolean);
            const workerUsers = await VendorUsers.find({
                _id: { $in: workerIds },
            })
                .select("fullName username profile.fullName profile.photoUrl")
                .lean();

            const userMap = new Map(
                workerUsers.map((user) => [String(user._id), user])
            );

            members = requiredCrew.map((participation) => {
                const id = String(participation.workerId || "");
                const user = userMap.get(id) || {};

                return {
                    workerId: participation.workerId,
                    name:
                        participation?.workerSnapshot?.name ||
                        user?.profile?.fullName ||
                        user?.fullName ||
                        user?.username ||
                        "Worker",
                    photoUrl: user?.profile?.photoUrl || "",
                    roleKey: participation?.roleKey || "",
                    roleName: participation?.roleName || "Worker",
                    skillLevel:
                        participation?.skillLevel ||
                        participation?.workerSnapshot?.skillBand ||
                        "UNKNOWN",
                    crewRole:
                        participation?.crewRole ||
                        participation?.workerSnapshot?.crewRole ||
                        "WORKER",
                    status: participation?.status || "SELECTED",
                    isCaptain:
                        Boolean(captain) &&
                        String(captain?.workerId || "") === id,
                    isMe: String(workerId) === id,
                };
            });

            // Captain first; the authenticated worker remains highlighted by isMe.
            members.sort((a, b) => {
                if (a.isCaptain !== b.isCaptain) return a.isCaptain ? -1 : 1;
                return String(a.name || "").localeCompare(String(b.name || ""));
            });
        }

        const card = mapOfferCard({ offer, pool });
        const rolePayment = resolveRolePayment({
            offer,
            executionJob,
            requirements,
        });

        card.poolStatus = pool.status || "";
        card.jobStatus = executionJob?.status || pool.status || "";
        card.acceptedAt = offer.acceptedAt || null;
        card.categoryName =
            executionJob?.category?.name ||
            executionJob?.categorySnapshot?.name ||
            pool?.categorySnapshot?.name ||
            "";
        card.workTypeName =
            executionJob?.workType?.name ||
            executionJob?.workTypeSnapshot?.title ||
            executionJob?.workTypeSnapshot?.name ||
            pool?.workTypeSnapshot?.title ||
            pool?.workTypeSnapshot?.name ||
            pool?.workTitle ||
            "";
        card.quantity = executionJob?.quantity || null;
        card.durationDays = executionJob?.target?.targetDurationDays || null;
        card.deadlineAt = executionJob?.target?.deadlineAt || pool?.workWindow?.endAt || null;
        card.workLocation = executionJob?.workLocation || null;
        card.instructions = [
            ...(executionJob?.instructions || []),
            ...(executionJob?.safetyInstructions || []),
            ...(executionJob?.qualityInstructions || []),
        ];
        card.payment = rolePayment;
        card.totalRequiredWorkers = totalRequiredWorkers;
        card.totalAcceptedWorkers = totalAcceptedWorkers;

        card.executionJob = executionJob
            ? {
                _id: executionJob._id,
                jobCode: executionJob.jobCode,
                title: executionJob.title,
                description: executionJob.description,
                categorySnapshot: executionJob.categorySnapshot,
                workTypeSnapshot: executionJob.workTypeSnapshot,
                category: executionJob.category,
                workType: executionJob.workType,
                siteSnapshot: executionJob.siteSnapshot,
                workLocation: executionJob.workLocation,
                geoLocation: executionJob.geoLocation,
                quantity: executionJob.quantity,
                target: executionJob.target,
                teamRequirements: executionJob.teamRequirements,
                paymentConfig: {
                    paymentType: executionJob?.paymentConfig?.paymentType,
                    totalRequiredWorkers:
                        executionJob?.paymentConfig?.totalRequiredWorkers,
                },
                instructions: executionJob.instructions || [],
                safetyInstructions: executionJob.safetyInstructions || [],
                qualityInstructions: executionJob.qualityInstructions || [],
                status: executionJob.status,
            }
            : null;

        card.team = {
            currentWorkerAccepted:
                String(offer.status || "").toUpperCase() === "ACCEPTED" ||
                requiredCrew.some(
                    (item) => String(item.workerId || "") === String(workerId)
                ),
            totalRequiredWorkers,
            totalAcceptedWorkers,
            allAccepted,
            jobStarted,
            visible: teamVisible,
            jobStatus: executionJob?.status || pool.status || "",
            poolStatus: pool.status || "",
            reportAt: pool?.workWindow?.reportAt || null,
            requirements,
            members,
        };

        card.actionState = {
            inProgress: Boolean(
                offer.actionLock?.expiresAt &&
                new Date(offer.actionLock.expiresAt).getTime() > now.getTime()
            ),
            action: offer.actionLock?.action || "",
            retryAfterMs: offer.actionLock?.expiresAt
                ? Math.max(
                    0,
                    new Date(offer.actionLock.expiresAt).getTime() - now.getTime()
                )
                : 0,
        };

        return res.json({
            success: true,
            data: card,
            serverTime: now.toISOString(),
        });
    } catch (error) {
        console.error("[WORKER_OFFERED_JOBS][DETAILS]", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load offered job details",
            error: error.message,
        });
    }
};

export const markMyOfferViewed = async (req, res) => {
    try {
        const workerId = getWorkerId(req);
        const { offerId } = req.params;

        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required",
            });
        }

        const offer = await WorkerPoolOffer.findOne({
            _id: offerId,
            workerId,
            isActive: true,
        });

        if (!offer) {
            return res.status(404).json({
                success: false,
                message: "Offer not found",
            });
        }

        if (offer.status === "OFFERED") {
            offer.status = "VIEWED";
            offer.viewedAt = new Date();
            await offer.save();
        }

        return res.json({
            success: true,
            message: "Offer marked as viewed",
            data: offer,
        });
    } catch (error) {
        console.error("[WORKER_OFFERED_JOBS][VIEWED]", error);

        return res.status(500).json({
            success: false,
            message: "Failed to mark offer as viewed",
            error: error.message,
        });
    }
};

export const acceptMyOfferedJob = async (req, res) => {
    const workerId = getWorkerId(req);
    const { offerId } = req.params;
    const actionId = String(req.body?.actionId || "").trim();
    let lock = null;

    try {
        if (!workerId) {
            return res.status(401).json({
                success: false,
                message: "Worker authentication required",
            });
        }

        // Idempotent fast path: repeated taps, notification retries and cold-start
        // replays must return the authoritative accepted state, not a conflict.
        const acceptedOffer = await WorkerPoolOffer.findOne({
            _id: offerId,
            workerId,
            status: "ACCEPTED",
        }).lean();

        if (acceptedOffer) {
            await closeWorkerPoolOfferAppEvent({
                workerId,
                offerId,
                offerStatus: "ACCEPTED",
            }).catch(() => { });

            await publishAcceptedConfirmation({ workerId, offerId }).catch((error) => {
                console.error("[WORKER_OFFERED_JOBS][ACCEPTED_ALERT_REPLAY]", error);
            });

            return res.json({
                success: true,
                idempotent: true,
                alreadyAccepted: true,
                status: "ACCEPTED",
                message: "Job already accepted",
                executionJobId: acceptedOffer.executionJobId || null,
                actionId: actionId || null,
                serverTime: new Date().toISOString(),
            });
        }

        lock = await acquireWorkerPoolOfferActionLock({
            offerId,
            workerId,
            action: "ACCEPT",
        });

        const sourceOffer = lock.offer;
        const result = sourceOffer?.sourceType === "EXECUTION_JOB"
            ? await (await import("../../services/executionJobs/executionJobPool.service.js"))
                .acceptExecutionJobPoolOffer({ offerId, workerId })
            : await acceptWorkerPoolOffer({ offerId, workerId });

        await completeWorkerPoolOfferAction({
            offerId,
            workerId,
            token: lock.token,
            action: "ACCEPT",
            status: result.status || "ACCEPTED",
            code: result.alreadyAccepted ? "ALREADY_ACCEPTED" : "ACCEPTED",
        });

        await closeWorkerPoolOfferAppEvent({
            workerId,
            offerId,
            offerStatus: "ACCEPTED",
        }).catch(() => { });

        const acceptedAlert = await publishAcceptedConfirmation({
            workerId,
            offerId,
        }).catch((error) => {
            console.error("[WORKER_OFFERED_JOBS][ACCEPTED_ALERT]", error);
            return { published: false, reason: error?.message || "ACCEPTED_ALERT_FAILED" };
        });

        return res.json({
            success: true,
            message: result.message,
            status: result.status,
            idempotent: Boolean(result.alreadyAccepted),
            alreadyAccepted: Boolean(result.alreadyAccepted),
            actionId: actionId || null,
            participation: result.participation || null,
            assignmentStatus: result.assignmentStatus || null,
            executionJobId: result.executionJobId || null,
            acceptedAlertPublished: Boolean(acceptedAlert?.published),
            serverTime: new Date().toISOString(),
        });
    } catch (error) {
        if (lock?.token) {
            await releaseWorkerPoolOfferActionLock({
                offerId,
                workerId,
                token: lock.token,
                action: "ACCEPT",
                code: error?.code || "ACCEPT_FAILED",
            }).catch(() => { });
        }

        console.error("[WORKER_OFFERED_JOBS][ACCEPT]", error);

        return res.status(error.statusCode || 500).json({
            success: false,
            code: error.code || "OFFER_ACCEPT_FAILED",
            message:
                error.message ||
                "Unable to accept this work right now. We will show another matching work soon.",
            details: error.details || undefined,
            serverTime: new Date().toISOString(),
        });
    }
};

export const declineMyOfferedJob = async (req, res) => {
    const workerId = getWorkerId(req);
    const { offerId } = req.params;

    if (!workerId) {
        return res.status(401).json({
            success: false,
            message: "Worker authentication required",
        });
    }

    // Compatibility guard for older APKs. Warkr job offers are accept-only;
    // closing the overlay does not mutate or decline the backend offer.
    return res.status(405).json({
        success: false,
        code: "OFFER_DECLINE_DISABLED",
        message: "Declining job offers is not available. You may accept the job or close the alert.",
        offerId,
        serverTime: new Date().toISOString(),
    });
};
