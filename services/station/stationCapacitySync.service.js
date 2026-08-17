import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import WorkerCapacitySnapshot from "../../models/intelligence/WorkerCapacitySnapshot.js";

function normalizeKey(value = "") {
    return String(value || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function getSkillKeys(worker) {
    const constructionMap = worker.skillsV2?.construction || {};
    const interiorMap = worker.skillsV2?.interior || {};

    const constructionMain = Object.keys(constructionMap);
    const interiorMain = Object.keys(interiorMap);

    const constructionSub = Object.values(constructionMap).flat();
    const interiorSub = Object.values(interiorMap).flat();

    const values = [
        worker.department,
        ...(worker.skills || []),
        ...constructionMain,
        ...interiorMain,
        ...constructionSub,
        ...interiorSub,
    ];

    const keys = [...new Set(values.map(normalizeKey).filter(Boolean))];

    return keys.length ? keys : ["GENERAL"];
}

function getRoleKeyFromTrade(tradeKey) {
    const key = normalizeKey(tradeKey);

    if (key.includes("SHUTTER")) return "SHUTTERING_WORKER";
    if (key.includes("BAR") || key.includes("STEEL")) return "BAR_BENDER";
    if (key.includes("CONCRETE")) return "CONCRETE_WORKER";
    if (key.includes("ELECTRIC")) return "ELECTRICIAN";
    if (key.includes("PLUMB")) return "PLUMBER";
    if (key.includes("TILE")) return "TILE_WORKER";
    if (key.includes("PAINT")) return "PAINTER";
    if (key.includes("HELPER")) return "GENERAL_HELPER";

    return `${key}_WORKER`;
}

export async function syncWorkerStationCapacity(worker, { session = null } = {}) {
    const stationAssignment = worker.stationAssignment || {};
    const stationKey = normalizeKey(stationAssignment.stationKey || worker.stationKey || "");

    const hasBed =
        !!stationAssignment.stationId &&
        !!stationAssignment.roomId &&
        !!stationAssignment.bedId &&
        !!stationAssignment.storageUnitId &&
        !!stationKey;

    if (!hasBed) {
        await WorkerCapacitySnapshot.updateMany(
            { vendorUserId: worker._id },
            {
                $set: {
                    bedAssigned: false,
                    isEligibleForAllocation: false,
                    currentStatus: "OFFLINE",
                },
            },
            { session }
        );

        await WorkerAvailability.findOneAndUpdate(
            { workerId: worker._id },
            {
                $set: {
                    currentStatus: "INACTIVE",
                    isActive: false,
                    lastStatusChangedAt: new Date(),
                },
            },
            { upsert: true, new: true, session }
        );

        return {
            synced: true,
            eligible: false,
            snapshots: 0,
        };
    }

    await WorkerAvailability.findOneAndUpdate(
        { workerId: worker._id },
        {
            $set: {
                currentStatus: "AVAILABLE",
                availableFrom: new Date(),
                currentWorkOrderId: null,
                currentWorkerTaskId: null,
                activeAssignmentCount: 0,
                isActive: true,
                lastStatusChangedAt: new Date(),
            },
        },
        { upsert: true, new: true, session }
    );

    const skillKeys = getSkillKeys(worker);

    for (const tradeKey of skillKeys) {
        await WorkerCapacitySnapshot.findOneAndUpdate(
            {
                vendorUserId: worker._id,
                tradeKey,
            },
            {
                $set: {
                    vendorUserId: worker._id,
                    stationKey,
                    stationId: stationAssignment.stationId,
                    roomId: stationAssignment.roomId,
                    bedId: stationAssignment.bedId,
                    bedAssigned: true,

                    tradeKey,
                    roleKey: getRoleKeyFromTrade(tradeKey),

                    currentStatus: "AVAILABLE",
                    capacityScore: 100,
                    activeWorkOrders: 0,
                    nextAvailableDate: new Date(),
                    utilizationPercent: 0,
                    isEligibleForAllocation: true,
                },
            },
            { upsert: true, new: true, session }
        );
    }

    await WorkerCapacitySnapshot.updateMany(
        {
            vendorUserId: worker._id,
            tradeKey: { $nin: skillKeys },
        },
        {
            $set: {
                isEligibleForAllocation: false,
                currentStatus: "OFFLINE",
            },
        },
        { session }
    );

    return {
        synced: true,
        eligible: true,
        stationKey,
        snapshots: skillKeys.length,
    };
}