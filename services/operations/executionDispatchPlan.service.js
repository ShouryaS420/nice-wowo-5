import mongoose from "mongoose";
import ExecutionStationGroup from "../../models/operations/ExecutionStationGroup.js";
import ExecutionDispatchPlan from "../../models/operations/ExecutionDispatchPlan.js";
import OperationExecutionPlan from "../../models/operations/OperationExecutionPlan.js";
import WarkrStation from "../../models/station/WarkrStation.js";
import Staff from "../../models/Staff.js";
import { createLabourReadinessTasksForExecutionPlan } from "./labourReadinessTask.service.js";
import { pickBestTransportVehicle } from "./transportFleet.service.js";

const EARTH_RADIUS_M = 6371000;
const DEFAULT_WALKING_THRESHOLD_M = 800;
const DEFAULT_WALKING_THRESHOLD_MIN = 10;
const DEFAULT_TARGET_ARRIVAL_BUFFER_MIN = 15;
const DEFAULT_READY_BUFFER_MIN = 15;
const DEFAULT_BOARDING_BUFFER_MIN = 10;
const WALKING_SPEED_M_PER_MIN = 75; // ~4.5 km/h
const TRANSPORT_SPEED_M_PER_MIN = 280; // ~16.8 km/h conservative city estimate
const PHASE_1_ROUTE_FACTOR = 1.25;

function asObjectId(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function cleanText(value) {
    return String(value || "").trim();
}

function toNumber(value, fallback = null) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function firstValue(...values) {
    for (const value of values) {
        if (value !== undefined && value !== null && value !== "") return value;
    }
    return null;
}

function getNested(source = {}, paths = []) {
    for (const path of paths) {
        const value = String(path)
            .split(".")
            .reduce((acc, key) => (acc && acc[key] !== undefined ? acc[key] : undefined), source);
        if (value !== undefined && value !== null && value !== "") return value;
    }
    return null;
}

function isValidCoordinate(lat, lng) {
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return false;
    if (Math.abs(latitude) < 0.000001 && Math.abs(longitude) < 0.000001) return false;
    return true;
}

function toRad(deg) {
    return (deg * Math.PI) / 180;
}

function haversineMeters(aLat, aLng, bLat, bLng) {
    const dLat = toRad(bLat - aLat);
    const dLng = toRad(bLng - aLng);
    const lat1 = toRad(aLat);
    const lat2 = toRad(bLat);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeLocationSnapshot(primary = {}, fallback = {}, fallbackName = "") {
    const latitude = toNumber(firstValue(
        primary.latitude,
        primary.lat,
        getNested(primary, ["location.latitude", "location.lat", "gps.latitude", "geo.latitude", "coordinates.latitude"]),
        Array.isArray(primary.coordinates) ? primary.coordinates[1] : null,
        fallback.latitude,
        fallback.lat,
        getNested(fallback, ["location.latitude", "location.lat", "gps.latitude", "geo.latitude", "coordinates.latitude"]),
        Array.isArray(fallback.coordinates) ? fallback.coordinates[1] : null
    ));

    const longitude = toNumber(firstValue(
        primary.longitude,
        primary.lng,
        primary.long,
        getNested(primary, ["location.longitude", "location.lng", "gps.longitude", "geo.longitude", "coordinates.longitude"]),
        Array.isArray(primary.coordinates) ? primary.coordinates[0] : null,
        fallback.longitude,
        fallback.lng,
        fallback.long,
        getNested(fallback, ["location.longitude", "location.lng", "gps.longitude", "geo.longitude", "coordinates.longitude"]),
        Array.isArray(fallback.coordinates) ? fallback.coordinates[0] : null
    ));

    return {
        name: cleanText(firstValue(primary.name, fallback.name, fallbackName)),
        address: cleanText(firstValue(primary.address, fallback.address, getNested(primary, ["location.address"]), getNested(fallback, ["location.address"]))),
        area: cleanText(firstValue(primary.area, fallback.area, getNested(primary, ["location.area"]), getNested(fallback, ["location.area"]))),
        city: cleanText(firstValue(primary.city, fallback.city, getNested(primary, ["location.city"]), getNested(fallback, ["location.city"]))),
        latitude,
        longitude,
        radiusMeters: toNumber(firstValue(primary.radiusMeters, primary.radiusM, fallback.radiusMeters, fallback.radiusM), 100) || 100,
    };
}

function subtractMinutes(date, minutes) {
    if (!date) return null;
    const mins = Number(minutes || 0);
    if (!Number.isFinite(mins)) return new Date(date);
    return new Date(new Date(date).getTime() - mins * 60 * 1000);
}

function isActiveItem(item = {}) {
    const status = String(item.status || "ACTIVE").toUpperCase();
    return item?.isActive !== false && !["INACTIVE", "DISABLED", "MAINTENANCE", "CANCELLED"].includes(status);
}

function normalizeDriverSnapshot(driver = {}) {
    return {
        staffId: driver.staffId || driver._id || null,
        name: cleanText(firstValue(driver.name, driver.fullName)),
        mobile: cleanText(firstValue(driver.mobile, driver.phone, driver.phoneNumber)),
        role: cleanText(firstValue(driver.role, "TRANSPORT_DRIVER")),
        isPrimary: Boolean(driver.isPrimary),
    };
}

function getStationDrivers(station = {}) {
    return [
        ...(Array.isArray(station?.drivers) ? station.drivers : []),
        ...(Array.isArray(station?.transportDrivers) ? station.transportDrivers : []),
        ...(Array.isArray(station?.driverPool) ? station.driverPool : []),
    ]
        .filter(isActiveItem)
        .map(normalizeDriverSnapshot)
        .filter((driver) => driver.staffId || driver.name || driver.mobile);
}

function getFirstActiveDriver(station = {}) {
    const drivers = getStationDrivers(station);
    return drivers.find((driver) => driver.isPrimary) || drivers[0] || null;
}

async function getFallbackTransportDriver() {
    const staff = await Staff.findOne({ role: "TRANSPORT_DRIVER", isActive: true })
        .sort({ "operationProfile.assignmentStatus": 1, updatedAt: 1 })
        .select("_id name mobile role")
        .lean()
        .catch(() => null);

    return staff ? normalizeDriverSnapshot(staff) : null;
}

function getStationVehicles(station = {}) {
    return [
        ...(Array.isArray(station?.vehicles) ? station.vehicles : []),
        ...(Array.isArray(station?.transportVehicles) ? station.transportVehicles : []),
        ...(Array.isArray(station?.buses) ? station.buses : []),
    ].filter(isActiveItem);
}

function normalizeVehicleSnapshot(vehicle = {}, stationDriver = null) {
    const driver = stationDriver || {};
    return {
        vehicleId: vehicle.vehicleId || vehicle._id || null,
        vehicleNumber: cleanText(firstValue(vehicle.vehicleNumber, vehicle.registrationNumber, vehicle.plateNumber, vehicle.number)),
        vehicleType: cleanText(firstValue(vehicle.vehicleType, vehicle.type, "BUS")),
        capacity: toNumber(firstValue(vehicle.capacity, vehicle.seatingCapacity, vehicle.seats, vehicle.seatCount), 0) || 0,
        usableCapacity: toNumber(firstValue(vehicle.usableCapacity, vehicle.capacity?.usableCapacity), 0) || 0,
        seatingCapacity: toNumber(firstValue(vehicle.seatingCapacity, vehicle.capacity?.seatingCapacity, vehicle.capacity, vehicle.seats, vehicle.seatCount), 0) || 0,
        overflowCapacity: toNumber(firstValue(vehicle.overflowCapacity, vehicle.capacity?.overflowCapacity), 0) || 0,
        overflowAllowed: Boolean(firstValue(vehicle.overflowAllowed, vehicle.capacity?.overflowAllowed, false)),
        capacityMode: cleanText(firstValue(vehicle.capacityMode, "UNKNOWN")) || "UNKNOWN",
        assignedWorkerCount: toNumber(firstValue(vehicle.assignedWorkerCount), 0) || 0,
        overflowWorkers: toNumber(firstValue(vehicle.overflowWorkers), 0) || 0,
        assignmentSource: cleanText(firstValue(vehicle.assignmentSource, "OPS13_LEGACY_STATION_VEHICLE")),
        driverStaffId: vehicle.driverStaffId || driver.staffId || null,
        driverName: cleanText(firstValue(vehicle.driverName, driver.name)),
        driverMobile: cleanText(firstValue(vehicle.driverMobile, driver.mobile)),
    };
}

function buildAutoStationShuttle(station = {}, workerCount = 0, driver = null) {
    const stationKey = cleanText(station?.stationKey || station?.key || "WARKR").toUpperCase() || "WARKR";
    return {
        vehicleId: null,
        vehicleNumber: `${stationKey}-SHUTTLE-01`,
        vehicleType: "BUS",
        capacity: Math.max(Number(workerCount || 0), 20),
        driverStaffId: driver?.staffId || null,
        driverName: cleanText(driver?.name),
        driverMobile: cleanText(driver?.mobile),
    };
}

async function resolveTransportAssignment(station = {}, workerCount = 0) {
    // OPS-14A: prefer the new transport-vehicles fleet master.
    // If the fleet master has not been created yet, pickBestTransportVehicle() can sync
    // from legacy warkr-stations.vehicles[] and still return a normalized snapshot.
    const fleetPick = await pickBestTransportVehicle({
        stationId: station?._id,
        stationKey: station?.stationKey,
        workerCount,
        batchKey: "MORNING",
    }).catch(() => null);

    if (fleetPick?.assignmentSnapshot?.vehicleNumber) {
        return fleetPick.assignmentSnapshot;
    }

    const stationDriver = getFirstActiveDriver(station) || await getFallbackTransportDriver();
    const activeVehicles = getStationVehicles(station);
    const suitable =
        activeVehicles.find((item) => Number(firstValue(item.seatingCapacity, item.capacity, item.seats, item.seatCount, 0)) >= Number(workerCount || 0)) ||
        activeVehicles[0] ||
        null;

    if (suitable) return normalizeVehicleSnapshot(suitable, stationDriver);

    // Keep execution moving even if vehicle master is not configured yet.
    // A real station driver is still required for Driver App visibility.
    if (stationDriver) return buildAutoStationShuttle(station, workerCount, stationDriver);

    return {};
}

async function loadStationForGroup(group) {
    if (!group?.stationId || group.stationKey === "UNASSIGNED") return null;
    return WarkrStation.findById(group.stationId).lean();
}

function decideDispatch({ group, station }) {
    const stationSnapshot = normalizeLocationSnapshot(
        group.stationSnapshot || {},
        { ...(station?.location || {}), name: station?.name || group.stationName },
        group.stationName || station?.name || "Worker Station"
    );
    const siteSnapshot = normalizeLocationSnapshot(group.siteSnapshot || {}, {}, "Client Site");
    const warnings = [];

    if (!group.stationId || group.stationKey === "UNASSIGNED") {
        warnings.push("Worker station is not assigned for this group.");
    }
    if (!isValidCoordinate(stationSnapshot.latitude, stationSnapshot.longitude)) {
        warnings.push("Worker station GPS is missing or invalid.");
    }
    if (!isValidCoordinate(siteSnapshot.latitude, siteSnapshot.longitude)) {
        warnings.push("Client site GPS is missing or invalid.");
    }
    if (!group.assignedLabourIncharge?.staffId) {
        warnings.push("No labour incharge assigned to this station group.");
    }
    if (!group.assignedStationManager?.staffId) {
        warnings.push("No station manager assigned to this station group.");
    }

    if (warnings.length) {
        return {
            dispatchMode: "ATTENTION_REQUIRED",
            transportRequired: false,
            status: "ATTENTION_REQUIRED",
            stationSnapshot,
            siteSnapshot,
            warnings,
            distanceMeters: null,
            estimatedRouteMeters: null,
            walkingMinutes: null,
            transportMinutes: null,
            estimatedMinutes: null,
            decisionReason: warnings.join(" "),
        };
    }

    const straightLineMeters = Math.round(
        haversineMeters(
            stationSnapshot.latitude,
            stationSnapshot.longitude,
            siteSnapshot.latitude,
            siteSnapshot.longitude
        )
    );
    const estimatedRouteMeters = Math.round(straightLineMeters * PHASE_1_ROUTE_FACTOR);
    const walkingMinutes = Math.max(1, Math.ceil(estimatedRouteMeters / WALKING_SPEED_M_PER_MIN));
    const transportMinutes = Math.max(5, Math.ceil(estimatedRouteMeters / TRANSPORT_SPEED_M_PER_MIN));

    const canWalk =
        straightLineMeters <= DEFAULT_WALKING_THRESHOLD_M ||
        walkingMinutes <= DEFAULT_WALKING_THRESHOLD_MIN;

    if (canWalk) {
        return {
            dispatchMode: "WALKING",
            transportRequired: false,
            status: "WALKING_READY",
            stationSnapshot,
            siteSnapshot,
            warnings,
            distanceMeters: straightLineMeters,
            estimatedRouteMeters,
            walkingMinutes,
            transportMinutes,
            estimatedMinutes: walkingMinutes,
            decisionReason: `Station is near the site (${straightLineMeters}m / ~${walkingMinutes} min walk). Walking dispatch is enough.`,
        };
    }

    return {
        dispatchMode: "TRANSPORT",
        transportRequired: true,
        status: "TRANSPORT_REQUIRED",
        stationSnapshot,
        siteSnapshot,
        warnings,
        distanceMeters: straightLineMeters,
        estimatedRouteMeters,
        walkingMinutes,
        transportMinutes,
        estimatedMinutes: transportMinutes,
        decisionReason: `Station is far from the site (${straightLineMeters}m / ~${walkingMinutes} min walk). Transport is required.`,
    };
}

function buildSchedule({ group, decision }) {
    const shiftStartAt = group.shiftStartAt || group.targetReportAt || null;
    const shiftEndAt = group.shiftEndAt || null;
    const targetArrivalAt = shiftStartAt ? subtractMinutes(shiftStartAt, DEFAULT_TARGET_ARRIVAL_BUFFER_MIN) : null;
    const targetLeaveAt =
        targetArrivalAt && decision.estimatedMinutes
            ? subtractMinutes(targetArrivalAt, decision.estimatedMinutes)
            : null;
    const targetReadyAt = targetLeaveAt ? subtractMinutes(targetLeaveAt, DEFAULT_READY_BUFFER_MIN) : null;

    const targetPickupAt =
        decision.dispatchMode === "TRANSPORT" && targetArrivalAt && decision.estimatedMinutes
            ? subtractMinutes(targetArrivalAt, decision.estimatedMinutes + DEFAULT_BOARDING_BUFFER_MIN)
            : null;

    return {
        shiftStartAt,
        shiftEndAt,
        targetArrivalAt,
        targetReadyAt,
        targetLeaveAt,
        targetPickupAt,
        targetDropAt: targetArrivalAt,
    };
}

async function upsertDispatchPlanForGroup({ group, executionPlanId = null, source = "manual" }) {
    const station = await loadStationForGroup(group);
    const decision = decideDispatch({ group, station });
    const schedule = buildSchedule({ group, decision });
    const workerCount = Number(group.summary?.totalWorkers || group.groupedWorkers?.length || 0);
    const assignedVehicle = decision.dispatchMode === "TRANSPORT" ? await resolveTransportAssignment(station, workerCount) : {};
    const now = new Date();

    const warnings = [...decision.warnings];
    if (decision.dispatchMode === "TRANSPORT" && !assignedVehicle.vehicleNumber) {
        warnings.push("Transport is required but no active vehicle/bus is configured for this station.");
    }
    if (decision.dispatchMode === "TRANSPORT" && !assignedVehicle.driverStaffId) {
        warnings.push("Transport is required but no active driver is configured for this station.");
    }

    const planStatus =
        warnings.length > decision.warnings.length
            ? "ATTENTION_REQUIRED"
            : decision.status;

    const dispatchPlan = await ExecutionDispatchPlan.findOneAndUpdate(
        {
            stationGroupId: group._id,
            isActive: true,
        },
        {
            $set: {
                executionPlanId: executionPlanId || null,
                stationGroupId: group._id,
                workOrderId: group.workOrderId,
                poolId: group.poolId || null,
                stationId: group.stationId || null,
                stationKey: group.stationKey || "UNASSIGNED",
                stationName: group.stationName || "Unassigned station",
                stationSnapshot: decision.stationSnapshot,
                siteSnapshot: decision.siteSnapshot,
                workerCount,
                dispatchMode: decision.dispatchMode,
                transportRequired: decision.transportRequired,
                distance: {
                    straightLineMeters: decision.distanceMeters,
                    estimatedRouteMeters: decision.estimatedRouteMeters,
                    method: "HAVERSINE_PHASE_1",
                },
                travelEstimate: {
                    estimatedMinutes: decision.estimatedMinutes,
                    walkingMinutes: decision.walkingMinutes,
                    transportMinutes: decision.transportMinutes,
                    bufferMinutes: DEFAULT_TARGET_ARRIVAL_BUFFER_MIN,
                    boardingBufferMinutes: DEFAULT_BOARDING_BUFFER_MIN,
                },
                schedule,
                assignedVehicle,
                status: planStatus,
                "meta.source": `OPS4_DISPATCH_PLAN:${source}`,
                "meta.decisionReason": decision.decisionReason,
                "meta.warnings": [...new Set(warnings)],
                "meta.lastCalculatedAt": now,
                isActive: true,
            },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    await ExecutionStationGroup.updateOne(
        { _id: group._id },
        {
            $set: {
                status: planStatus === "ATTENTION_REQUIRED" ? "ATTENTION_REQUIRED" : "DISPATCH_PLAN_READY",
                dispatchPlan: {
                    dispatchPlanId: dispatchPlan._id,
                    mode: dispatchPlan.dispatchMode,
                    distanceMeters: dispatchPlan.distance?.straightLineMeters ?? null,
                    estimatedTravelMinutes: dispatchPlan.travelEstimate?.estimatedMinutes ?? null,
                    targetLeaveAt: dispatchPlan.schedule?.targetLeaveAt || null,
                    targetPickupAt: dispatchPlan.schedule?.targetPickupAt || null,
                    targetArrivalAt: dispatchPlan.schedule?.targetArrivalAt || null,
                },
            },
        }
    );

    return dispatchPlan;
}

export async function buildExecutionDispatchPlans({ workOrderId, poolId = null, executionPlanId = null, persist = true, source = "manual" } = {}) {
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);

    if (!workOrderObjectId) {
        const err = new Error("workOrderId is required for dispatch planning.");
        err.statusCode = 400;
        throw err;
    }

    const query = {
        workOrderId: workOrderObjectId,
        isActive: true,
        status: { $in: ["GROUPED", "READY_FOR_DISPATCH_PLAN", "DISPATCH_PLAN_READY", "ATTENTION_REQUIRED"] },
    };
    if (poolObjectId) query.poolId = poolObjectId;

    const groups = await ExecutionStationGroup.find(query).sort({ stationName: 1 }).lean();

    const summary = {
        checked: groups.length,
        planCount: 0,
        walkingCount: 0,
        transportCount: 0,
        attentionRequiredCount: 0,
        warnings: [],
    };

    const plans = [];

    for (const group of groups) {
        const plan = persist
            ? await upsertDispatchPlanForGroup({ group, executionPlanId, source })
            : await (async () => {
                const station = await loadStationForGroup(group);
                const decision = decideDispatch({ group, station });
                const schedule = buildSchedule({ group, decision });
                return {
                    stationGroupId: group._id,
                    workOrderId: group.workOrderId,
                    poolId: group.poolId,
                    stationId: group.stationId,
                    stationKey: group.stationKey,
                    stationName: group.stationName,
                    stationSnapshot: decision.stationSnapshot,
                    siteSnapshot: decision.siteSnapshot,
                    workerCount,
                    dispatchMode: decision.dispatchMode,
                    transportRequired: decision.transportRequired,
                    distance: {
                        straightLineMeters: decision.distanceMeters,
                        estimatedRouteMeters: decision.estimatedRouteMeters,
                        method: "HAVERSINE_PHASE_1",
                    },
                    travelEstimate: {
                        estimatedMinutes: decision.estimatedMinutes,
                        walkingMinutes: decision.walkingMinutes,
                        transportMinutes: decision.transportMinutes,
                        bufferMinutes: DEFAULT_TARGET_ARRIVAL_BUFFER_MIN,
                        boardingBufferMinutes: DEFAULT_BOARDING_BUFFER_MIN,
                    },
                    schedule,
                    status: decision.status,
                    meta: {
                        decisionReason: decision.decisionReason,
                        warnings: decision.warnings,
                    },
                };
            })();

        plans.push(plan);
        summary.planCount += 1;
        if (plan.dispatchMode === "WALKING") summary.walkingCount += 1;
        if (plan.dispatchMode === "TRANSPORT") summary.transportCount += 1;
        if (plan.dispatchMode === "ATTENTION_REQUIRED" || plan.status === "ATTENTION_REQUIRED") summary.attentionRequiredCount += 1;
        summary.warnings.push(...(plan.meta?.warnings || []));
    }

    summary.warnings = [...new Set(summary.warnings.filter(Boolean))];

    return {
        success: true,
        count: plans.length,
        summary,
        plans,
    };
}

export async function createDispatchPlansForExecutionPlan({ planId, source = "execution-plan" } = {}) {
    const plan = await OperationExecutionPlan.findById(planId);
    if (!plan || !plan.isActive) {
        return { success: false, ready: false, reason: "Execution plan not found" };
    }

    const result = await buildExecutionDispatchPlans({
        workOrderId: plan.workOrderId,
        poolId: plan.poolId,
        executionPlanId: plan._id,
        persist: true,
        source,
    });

    plan.dispatchPlanning = {
        planCount: Number(result.summary?.planCount || 0),
        walkingCount: Number(result.summary?.walkingCount || 0),
        transportCount: Number(result.summary?.transportCount || 0),
        attentionRequiredCount: Number(result.summary?.attentionRequiredCount || 0),
        warnings: result.summary?.warnings || [],
        plannedAt: new Date(),
    };
    plan.status = result.summary?.attentionRequiredCount > 0 ? "ATTENTION_REQUIRED" : "LABOUR_READINESS_PENDING";
    plan.nextRetryAt = null;
    plan.meta.lastError = "";
    await plan.save();

    let routePlanning = null;
    let labourReadiness = null;
    if (plan.status !== "ATTENTION_REQUIRED") {
        const { createTransportRoutePlansForExecutionPlan } = await import("./transportRoutePlan.service.js");
        routePlanning = await createTransportRoutePlansForExecutionPlan({
            planId: plan._id,
            source: `dispatch-planning:${source}`,
            includeAssigned: true,
        });

        const freshPlan = await OperationExecutionPlan.findById(plan._id);
        if (freshPlan?.status !== "ATTENTION_REQUIRED") {
            labourReadiness = await createLabourReadinessTasksForExecutionPlan({
                planId: plan._id,
                source: `dispatch-planning:${source}`,
            });
        }
    }

    return {
        success: true,
        ready: labourReadiness ? labourReadiness.ready : routePlanning ? routePlanning.ready : result.summary?.attentionRequiredCount === 0,
        planStatus: labourReadiness?.planStatus || routePlanning?.planStatus || plan.status,
        dispatchPlans: result,
        routePlanning,
        labourReadiness,
    };
}

export async function getExecutionDispatchPlans({ workOrderId, poolId, stationId, mode, status } = {}) {
    const query = { isActive: true };
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);
    const stationObjectId = asObjectId(stationId);

    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;
    if (stationObjectId) query.stationId = stationObjectId;
    if (mode) query.dispatchMode = String(mode).toUpperCase();
    if (status) query.status = String(status).toUpperCase();

    const plans = await ExecutionDispatchPlan.find(query).sort({ createdAt: -1 }).lean();
    return {
        success: true,
        count: plans.length,
        plans,
    };
}
