import WorkOrder from "../../models/workOrder/WorkOrder.js";
import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolInvite from "../../models/intelligence/WorkerPoolInvite.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import {
    generateInitialOfferWaveForPool,
    refreshPoolOfferCounters,
} from "./workerPoolOfferWave.service.js";

function normalizeKey(value = "", fallback = "") {
    const raw = String(value || fallback || "").trim();

    if (!raw) return "";

    return raw
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function titleCaseFromKey(value = "") {
    return String(value || "")
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, (char) => char.toUpperCase());
}

function safeNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function dateToDateKey(value) {
    if (!value) return "";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "";

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function buildDateFromDateKey(dateKey, time = "09:00") {
    if (!dateKey) return null;

    const safeTime = time || "09:00";
    const date = new Date(`${dateKey}T${safeTime}:00+05:30`);

    if (Number.isNaN(date.getTime())) return null;

    return date;
}

function getExecutionDateKey(workOrder) {
    return (
        workOrder?.executionSlot?.dateKey ||
        workOrder?.remainingPayment?.selectedSlot?.dateKey ||
        workOrder?.slotSnapshot?.dateKey ||
        workOrder?.slotSnapshot?.dateLabel ||
        dateToDateKey(workOrder?.slotSnapshot?.date) ||
        ""
    );
}

function getCityKey(workOrder) {
    return normalizeKey(
        workOrder?.executionSlot?.cityKey ||
        workOrder?.remainingPayment?.selectedSlot?.cityKey ||
        workOrder?.addressSnapshot?.city ||
        "PUNE"
    );
}

function getStationKey(workOrder) {
    return normalizeKey(
        workOrder?.executionSlot?.stationKey ||
        workOrder?.remainingPayment?.selectedSlot?.stationKey ||
        ""
    );
}

function getWorkTitle(workOrder) {
    return (
        workOrder?.workTypeSnapshot?.title ||
        workOrder?.categorySnapshot?.name ||
        workOrder?.title ||
        "Work Order"
    );
}

function getCategoryKey(workOrder) {
    return normalizeKey(
        workOrder?.categorySnapshot?.slug ||
        workOrder?.categorySnapshot?.key ||
        workOrder?.categorySnapshot?.name ||
        workOrder?.categoryKey ||
        ""
    );
}

function getWorkTypeKey(workOrder) {
    return normalizeKey(
        workOrder?.workTypeSnapshot?.slug ||
        workOrder?.workTypeSnapshot?.key ||
        workOrder?.workTypeSnapshot?.title ||
        workOrder?.workTypeKey ||
        ""
    );
}

function getSiteSnapshot(workOrder) {
    const address = workOrder?.addressSnapshot || {};
    const location = address.location || {};

    return {
        area: address.area || address.label || "",
        city: address.city || "",
        address:
            address.fullAddress ||
            address.address ||
            address.line1 ||
            "",

        latitude:
            address.latitude ??
            address.lat ??
            location.latitude ??
            location.lat ??
            null,

        longitude:
            address.longitude ??
            address.lng ??
            location.longitude ??
            location.lng ??
            null,
    };
}

function getWorkWindow(workOrder) {
    const dateKey = getExecutionDateKey(workOrder);

    const slot =
        workOrder?.executionSlot ||
        workOrder?.remainingPayment?.selectedSlot ||
        workOrder?.slotSnapshot ||
        {};

    const startAt =
        workOrder?.promiseWindow?.startAt ||
        workOrder?.executionWindow?.startAt ||
        slot.startAt ||
        buildDateFromDateKey(dateKey, slot.startTime || "09:00");

    const endAt =
        workOrder?.promiseWindow?.endAt ||
        workOrder?.executionWindow?.endAt ||
        slot.endAt ||
        buildDateFromDateKey(dateKey, slot.endTime || "18:00");

    const reportAt =
        workOrder?.executionWindow?.reportAt ||
        slot.reportAt ||
        buildDateFromDateKey(dateKey, slot.reportTime || slot.startTime || "08:30");

    const crewLockAt =
        workOrder?.executionWindow?.crewLockAt ||
        slot.crewLockAt ||
        buildDateFromDateKey(dateKey, slot.crewLockTime || "07:30");

    return {
        startAt: startAt ? new Date(startAt) : null,
        endAt: endAt ? new Date(endAt) : null,
        reportAt: reportAt ? new Date(reportAt) : null,
        crewLockAt: crewLockAt ? new Date(crewLockAt) : null,
    };
}

function inferRiskLevel(role) {
    const text = normalizeKey(
        `${role?.tradeKey || ""} ${role?.roleKey || ""} ${role?.packageType || ""} ${role?.packageTitle || ""}`
    );

    const roleKey = normalizeKey(role?.roleKey || "");
    const tradeKey = normalizeKey(role?.tradeKey || "");
    const roleName = normalizeKey(role?.roleName || "");

    if (
        roleKey === "HELPER" ||
        tradeKey === "HELPER" ||
        roleName.includes("HELPER")
    ) {
        return "LOW";
    }

    if (
        text.includes("LIFT_CORE") ||
        text.includes("RETAINING") ||
        text.includes("HEIGHT") ||
        text.includes("LIVE_ELECTRICAL")
    ) {
        return "CRITICAL";
    }

    if (
        text.includes("SLAB") ||
        text.includes("COLUMN") ||
        text.includes("BEAM") ||
        text.includes("FOOTING") ||
        text.includes("SHUTTERING") ||
        text.includes("BAR_BENDING") ||
        text.includes("CONCRETE")
    ) {
        return "HIGH";
    }

    if (
        text.includes("MASONRY") ||
        text.includes("PLASTER") ||
        text.includes("CONDUIT") ||
        text.includes("TILING")
    ) {
        return "MEDIUM";
    }

    return "LOW";
}

function buildPoolRoles(requirementPlan) {
    return (requirementPlan.roles || [])
        .map((role) => {
            const tradeKey = normalizeKey(role.tradeKey || role.packageType || "GENERAL");
            const roleKey = normalizeKey(role.roleKey || role.roleName || tradeKey);
            const roleName = role.roleName || titleCaseFromKey(roleKey);
            const requiredWorkers = Math.max(0, safeNumber(role.requiredWorkers, 0));

            return {
                requirementRoleId: role._id || null,

                packageId: role.packageId || null,
                packageType: role.packageType || "",
                packageTitle: role.packageTitle || "",

                tradeKey,
                roleKey,
                roleName,

                skillLevel: role.skillLevel || "SKILLED",
                riskLevel: role.riskLevel || inferRiskLevel(role),

                allowTrialWorkers: true,
                allowLowLevelHelpers: true,

                requiredWorkers,

                offeredWorkers: 0,
                viewedWorkers: 0,
                acceptedWorkers: 0,
                joinedWorkers: 0,
                selectedWorkers: 0,
                standbyWorkers: 0,
                confirmedWorkers: 0,
                lockedWorkers: 0,
                replacedWorkers: 0,
                noShowWorkers: 0,
                completedWorkers: 0,

                availableSpots: requiredWorkers,
                standbyLimit: Math.max(1, Math.ceil(requiredWorkers * 0.3)),
                waveNo: 0,

                status: "OPEN",
            };
        })
        .filter((role) => role.requiredWorkers > 0 && role.tradeKey && role.roleKey);
}

function buildSummary(roles) {
    return {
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
}

function buildOfferStrategy() {
    return {
        mode: "SMART_CONTROLLED",
        offerMultiplier: 1.4,
        offerBuffer: 2,
        offerExpiryMinutes: 240,
        maxWaveNo: 5,

        allowStandby: true,
        standbyMultiplier: 0.3,

        autoReplacementEnabled: true,
        replacementScoreGap: 18,
        maxReplacementsPerRole: 2,

        mixedUtilizationEnabled: true,
        newWorkerTrialEnabled: true,
    };
}

async function deactivateOldInviteRecords(poolId) {
    await WorkerPoolInvite.updateMany(
        {
            poolId,
            isActive: true,
            status: { $in: ["INVITED", "VIEWED"] },
        },
        {
            $set: {
                status: "CANCELLED",
                isActive: false,
            },
        }
    );
}

export async function createWorkerPoolForWorkOrder({
    workOrderId,
    autoGenerateInitialWave = false,
} = {}) {
    const workOrder = await WorkOrder.findById(workOrderId);

    if (!workOrder) {
        const error = new Error("Work order not found.");
        error.statusCode = 404;
        throw error;
    }

    const requirementPlan = await WorkerRequirementPlan.findOne({
        workOrderId,
        isActive: true,
    }).sort({ createdAt: -1 });

    if (!requirementPlan) {
        const error = new Error("Worker requirement plan not found.");
        error.statusCode = 404;
        throw error;
    }

    const roles = buildPoolRoles(requirementPlan);

    if (!roles.length) {
        const error = new Error("Worker requirement plan has no valid worker roles.");
        error.statusCode = 400;
        throw error;
    }

    const executionDateKey = getExecutionDateKey(workOrder);
    const cityKey = getCityKey(workOrder);
    const stationKey = getStationKey(workOrder);
    const workWindow = getWorkWindow(workOrder);
    const siteSnapshot = getSiteSnapshot(workOrder);

    const pool = await WorkerPool.findOneAndUpdate(
        {
            workOrderId,
        },
        {
            $setOnInsert: {
                workOrderId,
                openedAt: new Date(),
            },

            $set: {
                requirementPlanId: requirementPlan._id,

                executionSlotLockId:
                    workOrder?.executionSlotLockId ||
                    workOrder?.slotLockId ||
                    null,

                categoryKey: getCategoryKey(workOrder),
                workTypeKey: getWorkTypeKey(workOrder),
                workTitle: getWorkTitle(workOrder),

                executionDateKey,
                cityKey,
                stationKey,

                siteSnapshot,
                workWindow,

                offerStrategy: buildOfferStrategy(),

                waveState: {
                    currentWaveNo: 0,
                    currentLayer: "",
                    lastWaveRunAt: null,
                    nextWaveEligibleAt: null,
                    isWaveRunning: false,
                },

                roles,
                summary: buildSummary(roles),

                status: "OPEN",
                createdReason:
                    workOrder?.remainingPayment?.status === "PAID"
                        ? "PAYMENT_SUCCESS"
                        : "SLOT_LOCKED",

                isActive: true,
            },
        },
        {
            new: true,
            upsert: true,
            runValidators: true,
        }
    );

    requirementPlan.status = "PENDING";
    await requirementPlan.save();

    workOrder.status = "WORKER_ASSIGNMENT_IN_PROGRESS";
    workOrder.workerPoolId = pool._id;

    await workOrder.save();

    await deactivateOldInviteRecords(pool._id);

    let initialWave = null;
    let initialWaveError = null;

    if (autoGenerateInitialWave) {
        try {
            initialWave = await generateInitialOfferWaveForPool({
                poolId: pool._id,
            });

            console.log("[WORKER_POOL][INITIAL_OFFER_WAVE_SUCCESS]", {
                poolId: String(pool._id),
                createdOfferCount: initialWave?.createdOfferCount || 0,
                waveNo: initialWave?.waveNo,
                waveLayer: initialWave?.waveLayer,
                fallbackFromWaveOne: Boolean(initialWave?.fallbackFromWaveOne),
            });
        } catch (error) {
            initialWaveError = {
                message: error.message,
                stack: error.stack,
            };

            console.error("[WORKER_POOL][INITIAL_OFFER_WAVE_FAILED]", {
                poolId: String(pool._id),
                message: error.message,
                stack: error.stack,
            });
        }
    }

    return {
        pool,
        initialWave,
        initialWaveError,
    };
}

export async function recalculateWorkerPoolStatus(poolId) {
    return refreshPoolOfferCounters({ poolId });
}

/**
 * Old invite compatibility.
 * New Worker App should use WorkerPoolOffer APIs.
 */
export async function joinWorkerPoolInvite({ inviteId, workerId }) {
    const invite = await WorkerPoolInvite.findOne({
        _id: inviteId,
        workerId,
        isActive: true,
    });

    if (!invite) {
        const error = new Error("Pool invite not found. Please refresh Available Jobs.");
        error.statusCode = 404;
        throw error;
    }

    const matchingOffer = await WorkerPoolOffer.findOne({
        poolId: invite.poolId,
        workerId,
        roleKey: invite.roleKey,
        isActive: true,
        status: { $in: ["OFFERED", "VIEWED"] },
    }).lean();

    if (!matchingOffer) {
        const error = new Error(
            "This invite has moved to the new smart offer system. Please refresh Available Jobs."
        );
        error.statusCode = 400;
        throw error;
    }

    return matchingOffer;
}