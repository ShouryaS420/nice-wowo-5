import VendorUsers from "../../models/VendorUsers.js";
import WorkerSkillProfile from "../../models/intelligence/WorkerSkillProfile.js";
import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import WorkerBaseLocation from "../../models/intelligence/WorkerBaseLocation.js";
import WorkerCapacitySnapshot from "../../models/intelligence/WorkerCapacitySnapshot.js";
import CapacityZone from "../../models/intelligence/CapacityZone.js";

function normalizeTradeKey(value = "") {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_]/g, "");
}

function normalizeZoneKey(value = "") {
    return String(value || "unknown")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_")
        .replace(/[^a-z0-9_]/g, "");
}

function calculateUtilization(activeAssignmentCount = 0, maxAssignments = 1) {
    const max = Math.max(Number(maxAssignments || 1), 1);
    const active = Math.max(Number(activeAssignmentCount || 0), 0);
    return Math.min(100, Math.round((active / max) * 100));
}

function getCapacityStatus(availability) {
    const status = availability?.currentStatus || "AVAILABLE";

    if (status === "AVAILABLE") return "AVAILABLE";
    if (status === "BOOKED") return "ASSIGNED";
    if (status === "ON_SITE") return "ON_SITE";
    if (status === "ON_LEAVE") return "LEAVE";

    return "OFFLINE";
}

function isEligibleWorker({ worker, availability, skillProfile }) {
    if (!worker || worker.isActive === false) return false;
    if (worker.approvalStatus && worker.approvalStatus !== "APPROVED") return false;
    if (!skillProfile?.trades?.length) return false;

    return ["AVAILABLE", "BOOKED"].includes(availability?.currentStatus || "AVAILABLE");
}

export async function rebuildWorkerCapacitySnapshots({ limit = 1000 } = {}) {
    const workers = await VendorUsers.find({
        isActive: { $ne: false },
        approvalStatus: "APPROVED",
    })
        .select("_id approvalStatus isActive")
        .limit(limit)
        .lean();

    const workerIds = workers.map((worker) => worker._id);

    const [skillProfiles, availabilityDocs] = await Promise.all([
        WorkerSkillProfile.find({
            workerId: { $in: workerIds },
            isActive: true,
        }).lean(),

        WorkerAvailability.find({
            workerId: { $in: workerIds },
            isActive: true,
        }).lean(),
    ]);

    const workerMap = new Map(workers.map((worker) => [String(worker._id), worker]));
    const skillMap = new Map(skillProfiles.map((item) => [String(item.workerId), item]));
    const availabilityMap = new Map(availabilityDocs.map((item) => [String(item.workerId), item]));

    const snapshots = [];

    for (const worker of workers) {
        const skillProfile = skillMap.get(String(worker._id));
        const availability = availabilityMap.get(String(worker._id));

        if (!skillProfile?.trades?.length) continue;

        const eligible = isEligibleWorker({ worker, availability, skillProfile });
        const activeAssignmentCount = Number(availability?.activeAssignmentCount || 0);
        const maxAssignments = Number(availability?.maxActiveAssignments || 1);
        const utilizationPercent = calculateUtilization(activeAssignmentCount, maxAssignments);

        for (const trade of skillProfile.trades) {
            snapshots.push({
                vendorUserId: worker._id,
                tradeKey: normalizeTradeKey(trade.tradeKey),
                roleKey: normalizeTradeKey(trade.tradeKey),
                currentStatus: getCapacityStatus(availability),
                capacityScore: eligible ? Math.max(20, 100 - utilizationPercent) : 0,
                activeWorkOrders: activeAssignmentCount,
                nextAvailableDate: availability?.availableFrom || new Date(),
                utilizationPercent,
                isEligibleForAllocation: eligible,
            });
        }
    }

    if (snapshots.length) {
        await WorkerCapacitySnapshot.deleteMany({
            vendorUserId: { $in: workerIds },
        });

        await WorkerCapacitySnapshot.insertMany(snapshots, {
            ordered: false,
        });
    }

    return {
        success: true,
        workersChecked: workers.length,
        snapshotsCreated: snapshots.length,
    };
}

export async function rebuildCapacityZones() {
    const [locations, availabilityDocs] = await Promise.all([
        WorkerBaseLocation.find({ isActive: true }).lean(),
        WorkerAvailability.find({ isActive: true }).lean(),
    ]);

    const availabilityMap = new Map(
        availabilityDocs.map((item) => [String(item.workerId), item])
    );

    const zoneMap = new Map();

    for (const location of locations) {
        const zoneKey = normalizeZoneKey(location.area || location.city || "unknown");
        const zoneName = location.area || location.city || "Unknown";

        if (!zoneMap.has(zoneKey)) {
            zoneMap.set(zoneKey, {
                zoneKey,
                zoneName,
                totalWorkers: 0,
                availableWorkers: 0,
                assignedWorkers: 0,
                futureBookedWorkers: 0,
            });
        }

        const zone = zoneMap.get(zoneKey);
        const availability = availabilityMap.get(String(location.workerId));
        const status = availability?.currentStatus || "AVAILABLE";

        zone.totalWorkers += 1;

        if (status === "AVAILABLE") zone.availableWorkers += 1;
        if (["BOOKED", "ON_SITE"].includes(status)) zone.assignedWorkers += 1;
        if (availability?.currentWorkOrderId) zone.futureBookedWorkers += 1;
    }

    const savedZones = [];

    for (const zone of zoneMap.values()) {
        const utilizationPercent = zone.totalWorkers
            ? Math.round((zone.assignedWorkers / zone.totalWorkers) * 100)
            : 0;

        const overloadPercent = Math.max(utilizationPercent - 85, 0);

        const saved = await CapacityZone.findOneAndUpdate(
            { zoneKey: zone.zoneKey },
            {
                $set: {
                    ...zone,
                    utilizationPercent,
                    overloadPercent,
                },
            },
            { new: true, upsert: true, runValidators: true }
        );

        savedZones.push(saved);
    }

    return {
        success: true,
        zonesUpdated: savedZones.length,
        zones: savedZones,
    };
}

export async function getCapacityOverview() {
    const [workerStats, zoneStats] = await Promise.all([
        WorkerCapacitySnapshot.aggregate([
            {
                $group: {
                    _id: null,
                    totalSnapshots: { $sum: 1 },
                    availableWorkers: {
                        $sum: {
                            $cond: [{ $eq: ["$currentStatus", "AVAILABLE"] }, 1, 0],
                        },
                    },
                    assignedWorkers: {
                        $sum: {
                            $cond: [
                                { $in: ["$currentStatus", ["ASSIGNED", "ON_SITE"]] },
                                1,
                                0,
                            ],
                        },
                    },
                    avgUtilization: { $avg: "$utilizationPercent" },
                },
            },
        ]),

        CapacityZone.aggregate([
            {
                $group: {
                    _id: null,
                    totalZones: { $sum: 1 },
                    overloadedZones: {
                        $sum: {
                            $cond: [{ $gt: ["$overloadPercent", 0] }, 1, 0],
                        },
                    },
                    futureBookedWorkers: { $sum: "$futureBookedWorkers" },
                },
            },
        ]),
    ]);

    const worker = workerStats[0] || {};
    const zone = zoneStats[0] || {};

    return {
        totalWorkerCapacityRows: worker.totalSnapshots || 0,
        availableWorkers: worker.availableWorkers || 0,
        assignedWorkers: worker.assignedWorkers || 0,
        utilization: Math.round(worker.avgUtilization || 0),
        totalZones: zone.totalZones || 0,
        overloadedZones: zone.overloadedZones || 0,
        futureBookedWorkers: zone.futureBookedWorkers || 0,
    };
}

export async function rebuildFullCapacitySnapshot() {
    const workerResult = await rebuildWorkerCapacitySnapshots();
    const zoneResult = await rebuildCapacityZones();

    return {
        success: true,
        workerResult,
        zoneResult,
        overview: await getCapacityOverview(),
    };
}