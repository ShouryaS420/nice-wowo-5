import mongoose from "mongoose";
import TransportVehicle from "../../models/operations/TransportVehicle.js";
import WarkrStation from "../../models/station/WarkrStation.js";

function asObjectId(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function cleanText(value) {
    return String(value || "").trim();
}

function cleanUpper(value, fallback = "") {
    return cleanText(value || fallback).toUpperCase();
}

function toNumber(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function firstValue(...values) {
    for (const value of values) {
        if (value !== undefined && value !== null && value !== "") return value;
    }
    return null;
}

function normalizeVehicleType(value = "", capacity = 0) {
    const raw = cleanUpper(value);
    if (["CAR_7", "SUV_7", "BOLERO_7", "TRAVELLER_17", "BUS_25"].includes(raw)) return raw;
    if (["CAR", "SUV"].includes(raw)) return "CAR_7";
    if (raw === "BOLERO") return "BOLERO_7";
    if (["TRAVELLER", "TEMPO_TRAVELLER", "TT"].includes(raw)) return "TRAVELLER_17";
    if (["BUS", "MINI_BUS"].includes(raw)) return capacity >= 24 ? "BUS_25" : raw;
    if (capacity <= 7 && capacity > 0) return "CAR_7";
    if (capacity <= 18 && capacity > 7) return "TRAVELLER_17";
    if (capacity > 18) return "BUS_25";
    return raw || "OTHER";
}

export function normalizeVehicleCapacity(input = {}) {
    const legacyCapacity = toNumber(firstValue(input.capacity, input.seats, input.seatCount, input.seatingCapacity), 0);
    const seatingCapacity = toNumber(firstValue(input.seatingCapacity, input.seats, input.seatCount, input.capacity), legacyCapacity);
    const usableCapacity = toNumber(
        firstValue(input.usableCapacity, input.planningCapacity),
        seatingCapacity <= 7 ? Math.max(0, seatingCapacity - 1) : seatingCapacity <= 18 ? Math.max(0, seatingCapacity - 2) : Math.max(0, seatingCapacity - 3)
    );
    const inferredOverflow = seatingCapacity <= 7 ? seatingCapacity + 3 : seatingCapacity <= 18 ? seatingCapacity + 5 : seatingCapacity + 5;
    const overflowCapacity = toNumber(firstValue(input.overflowCapacity, input.maxCapacity), inferredOverflow);
    const overflowAllowed = input.overflowAllowed !== undefined ? Boolean(input.overflowAllowed) : overflowCapacity > seatingCapacity;

    return {
        usableCapacity: Math.max(0, usableCapacity),
        seatingCapacity: Math.max(0, seatingCapacity),
        overflowCapacity: Math.max(0, overflowCapacity),
        overflowAllowed,
        overflowApprovalRequired: input.overflowApprovalRequired !== false,
    };
}

export function decideCapacityMode(workerCount = 0, capacity = {}) {
    const count = toNumber(workerCount, 0);
    const usable = toNumber(capacity.usableCapacity, 0);
    const seating = toNumber(capacity.seatingCapacity, 0);
    const overflow = toNumber(capacity.overflowCapacity, 0);

    if (!count) return { capacityMode: "UNKNOWN", overflowWorkers: 0, splitReason: "NO_WORKERS" };
    if (usable && count <= usable) return { capacityMode: "NORMAL", overflowWorkers: 0, splitReason: "" };
    if (seating && count <= seating) return { capacityMode: "FULL_SEAT", overflowWorkers: 0, splitReason: "" };
    if (capacity.overflowAllowed && overflow && count <= overflow) {
        return { capacityMode: "OVERFLOW", overflowWorkers: Math.max(0, count - seating), splitReason: "" };
    }
    return {
        capacityMode: "SPLIT_REQUIRED",
        overflowWorkers: Math.max(0, count - seating),
        splitReason: `Worker count ${count} is above vehicle overflow capacity ${overflow || seating || usable || 0}.`,
    };
}

function normalizeDriver(driver = {}) {
    return {
        staffId: asObjectId(firstValue(driver.staffId, driver._id, driver.id)),
        name: cleanText(firstValue(driver.name, driver.fullName)),
        mobile: cleanText(firstValue(driver.mobile, driver.phone, driver.phoneNumber)),
        role: cleanText(firstValue(driver.role, "TRANSPORT_DRIVER")) || "TRANSPORT_DRIVER",
    };
}

function normalizeVehiclePayload(input = {}, station = null) {
    const seating = toNumber(firstValue(input.seatingCapacity, input.capacity, input.seats, input.seatCount), 0);
    const capacity = normalizeVehicleCapacity(input);
    const vehicleType = normalizeVehicleType(firstValue(input.vehicleType, input.type), seating || capacity.seatingCapacity);
    const defaultDriver = normalizeDriver({
        staffId: firstValue(input.defaultDriverStaffId, input.driverStaffId, input.defaultDriver?.staffId),
        name: firstValue(input.defaultDriverName, input.driverName, input.defaultDriver?.name),
        mobile: firstValue(input.defaultDriverMobile, input.driverMobile, input.defaultDriver?.mobile),
        role: firstValue(input.defaultDriverRole, input.defaultDriver?.role, "TRANSPORT_DRIVER"),
    });
    const currentDriver = normalizeDriver({
        staffId: firstValue(input.currentDriverStaffId, input.currentDriver?.staffId, defaultDriver.staffId),
        name: firstValue(input.currentDriverName, input.currentDriver?.name, defaultDriver.name),
        mobile: firstValue(input.currentDriverMobile, input.currentDriver?.mobile, defaultDriver.mobile),
        role: firstValue(input.currentDriverRole, input.currentDriver?.role, defaultDriver.role),
    });

    return {
        vehicleNumber: cleanUpper(firstValue(input.vehicleNumber, input.registrationNumber, input.plateNumber, input.number)),
        vehicleType,
        label: cleanText(input.label),
        stationId: asObjectId(firstValue(input.stationId, station?._id)),
        stationKey: cleanUpper(firstValue(input.stationKey, station?.stationKey), "UNASSIGNED"),
        stationName: cleanText(firstValue(input.stationName, station?.name)),
        capacity,
        defaultDriver,
        currentDriver,
        status: cleanUpper(input.status, "AVAILABLE") || "AVAILABLE",
        routeSuitability: {
            allowMultiSiteDrop: input.routeSuitability?.allowMultiSiteDrop !== false,
            maxStopsPerTrip: toNumber(input.routeSuitability?.maxStopsPerTrip, 5),
            maxRouteKm: toNumber(input.routeSuitability?.maxRouteKm, 35),
            preferredBatchKeys: Array.isArray(input.routeSuitability?.preferredBatchKeys) ? input.routeSuitability.preferredBatchKeys.map((v) => cleanUpper(v)).filter(Boolean) : [],
            routeTags: Array.isArray(input.routeTags)
                ? input.routeTags.map((v) => cleanUpper(v)).filter(Boolean)
                : Array.isArray(input.routeSuitability?.routeTags)
                    ? input.routeSuitability.routeTags.map((v) => cleanUpper(v)).filter(Boolean)
                    : [],
        },
        ownership: {
            ownerType: cleanUpper(input.ownership?.ownerType || input.ownerType || "UNKNOWN") || "UNKNOWN",
            vendorName: cleanText(input.ownership?.vendorName || input.vendorName),
            vendorMobile: cleanText(input.ownership?.vendorMobile || input.vendorMobile),
        },
        notes: cleanText(input.notes),
        isActive: input.isActive !== false,
    };
}

export function toVehicleAssignmentSnapshot(vehicle = {}, workerCount = 0, assignmentSource = "OPS14_FLEET") {
    const capacity = vehicle.capacity || normalizeVehicleCapacity(vehicle);
    const decision = decideCapacityMode(workerCount, capacity);
    return {
        vehicleId: vehicle._id || vehicle.vehicleId || null,
        vehicleNumber: cleanUpper(vehicle.vehicleNumber),
        vehicleType: cleanText(vehicle.vehicleType),
        capacity: capacity.seatingCapacity || vehicle.capacity || 0,
        usableCapacity: capacity.usableCapacity || 0,
        seatingCapacity: capacity.seatingCapacity || 0,
        overflowCapacity: capacity.overflowCapacity || 0,
        overflowAllowed: capacity.overflowAllowed || false,
        capacityMode: decision.capacityMode,
        assignedWorkerCount: toNumber(workerCount, 0),
        overflowWorkers: decision.overflowWorkers || 0,
        driverStaffId: vehicle.currentDriver?.staffId || vehicle.defaultDriver?.staffId || vehicle.driverStaffId || null,
        driverName: cleanText(vehicle.currentDriver?.name || vehicle.defaultDriver?.name || vehicle.driverName),
        driverMobile: cleanText(vehicle.currentDriver?.mobile || vehicle.defaultDriver?.mobile || vehicle.driverMobile),
        assignmentSource,
    };
}

export async function upsertTransportVehicle(payload = {}) {
    const normalized = normalizeVehiclePayload(payload);
    if (!normalized.vehicleNumber) {
        const err = new Error("vehicleNumber is required.");
        err.statusCode = 400;
        throw err;
    }

    const vehicle = await TransportVehicle.findOneAndUpdate(
        { vehicleNumber: normalized.vehicleNumber, isActive: true },
        { $set: normalized },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return { success: true, vehicle };
}

export async function listTransportVehicles({ stationId, stationKey, status, includeInactive = false } = {}) {
    const query = {};
    const stationObjectId = asObjectId(stationId);
    if (stationObjectId) query.stationId = stationObjectId;
    if (stationKey) query.stationKey = cleanUpper(stationKey);
    if (status) query.status = cleanUpper(status);
    if (!includeInactive) query.isActive = true;

    const vehicles = await TransportVehicle.find(query).sort({ stationKey: 1, "capacity.seatingCapacity": 1, vehicleNumber: 1 }).lean();
    return { success: true, count: vehicles.length, vehicles };
}

export async function syncTransportVehiclesFromStations({ stationId, stationKey, source = "manual" } = {}) {
    const query = { isActive: true };
    const stationObjectId = asObjectId(stationId);
    if (stationObjectId) query._id = stationObjectId;
    if (stationKey) query.stationKey = cleanUpper(stationKey);

    const stations = await WarkrStation.find(query).lean();
    let upserted = 0;
    const vehicles = [];

    for (const station of stations) {
        const stationDrivers = Array.isArray(station.drivers) ? station.drivers.filter((d) => d?.isActive !== false) : [];
        const primaryDriver = stationDrivers.find((d) => d.isPrimary) || stationDrivers[0] || {};
        const stationVehicles = Array.isArray(station.vehicles) ? station.vehicles.filter((v) => v?.isActive !== false) : [];

        for (const legacyVehicle of stationVehicles) {
            const payload = normalizeVehiclePayload(
                {
                    ...legacyVehicle,
                    stationId: station._id,
                    stationKey: station.stationKey,
                    stationName: station.name,
                    defaultDriverStaffId: firstValue(legacyVehicle.driverStaffId, primaryDriver.staffId),
                    defaultDriverName: firstValue(legacyVehicle.driverName, primaryDriver.name),
                    defaultDriverMobile: firstValue(legacyVehicle.driverMobile, primaryDriver.mobile),
                    routeTags: [station.stationKey, ...(station.serviceAreas || [])],
                    notes: `Synced from warkr-stations.vehicles by ${source}`,
                },
                station
            );

            if (!payload.vehicleNumber) continue;
            const vehicle = await TransportVehicle.findOneAndUpdate(
                { vehicleNumber: payload.vehicleNumber, isActive: true },
                { $set: payload },
                { upsert: true, new: true, setDefaultsOnInsert: true }
            );
            upserted += 1;
            vehicles.push(vehicle);
        }
    }

    return {
        success: true,
        source,
        checkedStations: stations.length,
        upserted,
        vehicles,
    };
}

function objectIdKey(value) {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (value._id) return String(value._id);
    return String(value);
}

function driverObjectIdKey(vehicle = {}) {
    return objectIdKey(vehicle.currentDriver?.staffId || vehicle.defaultDriver?.staffId || vehicle.driverStaffId);
}

function modeWeight(mode = "") {
    return { NORMAL: 1, FULL_SEAT: 2, OVERFLOW: 3, SPLIT_REQUIRED: 99, UNKNOWN: 100 }[cleanUpper(mode)] || 100;
}

export function maxVehicleCapacity(vehicle = {}) {
    const capacity = vehicle.capacity || normalizeVehicleCapacity(vehicle);
    if (capacity.overflowAllowed && toNumber(capacity.overflowCapacity, 0) > 0) return toNumber(capacity.overflowCapacity, 0);
    if (toNumber(capacity.seatingCapacity, 0) > 0) return toNumber(capacity.seatingCapacity, 0);
    return toNumber(capacity.usableCapacity, 0);
}

async function loadAvailableVehicles({ stationId, stationKey, excludeVehicleIds = [], excludeDriverStaffIds = [] } = {}) {
    const query = { isActive: true, status: { $in: ["AVAILABLE", "ASSIGNED"] } };
    const stationObjectId = asObjectId(stationId);
    if (stationObjectId) query.stationId = stationObjectId;
    if (stationKey) query.stationKey = cleanUpper(stationKey);

    let vehicles = await TransportVehicle.find(query).sort({ "capacity.usableCapacity": 1, "capacity.seatingCapacity": 1, vehicleNumber: 1 }).lean();
    if (!vehicles.length && (stationObjectId || stationKey)) {
        await syncTransportVehiclesFromStations({ stationId, stationKey, source: "auto-pick-fallback" });
        vehicles = await TransportVehicle.find(query).sort({ "capacity.usableCapacity": 1, "capacity.seatingCapacity": 1, vehicleNumber: 1 }).lean();
    }

    const excludedVehicles = new Set((excludeVehicleIds || []).map(objectIdKey).filter(Boolean));
    const excludedDrivers = new Set((excludeDriverStaffIds || []).map(objectIdKey).filter(Boolean));
    return vehicles.filter((vehicle) => {
        if (excludedVehicles.has(String(vehicle._id))) return false;
        const driverKey = driverObjectIdKey(vehicle);
        if (driverKey && excludedDrivers.has(driverKey)) return false;
        return true;
    });
}

export async function listAvailableTransportVehicleCandidates({ stationId, stationKey, batchKey = "MORNING", excludeVehicleIds = [], excludeDriverStaffIds = [] } = {}) {
    const vehicles = await loadAvailableVehicles({ stationId, stationKey, excludeVehicleIds, excludeDriverStaffIds });
    const candidates = vehicles
        .map((vehicle) => {
            const batchTags = vehicle.routeSuitability?.preferredBatchKeys || [];
            const batchPenalty = batchTags.length && !batchTags.includes(cleanUpper(batchKey)) ? 20 : 0;
            const maxCapacity = maxVehicleCapacity(vehicle);
            return {
                vehicle,
                maxCapacity,
                batchPenalty,
                score: toNumber(vehicle.capacity?.seatingCapacity, 0) + batchPenalty,
            };
        })
        .sort((a, b) => a.score - b.score || a.maxCapacity - b.maxCapacity);

    return { success: true, count: candidates.length, candidates };
}

export async function pickBestTransportVehicle({ stationId, stationKey, workerCount = 0, batchKey = "MORNING", excludeVehicleIds = [], excludeDriverStaffIds = [] } = {}) {
    const vehicles = await loadAvailableVehicles({ stationId, stationKey, excludeVehicleIds, excludeDriverStaffIds });
    const count = toNumber(workerCount, 0);
    const scored = vehicles
        .map((vehicle) => {
            const decision = decideCapacityMode(count, vehicle.capacity || {});
            const batchTags = vehicle.routeSuitability?.preferredBatchKeys || [];
            const batchPenalty = batchTags.length && !batchTags.includes(cleanUpper(batchKey)) ? 20 : 0;
            return {
                vehicle,
                decision,
                score: modeWeight(decision.capacityMode) * 1000 + toNumber(vehicle.capacity?.seatingCapacity, 0) + batchPenalty,
            };
        })
        .filter((item) => item.decision.capacityMode !== "SPLIT_REQUIRED")
        .sort((a, b) => a.score - b.score || toNumber(a.vehicle.capacity?.overflowCapacity, 0) - toNumber(b.vehicle.capacity?.overflowCapacity, 0));

    const best = scored[0] || null;
    return {
        success: true,
        vehicle: best?.vehicle || null,
        capacityDecision: best?.decision || null,
        assignmentSnapshot: best?.vehicle ? toVehicleAssignmentSnapshot(best.vehicle, count, "OPS14_FLEET_PICKER") : null,
        checked: vehicles.length,
        excludedVehicleCount: (excludeVehicleIds || []).length,
        excludedDriverCount: (excludeDriverStaffIds || []).length,
    };
}

export async function markTransportVehicleRouteAssignment({
    vehicleId,
    routePlanId,
    routeCode = "",
    batchKey = "",
    executionDateKey = "",
    busyFrom = null,
    busyUntil = null,
    source = "OPS14E_ROUTE_ASSIGNMENT",
} = {}) {
    const vehicleObjectId = asObjectId(vehicleId);
    if (!vehicleObjectId) return { success: false, skipped: true, reason: "vehicleId is required" };

    const update = {
        $set: {
            status: "ASSIGNED",
            "availability.routePlanId": asObjectId(routePlanId),
            "availability.assignedAt": new Date(),
            "availability.busyFrom": busyFrom ? new Date(busyFrom) : null,
            "availability.busyUntil": busyUntil ? new Date(busyUntil) : null,
            "availability.batchKey": cleanUpper(batchKey),
            "availability.executionDateKey": cleanText(executionDateKey),
            "availability.routeCode": cleanUpper(routeCode),
            "availability.source": cleanText(source),
        },
    };

    await TransportVehicle.updateOne({ _id: vehicleObjectId, isActive: true }, update);
    return { success: true };
}
