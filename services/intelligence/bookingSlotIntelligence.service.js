import SlotCapacitySnapshot from "../../models/intelligence/SlotCapacitySnapshot.js";
import DemandForecastSnapshot from "../../models/intelligence/DemandForecastSnapshot.js";

function normalizeCityKey(value = "") {
    return String(value || "PUNE")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "_")
        .replace(/[^A-Z0-9_]/g, "");
}

function getSlotDecision({ capacity, forecast }) {
    const utilization = Number(capacity?.utilizationPercent || 0);
    const shortage = Number(forecast?.totalShortageWorkers || 0);
    const forecastStatus = String(forecast?.forecastStatus || "HEALTHY");

    if (!capacity) {
        return {
            status: "LIMITED",
            canBook: true,
            reason: "Capacity snapshot not available. Booking can continue with review.",
        };
    }

    if (capacity.isSlotOpen === false || utilization >= 95) {
        return {
            status: "CLOSED",
            canBook: false,
            reason: "Worker capacity is full for this date.",
        };
    }

    if (utilization >= 85 || forecastStatus === "CRITICAL" || shortage > 10) {
        return {
            status: "LIMITED",
            canBook: true,
            reason: "Slot has high demand. Booking can continue but assignment may need review.",
        };
    }

    return {
        status: "OPEN",
        canBook: true,
        reason: "Slot has enough available execution capacity.",
    };
}

export async function checkBookingSlotIntelligence({
    cityKey,
    dateKey,
}) {
    const normalizedCityKey = normalizeCityKey(cityKey);

    const [capacity, forecast] = await Promise.all([
        SlotCapacitySnapshot.findOne({
            cityKey: normalizedCityKey,
            dateKey,
        }).lean(),

        DemandForecastSnapshot.findOne({
            cityKey: normalizedCityKey,
            windowDays: 7,
        })
            .sort({ generatedAt: -1 })
            .lean(),
    ]);

    const decision = getSlotDecision({ capacity, forecast });

    return {
        cityKey: normalizedCityKey,
        dateKey,

        decision,

        capacity: capacity
            ? {
                utilizationPercent: capacity.utilizationPercent || 0,
                totalWorkers: capacity.totalWorkers || 0,
                availableWorkers: capacity.totalAvailableWorkers || 0,
                bookedWorkers: capacity.totalBookedWorkers || 0,
                isSlotOpen: capacity.isSlotOpen,
                tradeCapacities: capacity.tradeCapacities || [],
            }
            : null,

        demand: forecast
            ? {
                forecastStatus: forecast.forecastStatus,
                totalRequiredWorkers: forecast.totalRequiredWorkers || 0,
                totalAvailableWorkers: forecast.totalAvailableWorkers || 0,
                totalShortageWorkers: forecast.totalShortageWorkers || 0,
                tradeDemands: forecast.tradeDemands || [],
            }
            : null,
    };
}