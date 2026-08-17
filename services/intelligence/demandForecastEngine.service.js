import WorkerRequirementPlan from "../../models/intelligence/WorkerRequirementPlan.js";
import WorkerCapacitySnapshot from "../../models/intelligence/WorkerCapacitySnapshot.js";
import DemandForecastSnapshot from "../../models/intelligence/DemandForecastSnapshot.js";
import WorkOrder from "../../models/workOrder/WorkOrder.js";

function toDateKey(date = new Date()) {
    return new Date(date).toISOString().slice(0, 10);
}

function addDays(date, days) {
    const next = new Date(date);
    next.setDate(next.getDate() + Number(days || 0));
    return next;
}

function normalizeCityKey(value = "") {
    return String(value || "unknown")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function getDemandPressure(required, available) {
    if (required <= 0) return "LOW";

    const shortage = Math.max(required - available, 0);
    const shortagePercent = Math.round((shortage / required) * 100);

    if (shortagePercent >= 50) return "CRITICAL";
    if (shortagePercent >= 25) return "HIGH";
    if (shortagePercent > 0) return "NORMAL";
    return "LOW";
}

function getForecastStatus(totalRequired, totalAvailable) {
    if (totalRequired <= 0) return "HEALTHY";

    const shortage = Math.max(totalRequired - totalAvailable, 0);
    const shortagePercent = Math.round((shortage / totalRequired) * 100);

    if (shortagePercent >= 50) return "CRITICAL";
    if (shortagePercent >= 25) return "RISK";
    if (shortagePercent > 0) return "WATCH";
    return "HEALTHY";
}

function getWorkOrderCityKey(workOrder) {
    return normalizeCityKey(
        workOrder?.addressSnapshot?.city ||
            workOrder?.addressSnapshot?.area ||
            workOrder?.siteSnapshot?.city ||
            "unknown"
    );
}

export async function generateDemandForecast({
    cityKey = "PUNE",
    windowDays = 7,
    fromDate = new Date(),
} = {}) {
    const normalizedCityKey = normalizeCityKey(cityKey);
    const dateFrom = toDateKey(fromDate);
    const dateTo = toDateKey(addDays(fromDate, windowDays));

    const activeStatuses = [
        "WORKER_POOL_LIVE",
        "WORKER_ASSIGNMENT_IN_PROGRESS",
        "READY_FOR_WORKER_ASSIGNMENT",
        "IN_PROGRESS",
    ];

    const workOrders = await WorkOrder.find({
        status: { $in: activeStatuses },
    }).lean();

    const filteredWorkOrderIds = workOrders
        .filter((order) => getWorkOrderCityKey(order) === normalizedCityKey)
        .map((order) => order._id);

    const plans = await WorkerRequirementPlan.find({
        workOrderId: { $in: filteredWorkOrderIds },
        isActive: true,
        status: { $in: ["PENDING", "PARTIAL", "READY"] },
    }).lean();

    const demandMap = new Map();

    for (const plan of plans) {
        for (const role of plan.roles || []) {
            const tradeKey = String(role.tradeKey || "general").toLowerCase();
            const required = Math.max(
                Number(role.requiredWorkers || 0) - Number(role.filledWorkers || 0),
                0
            );

            demandMap.set(tradeKey, (demandMap.get(tradeKey) || 0) + required);
        }
    }

    const capacityRows = await WorkerCapacitySnapshot.find({
        isEligibleForAllocation: true,
        currentStatus: "AVAILABLE",
    }).lean();

    const availabilityMap = new Map();

    for (const row of capacityRows) {
        const tradeKey = String(row.tradeKey || "general").toLowerCase();
        availabilityMap.set(tradeKey, (availabilityMap.get(tradeKey) || 0) + 1);
    }

    const tradeKeys = new Set([
        ...Array.from(demandMap.keys()),
        ...Array.from(availabilityMap.keys()),
    ]);

    const tradeDemands = Array.from(tradeKeys).map((tradeKey) => {
        const requiredWorkers = demandMap.get(tradeKey) || 0;
        const availableWorkers = availabilityMap.get(tradeKey) || 0;
        const shortageWorkers = Math.max(requiredWorkers - availableWorkers, 0);

        return {
            tradeKey,
            requiredWorkers,
            availableWorkers,
            shortageWorkers,
            demandPressure: getDemandPressure(requiredWorkers, availableWorkers),
        };
    });

    const totalRequiredWorkers = tradeDemands.reduce(
        (sum, item) => sum + Number(item.requiredWorkers || 0),
        0
    );

    const totalAvailableWorkers = tradeDemands.reduce(
        (sum, item) => sum + Number(item.availableWorkers || 0),
        0
    );

    const totalShortageWorkers = Math.max(
        totalRequiredWorkers - totalAvailableWorkers,
        0
    );

    const snapshot = await DemandForecastSnapshot.findOneAndUpdate(
        {
            cityKey: normalizedCityKey,
            windowDays,
            dateFrom,
        },
        {
            $set: {
                cityKey: normalizedCityKey,
                windowDays,
                dateFrom,
                dateTo,
                tradeDemands,
                totalRequiredWorkers,
                totalAvailableWorkers,
                totalShortageWorkers,
                forecastStatus: getForecastStatus(
                    totalRequiredWorkers,
                    totalAvailableWorkers
                ),
                generatedAt: new Date(),
            },
        },
        { new: true, upsert: true, runValidators: true }
    );

    return snapshot;
}

export async function generateDefaultDemandForecasts() {
    const cities = ["PUNE", "PCMC", "MUMBAI"];
    const windows = [7, 15, 30];

    const results = [];

    for (const cityKey of cities) {
        for (const windowDays of windows) {
            const snapshot = await generateDemandForecast({
                cityKey,
                windowDays,
            });

            results.push(snapshot);
        }
    }

    return results;
}