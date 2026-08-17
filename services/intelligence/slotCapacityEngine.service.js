import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import SlotCapacitySnapshot from "../../models/intelligence/SlotCapacitySnapshot.js";
import VendorUsers from "../../models/VendorUsers.js";

function normalizeKey(value = "") {
    return String(value || "GENERAL")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function getWorkerTradeKeys(worker) {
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

export async function recalculateSlotCapacity(cityKey, dateKey) {
    const normalizedCityKey = normalizeKey(cityKey);

    const workers = await VendorUsers.find({
        isActive: true,
        role: "WORKER",
        approvalStatus: "APPROVED",
        onboardingStep: "DONE",
        "stationAssignment.stationKey": { $exists: true, $ne: "" },
        "stationAssignment.bedId": { $exists: true, $ne: null },
    }).lean();

    const workerIds = workers.map((worker) => worker._id);

    const availability = await WorkerAvailability.find({
        workerId: { $in: workerIds },
        isActive: true,
    }).lean();

    const availabilityMap = new Map(
        availability.map((row) => [String(row.workerId), row])
    );

    const tradeMap = {};

    for (const worker of workers) {
        const stationKey = normalizeKey(worker.stationAssignment?.stationKey);

        if (normalizedCityKey !== "PUNE" && stationKey !== normalizedCityKey) {
            continue;
        }

        const workerAvailability = availabilityMap.get(String(worker._id));
        const currentStatus = workerAvailability?.currentStatus || "AVAILABLE";
        const tradeKeys = getWorkerTradeKeys(worker);

        for (const tradeKey of tradeKeys) {
            if (!tradeMap[tradeKey]) {
                tradeMap[tradeKey] = {
                    tradeKey,
                    totalWorkers: 0,
                    availableWorkers: 0,
                    bookedWorkers: 0,
                };
            }

            tradeMap[tradeKey].totalWorkers += 1;

            if (currentStatus === "AVAILABLE") {
                tradeMap[tradeKey].availableWorkers += 1;
            }

            if (["BOOKED", "ON_SITE"].includes(currentStatus)) {
                tradeMap[tradeKey].bookedWorkers += 1;
            }
        }
    }

    const tradeCapacities = Object.values(tradeMap).map((item) => {
        const reservedWorkers = Number(reservedByTrade[item.tradeKey] || 0);
        const availableAfterReservation = Math.max(
            Number(item.availableWorkers || 0) - reservedWorkers,
            0
        );

        return {
            ...item,
            reservedWorkers,
            availableWorkers: availableAfterReservation,
            rawAvailableWorkers: item.availableWorkers,
            utilizationPercent:
                item.totalWorkers > 0
                    ? Math.round(
                        ((Number(item.bookedWorkers || 0) + reservedWorkers) /
                            item.totalWorkers) *
                        100
                    )
                    : 0,
        };
    });

    const uniqueWorkerCount = workers.length;

    const rawAvailableWorkers = workers.filter((worker) => {
        const row = availabilityMap.get(String(worker._id));
        return !row || row.currentStatus === "AVAILABLE";
    }).length;

    const totalReservedWorkers = reservations.reduce(
        (sum, reservation) => sum + Number(reservation.totalReservedWorkers || 0),
        0
    );

    const totalAvailableWorkers = Math.max(
        rawAvailableWorkers - totalReservedWorkers,
        0
    );

    const totalBookedWorkers = workers.filter((worker) => {
        const row = availabilityMap.get(String(worker._id));
        return row && ["BOOKED", "ON_SITE"].includes(row.currentStatus);
    }).length;

    const utilizationPercent =
        uniqueWorkerCount > 0
            ? Math.round((totalBookedWorkers / uniqueWorkerCount) * 100)
            : 0;

    const isSlotOpen = utilizationPercent < 90;

    const reservations = await CapacityReservation.find({
        cityKey: normalizedCityKey,
        dateKey,
        status: "RESERVED",
    }).lean();

    const reservedByTrade = {};

    for (const reservation of reservations) {
        for (const role of reservation.roles || []) {
            const tradeKey = normalizeKey(role.tradeKey);
            reservedByTrade[tradeKey] =
                (reservedByTrade[tradeKey] || 0) + Number(role.reservedWorkers || 0);
        }
    }

    return SlotCapacitySnapshot.findOneAndUpdate(
        {
            cityKey: normalizedCityKey,
            dateKey,
        },
        {
            $set: {
                cityKey: normalizedCityKey,
                dateKey,
                tradeCapacities,
                totalWorkers: uniqueWorkerCount,
                totalAvailableWorkers,
                totalBookedWorkers,
                utilizationPercent,
                isSlotOpen,
            },
        },
        {
            upsert: true,
            new: true,
        }
    );
}