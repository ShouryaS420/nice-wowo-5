import mongoose from "mongoose";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import ExecutionDispatchPlan from "../../models/operations/ExecutionDispatchPlan.js";
import ExecutionStationGroup from "../../models/operations/ExecutionStationGroup.js";
import TransportTrip from "../../models/operations/TransportTrip.js";
import TransportRoutePlan from "../../models/operations/TransportRoutePlan.js";
import WarkrStation from "../../models/station/WarkrStation.js";
import Staff from "../../models/Staff.js";
import { pickBestTransportVehicle } from "./transportFleet.service.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import {
    applyTransportTripScope,
    assertCanAccessTransportTrip,
    assertRole,
    OPS_STAFF_ROLES,
} from "./operationRbac.service.js";

function asObjectId(value) {
    if (!value) return null;
    if (!mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function cleanText(value) {
    return String(value || "").trim();
}

function calculateTripSummary(workers = []) {
    const summary = {
        totalWorkers: workers.length,
        pendingBoardingCount: 0,
        boardedCount: 0,
        inTransitCount: 0,
        droppedCount: 0,
        missingCount: 0,
    };

    for (const worker of workers) {
        if (worker.status === "PENDING_BOARDING") summary.pendingBoardingCount += 1;
        if (worker.status === "BOARDED_VEHICLE") summary.boardedCount += 1;
        if (worker.status === "IN_TRANSIT") summary.inTransitCount += 1;
        if (worker.status === "DROPPED_AT_SITE") summary.droppedCount += 1;
        if (worker.status === "MISSING") summary.missingCount += 1;
    }

    return summary;
}

function calculateTripStatus(trip) {
    const summary = calculateTripSummary(trip.workers || []);
    if (trip.status === "ATTENTION_REQUIRED" || trip.meta?.warnings?.length) return "ATTENTION_REQUIRED";
    if (trip.driverReturnedAt) return "DRIVER_RETURNED_STATION";
    if (summary.totalWorkers > 0 && summary.droppedCount === summary.totalWorkers) return "DROPPED_AT_SITE";
    if (summary.droppedCount > 0) return "PARTIAL_DROPPED";
    if (summary.inTransitCount > 0) return "IN_TRANSIT";
    if (summary.boardedCount > 0 && summary.boardedCount === summary.totalWorkers) return "READY_TO_START";
    if (summary.boardedCount > 0) return "PARTIAL_BOARDED";
    if (trip.driverReachedStationAt) return "DRIVER_REACHED_STATION";
    return "BOARDING_PENDING";
}

function calculateReadinessSummary(workers = []) {
    const summary = {
        totalWorkers: workers.length,
        pendingCount: 0,
        readyCount: 0,
        verifiedCount: 0,
        lateCount: 0,
        missingCount: 0,
        leftStationCount: 0,
        boardedCount: 0,
        inTransitCount: 0,
        droppedCount: 0,
    };

    for (const worker of workers) {
        if (worker.status === "PENDING") summary.pendingCount += 1;
        if (worker.status === "READY_AT_STATION") summary.readyCount += 1;
        if (worker.status === "VERIFIED_AT_STATION") summary.verifiedCount += 1;
        if (worker.status === "LATE") summary.lateCount += 1;
        if (worker.status === "MISSING") summary.missingCount += 1;
        if (worker.status === "LEFT_STATION") summary.leftStationCount += 1;
        if (worker.status === "BOARDED_VEHICLE") summary.boardedCount += 1;
        if (worker.status === "IN_TRANSIT") summary.inTransitCount += 1;
        if (worker.status === "DROPPED_AT_SITE") summary.droppedCount += 1;
    }

    return summary;
}

function firstValue(...values) {
    for (const value of values) {
        if (value !== undefined && value !== null && value !== "") return value;
    }
    return null;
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

function mergeDriverIntoVehicle(vehicle = {}, stationDriver = null) {
    const driver = stationDriver || {};
    return {
        vehicleId: vehicle.vehicleId || vehicle._id || null,
        vehicleNumber: cleanText(firstValue(vehicle.vehicleNumber, vehicle.registrationNumber, vehicle.plateNumber, vehicle.number)),
        vehicleType: cleanText(firstValue(vehicle.vehicleType, vehicle.type, "BUS")),
        capacity: Number(firstValue(vehicle.capacity, vehicle.seatingCapacity, vehicle.seats, vehicle.seatCount, 0)) || 0,
        usableCapacity: Number(firstValue(vehicle.usableCapacity, vehicle.capacity?.usableCapacity, 0)) || 0,
        seatingCapacity: Number(firstValue(vehicle.seatingCapacity, vehicle.capacity?.seatingCapacity, vehicle.capacity, vehicle.seats, vehicle.seatCount, 0)) || 0,
        overflowCapacity: Number(firstValue(vehicle.overflowCapacity, vehicle.capacity?.overflowCapacity, 0)) || 0,
        overflowAllowed: Boolean(firstValue(vehicle.overflowAllowed, vehicle.capacity?.overflowAllowed, false)),
        capacityMode: cleanText(firstValue(vehicle.capacityMode, "UNKNOWN")) || "UNKNOWN",
        assignedWorkerCount: Number(firstValue(vehicle.assignedWorkerCount, 0)) || 0,
        overflowWorkers: Number(firstValue(vehicle.overflowWorkers, 0)) || 0,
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

async function chooseVehicle({ station, dispatchPlan, workerCount }) {
    const stationDriver = getFirstActiveDriver(station) || await getFallbackTransportDriver();
    const assigned = dispatchPlan?.assignedVehicle || {};

    if (assigned.vehicleNumber || assigned.driverStaffId || assigned.vehicleId) {
        return mergeDriverIntoVehicle(assigned, stationDriver);
    }

    // OPS-14A: prefer the new fleet master and fall back to station legacy vehicles.
    const fleetPick = await pickBestTransportVehicle({
        stationId: station?._id,
        stationKey: station?.stationKey || dispatchPlan?.stationKey,
        workerCount,
        batchKey: dispatchPlan?.batchKey || "MORNING",
    }).catch(() => null);

    if (fleetPick?.assignmentSnapshot?.vehicleNumber) {
        return mergeDriverIntoVehicle(fleetPick.assignmentSnapshot, stationDriver);
    }

    const activeVehicles = getStationVehicles(station);
    const suitable =
        activeVehicles.find((vehicle) => Number(firstValue(vehicle.seatingCapacity, vehicle.capacity, vehicle.seats, vehicle.seatCount, 0)) >= Number(workerCount || 0)) ||
        activeVehicles[0] ||
        null;

    if (suitable) return mergeDriverIntoVehicle(suitable, stationDriver);
    if (stationDriver) return buildAutoStationShuttle(station, workerCount, stationDriver);

    return {};
}

function normalizeTripWorkerStatus(status) {
    const upper = String(status || "").toUpperCase();
    if (["BOARDED_VEHICLE", "IN_TRANSIT", "DROPPED_AT_SITE", "MISSING", "CANCELLED"].includes(upper)) return upper;
    if (upper === "DROPPED_AT_STOP") return "DROPPED_AT_SITE";
    return "PENDING_BOARDING";
}

function toTripWorker(worker = {}, context = {}) {
    return {
        workerJobId: worker.workerJobId,
        workerId: worker.workerId,
        workOrderId: worker.workOrderId || context.workOrderId || null,
        dispatchPlanId: worker.dispatchPlanId || context.dispatchPlanId || null,
        routePlanId: worker.routePlanId || context.routePlanId || null,
        stopNo: Number(worker.stopNo || context.stopNo || 1),
        workerSnapshot: worker.workerSnapshot || {},
        roleKey: cleanText(worker.roleKey),
        roleName: cleanText(worker.roleName),
        tradeKey: cleanText(worker.tradeKey),
        roomCode: cleanText(worker.roomCode),
        bedCode: cleanText(worker.bedCode),
        status: normalizeTripWorkerStatus(worker.status),
        boardedAt: worker.boardedAt || null,
        droppedAt: worker.droppedAt || null,
        note: cleanText(worker.note),
    };
}

function routePlanQuery({ workOrderId, poolId, executionPlanId, routePlanId } = {}) {
    const query = { isActive: true };
    const routeObjectId = asObjectId(routePlanId);
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);
    const executionPlanObjectId = asObjectId(executionPlanId);

    if (routeObjectId) query._id = routeObjectId;
    if (workOrderObjectId) query.workOrderIds = workOrderObjectId;
    if (poolObjectId) query.poolIds = poolObjectId;
    if (executionPlanObjectId) query.executionPlanIds = executionPlanObjectId;

    return query;
}

function taskByWorkerJobId(tasks = []) {
    const map = new Map();
    for (const task of tasks || []) {
        for (const worker of task.workers || []) {
            if (!worker.workerJobId) continue;
            map.set(String(worker.workerJobId), { task, worker });
        }
    }
    return map;
}

function routeStopToTripStop(stop = {}) {
    return {
        stopNo: Number(stop.stopNo || 1),
        dispatchPlanId: stop.dispatchPlanId || null,
        workOrderId: stop.workOrderId || null,
        siteSnapshot: stop.siteSnapshot || {},
        workerCount: Number(stop.workerCount || (stop.workers || []).length || 0),
        estimatedDropAt: stop.estimatedDropAt || stop.estimatedArrivalAt || null,
        actualReachedAt: stop.actualReachedAt || null,
        actualDroppedAt: stop.actualDroppedAt || null,
        status: stop.status === "NEXT_STOP" ? "NEXT_STOP" : "PENDING",
    };
}

function toRouteTripWorker(routeWorker = {}, stop = {}, lookup = new Map(), routePlanId = null) {
    const found = routeWorker.workerJobId ? lookup.get(String(routeWorker.workerJobId)) : null;
    const readinessWorker = found?.worker || {};
    const snapshot = readinessWorker.workerSnapshot || routeWorker.workerSnapshot || {};
    return toTripWorker(
        {
            ...readinessWorker,
            ...routeWorker,
            workerSnapshot: snapshot,
            roleKey: readinessWorker.roleKey || routeWorker.roleKey || snapshot.role || "",
            roleName: readinessWorker.roleName || routeWorker.roleName || snapshot.role || "",
            tradeKey: readinessWorker.tradeKey || routeWorker.tradeKey || "",
            roomCode: readinessWorker.roomCode || routeWorker.roomCode || "",
            bedCode: readinessWorker.bedCode || routeWorker.bedCode || "",
            status: readinessWorker.status || routeWorker.status || "PENDING_BOARDING",
        },
        {
            workOrderId: stop.workOrderId || routeWorker.workOrderId || null,
            dispatchPlanId: stop.dispatchPlanId || routeWorker.dispatchPlanId || null,
            routePlanId,
            stopNo: stop.stopNo || routeWorker.stopNo || 1,
        }
    );
}

function nextStopNumberFromTrip(trip = {}) {
    const stops = Array.isArray(trip.stops) ? trip.stops : [];
    const pending = stops.find((stop) => ["PENDING", "NEXT_STOP", "REACHED"].includes(String(stop.status || "").toUpperCase()));
    return Number(pending?.stopNo || 1);
}

function recalculateRouteStops(trip) {
    if (!trip?.isRouteTrip || !Array.isArray(trip.stops)) return;
    const workers = Array.isArray(trip.workers) ? trip.workers : [];
    for (const stop of trip.stops) {
        const stopNo = Number(stop.stopNo || 1);
        const stopWorkers = workers.filter((worker) => Number(worker.stopNo || 1) === stopNo && !["MISSING", "CANCELLED"].includes(String(worker.status || "").toUpperCase()));
        const dropped = stopWorkers.filter((worker) => String(worker.status || "").toUpperCase() === "DROPPED_AT_SITE");
        if (stopWorkers.length && dropped.length === stopWorkers.length) {
            stop.status = "DROPPED";
            stop.actualDroppedAt = stop.actualDroppedAt || new Date();
        } else if (String(stop.status || "").toUpperCase() === "REACHED") {
            // keep reached while waiting for scans
        } else if (stopNo === nextStopNumberFromTrip(trip)) {
            stop.status = "NEXT_STOP";
        }
    }
}

function routeWorkerStatusFromTripWorker(tripWorker = {}) {
    const status = String(tripWorker.status || "").toUpperCase();
    if (status === "DROPPED_AT_SITE") return "DROPPED_AT_STOP";
    if (["PENDING_BOARDING", "BOARDED_VEHICLE", "IN_TRANSIT", "MISSING", "CANCELLED"].includes(status)) return status;
    return "PENDING_BOARDING";
}

async function syncRoutePlanFromTrip(trip, { now = new Date(), scanEventId = null } = {}) {
    if (!trip?.isRouteTrip || !trip.routePlanId) return null;

    const routePlan = await TransportRoutePlan.findOne({ _id: trip.routePlanId, isActive: true });
    if (!routePlan) return null;

    for (const routeStop of routePlan.stops || []) {
        const stopNo = Number(routeStop.stopNo || 1);
        const tripStop = (trip.stops || []).find((item) => Number(item.stopNo || 1) === stopNo);
        if (tripStop) {
            routeStop.status = tripStop.status || routeStop.status;
            routeStop.actualReachedAt = routeStop.actualReachedAt || tripStop.actualReachedAt || null;
            routeStop.actualDroppedAt = routeStop.actualDroppedAt || tripStop.actualDroppedAt || null;
            if (tripStop.supervisorVerifiedAt) routeStop.supervisorVerifiedAt = routeStop.supervisorVerifiedAt || tripStop.supervisorVerifiedAt;
        }

        for (const routeWorker of routeStop.workers || []) {
            const tripWorker = (trip.workers || []).find((item) => String(item.workerJobId) === String(routeWorker.workerJobId));
            if (!tripWorker) continue;
            routeWorker.status = routeWorkerStatusFromTripWorker(tripWorker);
            if (tripWorker.dropScanEventId || scanEventId) routeWorker.lastScanEventId = tripWorker.dropScanEventId || scanEventId;
        }
    }

    routePlan.summary = {
        ...(routePlan.summary || {}),
        totalStops: (routePlan.stops || []).length,
        totalWorkers: trip.summary?.totalWorkers || 0,
        boardedCount: trip.summary?.boardedCount || 0,
        droppedCount: trip.summary?.droppedCount || 0,
        missingCount: trip.summary?.missingCount || 0,
    };
    routePlan.status = trip.status === "DROPPED_AT_SITE"
        ? "COMPLETED"
        : trip.status === "PARTIAL_DROPPED"
            ? "PARTIAL_DROPPED"
            : trip.status === "IN_TRANSIT"
                ? "IN_TRANSIT"
                : "BOARDING_STARTED";
    routePlan.meta = routePlan.meta || {};
    routePlan.meta.lastCalculatedAt = now;
    routePlan.meta.warnings = [...new Set([...(routePlan.meta.warnings || []), "OPS-14J stop-wise route scan sync active."])];
    await routePlan.save();
    return routePlan;
}

function assertRouteTripScanContext({ trip, worker, stage, scanContext = {} }) {
    if (!trip?.isRouteTrip) return;
    const contextRoutePlanId = cleanText(scanContext?.routePlanId);
    const tripRoutePlanId = cleanText(trip.routePlanId);
    const contextStopNo = Number(scanContext?.routeStopNo || scanContext?.stopNo || 0);
    const workerStopNo = Number(worker?.stopNo || 0);

    if (contextRoutePlanId && tripRoutePlanId && contextRoutePlanId !== tripRoutePlanId) {
        const err = new Error("Scanned worker route does not match this driver route.");
        err.statusCode = 400;
        err.details = { contextRoutePlanId, tripRoutePlanId };
        throw err;
    }

    if (contextStopNo && workerStopNo && contextStopNo !== workerStopNo) {
        const err = new Error("Scanned worker stop does not match assigned route stop.");
        err.statusCode = 400;
        err.details = { contextStopNo, workerStopNo, routeCode: trip.routeCode || "" };
        throw err;
    }

    if (stage === "DROP_VERIFY") {
        const currentStopNo = nextStopNumberFromTrip(trip);
        if (workerStopNo && currentStopNo && workerStopNo !== currentStopNo) {
            const err = new Error("This is not the current route stop for drop scan.");
            err.statusCode = 400;
            err.details = { workerStopNo, currentStopNo, routeCode: trip.routeCode || "" };
            throw err;
        }
    }
}

async function createRouteTripForPlan(routePlan, { source = "manual" } = {}) {
    const readinessTasks = await LabourReadinessTask.find({
        routePlanId: routePlan._id,
        isActive: true,
        dispatchMode: "TRANSPORT",
    }).sort({ routeStopNo: 1, createdAt: 1 });

    const fallbackTasks = readinessTasks.length ? [] : await LabourReadinessTask.find({
        dispatchPlanId: { $in: routePlan.dispatchPlanIds || [] },
        isActive: true,
        dispatchMode: "TRANSPORT",
    }).sort({ routeStopNo: 1, createdAt: 1 });

    const tasks = readinessTasks.length ? readinessTasks : fallbackTasks;
    const primaryTask = tasks[0] || null;
    const primaryStop = (routePlan.stops || [])[0] || {};
    const primaryDispatchPlanId = primaryTask?.dispatchPlanId || primaryStop.dispatchPlanId || routePlan.dispatchPlanIds?.[0] || null;
    const primaryDispatchPlan = primaryDispatchPlanId ? await ExecutionDispatchPlan.findById(primaryDispatchPlanId).lean() : null;
    const primaryGroup = primaryTask?.stationGroupId ? await ExecutionStationGroup.findById(primaryTask.stationGroupId).lean() : null;

    if (!primaryTask || !primaryDispatchPlanId) {
        return null;
    }

    const lookup = taskByWorkerJobId(tasks);
    const stops = (routePlan.stops || []).map(routeStopToTripStop);
    const workers = (routePlan.stops || [])
        .flatMap((stop) => (stop.workers || []).map((worker) => toRouteTripWorker(worker, stop, lookup, routePlan._id)))
        .filter((worker) => worker.workerJobId && worker.workerId);

    const assignedVehicle = routePlan.assignedVehicle || {};
    const assignedDriver = routePlan.assignedDriver || {};
    const hardWarnings = [];
    if (!assignedVehicle.vehicleNumber) hardWarnings.push("No active vehicle/bus assigned to this route trip.");
    if (!assignedDriver.staffId && !assignedVehicle.driverStaffId) hardWarnings.push("No active driver assigned to this route trip.");
    if (!workers.length) hardWarnings.push("No workers found for this route trip.");
    if (!tasks.length) hardWarnings.push("No labour readiness tasks are linked to this route plan yet.");
    if (String(routePlan.status || "").toUpperCase() === "ATTENTION_REQUIRED") hardWarnings.push(...(routePlan.meta?.warnings || []));

    await TransportTrip.updateMany(
        { routePlanId: routePlan._id, isActive: true, isRouteTrip: { $ne: true } },
        {
            $set: {
                isActive: false,
                status: "CANCELLED",
                "meta.cancelledBy": "OPS14F_ROUTE_TRIP_CONSOLIDATION",
                "meta.lastCalculatedAt": new Date(),
            },
        }
    ).catch(() => null);

    const status = hardWarnings.length ? "ATTENTION_REQUIRED" : "BOARDING_PENDING";
    const summary = calculateTripSummary(workers);

    const trip = await TransportTrip.findOneAndUpdate(
        { routePlanId: routePlan._id, isRouteTrip: true, isActive: true },
        {
            $set: {
                executionPlanId: routePlan.executionPlanIds?.[0] || primaryTask?.executionPlanId || primaryDispatchPlan?.executionPlanId || null,
                routePlanId: routePlan._id,
                routeCode: routePlan.routeCode || "",
                routeType: stops.length > 1 ? "MULTI_SITE" : "SINGLE_SITE",
                isRouteTrip: true,
                stationGroupId: primaryTask?.stationGroupId || primaryStop.stationGroupId || primaryGroup?._id || null,
                dispatchPlanId: primaryDispatchPlanId,
                readinessTaskId: primaryTask?._id || null,
                workOrderId: primaryTask?.workOrderId || primaryStop.workOrderId || routePlan.workOrderIds?.[0] || primaryDispatchPlan?.workOrderId || null,
                poolId: primaryTask?.poolId || primaryStop.poolId || routePlan.poolIds?.[0] || primaryDispatchPlan?.poolId || null,
                stationId: routePlan.stationId || primaryTask?.stationId || primaryDispatchPlan?.stationId || null,
                stationKey: routePlan.stationKey || primaryTask?.stationKey || primaryDispatchPlan?.stationKey || "UNASSIGNED",
                stationName: routePlan.stationName || primaryTask?.stationName || primaryDispatchPlan?.stationName || "Unassigned station",
                stationSnapshot: routePlan.originSnapshot || primaryTask?.stationSnapshot || primaryDispatchPlan?.stationSnapshot || {},
                siteSnapshot: primaryStop.siteSnapshot || primaryTask?.siteSnapshot || primaryDispatchPlan?.siteSnapshot || {},
                assignedStationManager: primaryTask?.assignedStationManager || {},
                assignedLabourIncharge: primaryTask?.assignedLabourIncharge || {},
                assignedDriver: {
                    staffId: assignedDriver.staffId || assignedVehicle.driverStaffId || null,
                    name: assignedDriver.name || assignedVehicle.driverName || "",
                    mobile: assignedDriver.mobile || assignedVehicle.driverMobile || "",
                    role: "TRANSPORT_DRIVER",
                    isPrimary: true,
                },
                assignedVehicle,
                schedule: {
                    shiftStartAt: primaryTask?.schedule?.shiftStartAt || primaryDispatchPlan?.schedule?.shiftStartAt || null,
                    shiftEndAt: primaryTask?.schedule?.shiftEndAt || primaryDispatchPlan?.schedule?.shiftEndAt || null,
                    targetReadyAt: routePlan.schedule?.targetReadyAt || primaryTask?.schedule?.targetReadyAt || null,
                    targetPickupAt: routePlan.schedule?.targetPickupAt || primaryTask?.schedule?.targetPickupAt || null,
                    targetDropAt: routePlan.schedule?.targetLastDropAt || primaryTask?.schedule?.targetArrivalAt || null,
                    targetArrivalAt: routePlan.schedule?.targetLastDropAt || primaryTask?.schedule?.targetArrivalAt || null,
                },
                stops,
                workers,
                summary,
                status,
                "meta.source": `OPS14F_ROUTE_TRIP_CREATION:${source}`,
                "meta.warnings": [...new Set(hardWarnings)],
                "meta.lastCalculatedAt": new Date(),
                isActive: true,
            },
            $setOnInsert: {
                driverReachedStationAt: null,
                pickupStartedAt: null,
                tripStartedAt: null,
                droppedAt: null,
                driverReturnedAt: null,
            },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return trip;
}

async function createTripForTask(task, { source = "manual" } = {}) {
    const dispatchPlan = await ExecutionDispatchPlan.findById(task.dispatchPlanId).lean();
    if (!dispatchPlan) {
        const err = new Error("Dispatch plan not found for transport task.");
        err.statusCode = 404;
        throw err;
    }

    const group = await ExecutionStationGroup.findById(task.stationGroupId).lean();
    const station = task.stationId ? await WarkrStation.findById(task.stationId).lean() : null;
    const workers = (task.workers || []).map((worker) => toTripWorker(worker, {
        workOrderId: task.workOrderId,
        dispatchPlanId: task.dispatchPlanId,
        routePlanId: task.routePlanId || null,
        stopNo: task.routeStopNo || 1,
    }));
    const selectedVehicle = await chooseVehicle({ station, dispatchPlan, workerCount: workers.length });

    const warnings = [
        ...(task.meta?.warnings || []),
        ...(dispatchPlan.meta?.warnings || []),
        ...(group?.meta?.warnings || []),
    ].filter(Boolean);

    if (!selectedVehicle.vehicleNumber) warnings.push("No active vehicle/bus assigned to this transport task.");
    if (!selectedVehicle.driverStaffId) warnings.push("No active driver assigned to this transport task.");
    if (!workers.length) warnings.push("No workers found for transport trip.");

    const status = warnings.length ? "ATTENTION_REQUIRED" : "BOARDING_PENDING";
    const summary = calculateTripSummary(workers);

    const trip = await TransportTrip.findOneAndUpdate(
        {
            stationGroupId: task.stationGroupId,
            dispatchPlanId: task.dispatchPlanId,
            readinessTaskId: task._id,
            isActive: true,
        },
        {
            $set: {
                executionPlanId: task.executionPlanId || dispatchPlan.executionPlanId || null,
                routePlanId: task.routePlanId || dispatchPlan.routePlanId || null,
                routeCode: task.routeCode || dispatchPlan.routeCode || "",
                routeType: task.routePlanId || dispatchPlan.routePlanId ? "MULTI_SITE" : "SINGLE_SITE",
                isRouteTrip: Boolean(task.routePlanId || dispatchPlan.routePlanId),
                stationGroupId: task.stationGroupId,
                dispatchPlanId: task.dispatchPlanId,
                readinessTaskId: task._id,
                workOrderId: task.workOrderId,
                poolId: task.poolId || null,
                stationId: task.stationId || null,
                stationKey: task.stationKey || "UNASSIGNED",
                stationName: task.stationName || "Unassigned station",
                stationSnapshot: task.stationSnapshot || dispatchPlan.stationSnapshot || {},
                siteSnapshot: task.siteSnapshot || dispatchPlan.siteSnapshot || {},
                assignedStationManager: task.assignedStationManager || {},
                assignedLabourIncharge: task.assignedLabourIncharge || {},
                assignedDriver: {
                    staffId: selectedVehicle.driverStaffId || null,
                    name: selectedVehicle.driverName || "",
                    mobile: selectedVehicle.driverMobile || "",
                    role: "TRANSPORT_DRIVER",
                    isPrimary: true,
                },
                assignedVehicle: selectedVehicle,
                schedule: {
                    shiftStartAt: task.schedule?.shiftStartAt || dispatchPlan.schedule?.shiftStartAt || null,
                    shiftEndAt: task.schedule?.shiftEndAt || dispatchPlan.schedule?.shiftEndAt || null,
                    targetReadyAt: task.schedule?.targetReadyAt || dispatchPlan.schedule?.targetReadyAt || null,
                    targetPickupAt: task.schedule?.targetPickupAt || dispatchPlan.schedule?.targetPickupAt || null,
                    targetDropAt: task.schedule?.targetDropAt || dispatchPlan.schedule?.targetDropAt || null,
                    targetArrivalAt: task.schedule?.targetArrivalAt || dispatchPlan.schedule?.targetArrivalAt || null,
                },
                stops: task.routePlanId || dispatchPlan.routePlanId
                    ? [
                        {
                            stopNo: task.routeStopNo || dispatchPlan.routeStopNo || 1,
                            dispatchPlanId: task.dispatchPlanId,
                            workOrderId: task.workOrderId,
                            siteSnapshot: task.siteSnapshot || dispatchPlan.siteSnapshot || {},
                            workerCount: workers.length,
                            estimatedDropAt: task.schedule?.targetArrivalAt || dispatchPlan.schedule?.targetArrivalAt || null,
                            status: "PENDING",
                        },
                    ]
                    : [],
                workers,
                summary,
                status,
                "meta.source": `OPS8_TRANSPORT_DISPATCH:${source}`,
                "meta.warnings": [...new Set(warnings)],
                "meta.lastCalculatedAt": new Date(),
                isActive: true,
            },
            $setOnInsert: {
                driverReachedStationAt: null,
                pickupStartedAt: null,
                tripStartedAt: null,
                droppedAt: null,
                driverReturnedAt: null,
            },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    return trip;
}

export async function createTransportTrips({ workOrderId, poolId, executionPlanId, routePlanId = null, source = "manual" } = {}) {
    const query = { isActive: true, dispatchMode: "TRANSPORT" };
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);
    const executionPlanObjectId = asObjectId(executionPlanId);
    const routePlanObjectId = asObjectId(routePlanId);

    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;
    if (executionPlanObjectId) query.executionPlanId = executionPlanObjectId;
    if (routePlanObjectId) query.routePlanId = routePlanObjectId;

    const tasks = await LabourReadinessTask.find(query).sort({ "schedule.targetPickupAt": 1, routeStopNo: 1, createdAt: -1 });
    const routePlans = await TransportRoutePlan.find(routePlanQuery({ workOrderId, poolId, executionPlanId, routePlanId }))
        .sort({ executionDateKey: 1, batchKey: 1, routeCode: 1 })
        .lean();

    const routeTrips = [];
    const routePlanIds = new Set();
    for (const routePlan of routePlans) {
        const linkedTaskCount = tasks.filter((task) => String(task.routePlanId || "") === String(routePlan._id)).length;
        if (!linkedTaskCount && !routePlanObjectId) continue;
        const trip = await createRouteTripForPlan(routePlan, { source });
        if (trip) {
            routeTrips.push(trip);
            routePlanIds.add(String(routePlan._id));
        }
    }

    const singleSiteTasks = tasks.filter((task) => !task.routePlanId || !routePlanIds.has(String(task.routePlanId)));
    const singleSiteTrips = [];

    for (const task of singleSiteTasks) {
        singleSiteTrips.push(await createTripForTask(task, { source }));
    }

    const trips = [...routeTrips, ...singleSiteTrips];

    return {
        success: true,
        count: trips.length,
        trips,
        summary: {
            checkedTasks: tasks.length,
            checkedRoutePlans: routePlans.length,
            transportTrips: trips.length,
            routeTrips: routeTrips.length,
            singleSiteTrips: singleSiteTrips.length,
            skippedRouteTaskCount: tasks.length - singleSiteTasks.length,
            attentionRequiredCount: trips.filter((trip) => trip.status === "ATTENTION_REQUIRED").length,
        },
    };
}

export async function getTransportTrips({ workOrderId, poolId, stationId, driverId, routePlanId, status, staffContext = null } = {}) {
    const query = { isActive: true };
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);
    const stationObjectId = asObjectId(stationId);
    const driverObjectId = asObjectId(driverId);
    const routePlanObjectId = asObjectId(routePlanId);

    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;
    if (stationObjectId) query.stationId = stationObjectId;
    if (driverObjectId) query["assignedDriver.staffId"] = driverObjectId;
    if (routePlanObjectId) query.routePlanId = routePlanObjectId;
    if (status) query.status = String(status).toUpperCase();
    if (staffContext) applyTransportTripScope(query, staffContext);

    const trips = await TransportTrip.find(query).sort({ "schedule.targetPickupAt": 1, createdAt: -1 }).lean();

    return {
        success: true,
        count: trips.length,
        trips,
    };
}

export async function markDriverReachedStation({ tripId, actorStaffId = null, note = "", staffContext = null } = {}) {
    const tripObjectId = asObjectId(tripId);
    if (!tripObjectId) {
        const err = new Error("tripId is required.");
        err.statusCode = 400;
        throw err;
    }

    const trip = await TransportTrip.findOne({ _id: tripObjectId, isActive: true });
    if (!trip) {
        const err = new Error("Transport trip not found.");
        err.statusCode = 404;
        throw err;
    }

    if (staffContext) {
        assertRole(staffContext, [OPS_STAFF_ROLES.TRANSPORT_DRIVER], "Only the assigned Transport Driver can mark vehicle reached station.");
        await assertCanAccessTransportTrip(trip, staffContext);
    }

    if (trip.status === "ATTENTION_REQUIRED") {
        const err = new Error("Vehicle or driver setup is incomplete for this trip.");
        err.statusCode = 400;
        throw err;
    }

    const now = new Date();
    trip.driverReachedStationAt = trip.driverReachedStationAt || now;
    trip.pickupStartedAt = trip.pickupStartedAt || now;
    trip.status = calculateTripStatus(trip);
    if (trip.status === "BOARDING_PENDING") trip.status = "DRIVER_REACHED_STATION";
    if (note) {
        trip.meta = trip.meta || {};
        trip.meta.driverReachedStationNote = cleanText(note);
    }
    await trip.save();

    const readinessScope = trip.isRouteTrip && trip.routePlanId
        ? { routePlanId: trip.routePlanId, isActive: true }
        : { _id: trip.readinessTaskId, isActive: true };

    await LabourReadinessTask.updateMany(
        readinessScope,
        {
            $set: {
                status: "BOARDING_STARTED",
                "meta.lastCalculatedAt": now,
            },
        }
    ).catch(() => null);

    if (trip.isRouteTrip && trip.routePlanId) {
        await TransportRoutePlan.updateOne(
            { _id: trip.routePlanId, isActive: true },
            {
                $set: {
                    status: "BOARDING_STARTED",
                    "meta.lastCalculatedAt": now,
                },
            }
        ).catch(() => null);
    }

    return {
        success: true,
        message: "Driver reached station. Labour Incharge can start boarding scan.",
        trip: trip.toObject ? trip.toObject() : trip,
    };
}

export async function startTransportTrip({ tripId, actorStaffId = null, note = "", staffContext = null } = {}) {
    const tripObjectId = asObjectId(tripId);
    if (!tripObjectId) {
        const err = new Error("tripId is required.");
        err.statusCode = 400;
        throw err;
    }

    const trip = await TransportTrip.findOne({ _id: tripObjectId, isActive: true });
    if (!trip) {
        const err = new Error("Transport trip not found.");
        err.statusCode = 404;
        throw err;
    }
    if (staffContext) {
        assertRole(staffContext, [OPS_STAFF_ROLES.TRANSPORT_DRIVER], "Only the assigned Transport Driver can start this trip.");
        await assertCanAccessTransportTrip(trip, staffContext);
    }

    if (trip.status === "ATTENTION_REQUIRED") {
        const err = new Error("Vehicle or driver setup is incomplete for this trip.");
        err.statusCode = 400;
        throw err;
    }

    if (!trip.driverReachedStationAt) {
        const err = new Error("Driver must mark reached station before trip can start.");
        err.statusCode = 400;
        throw err;
    }

    const readinessQuery = trip.isRouteTrip && trip.routePlanId
        ? { routePlanId: trip.routePlanId, isActive: true, dispatchMode: "TRANSPORT" }
        : { _id: trip.readinessTaskId, isActive: true };
    const readinessTasks = await LabourReadinessTask.find(readinessQuery);
    const notReleasedTasks = readinessTasks.filter((task) => String(task.status || "").toUpperCase() !== "DISPATCH_STARTED");
    if (!readinessTasks.length || notReleasedTasks.length) {
        const err = new Error(trip.isRouteTrip
            ? "Labour Incharge must mark Labour Left Station for every stop in this route before driver can start."
            : "Labour Incharge must mark Labour Left Station after boarding before driver can start the trip.");
        err.statusCode = 400;
        err.details = { pendingReleaseTaskCount: notReleasedTasks.length };
        throw err;
    }

    const activeWorkers = trip.workers.filter((worker) => !["MISSING", "CANCELLED"].includes(String(worker.status || "").toUpperCase()));
    const notBoarded = activeWorkers.filter((worker) => String(worker.status || "").toUpperCase() !== "BOARDED_VEHICLE");
    if (!activeWorkers.length || notBoarded.length) {
        const err = new Error("All active workers must be boarding-scanned by Labour Incharge before trip start.");
        err.statusCode = 400;
        err.details = { pendingBoardingCount: notBoarded.length };
        throw err;
    }

    const now = new Date();
    for (const worker of activeWorkers) {
        worker.status = "IN_TRANSIT";
        if (note) worker.note = cleanText(note);
    }

    trip.tripStartedAt = trip.tripStartedAt || now;
    trip.status = "IN_TRANSIT";
    trip.summary = calculateTripSummary(trip.workers);
    await trip.save();

    const workerJobIds = activeWorkers.map((worker) => worker.workerJobId);

    for (const readiness of readinessTasks) {
        for (const rw of readiness.workers || []) {
            if (workerJobIds.some((id) => String(id) === String(rw.workerJobId))) {
                rw.status = "IN_TRANSIT";
                rw.lastUpdatedBy = asObjectId(actorStaffId);
                rw.note = note ? cleanText(note) : rw.note;
            }
        }
        readiness.status = "IN_TRANSIT";
        readiness.summary = calculateReadinessSummary(readiness.workers || []);
        await readiness.save();
    }

    if (trip.isRouteTrip && trip.routePlanId) {
        await TransportRoutePlan.updateOne(
            { _id: trip.routePlanId, isActive: true },
            {
                $set: {
                    status: "IN_TRANSIT",
                    "summary.boardedCount": activeWorkers.length,
                    "meta.lastCalculatedAt": now,
                },
            }
        ).catch(() => null);
    }

    await WorkerJob.updateMany(
        { _id: { $in: workerJobIds } },
        {
            $set: {
                "opsMovement.dispatchMode": "TRANSPORT",
                "opsMovement.currentStage": "IN_TRANSIT",
                "opsMovement.transportTripId": trip._id,
                "opsMovement.routePlanId": trip.routePlanId || null,
                "opsMovement.routeCode": trip.routeCode || "",
                "opsMovement.inTransitAt": now,
                "opsMovement.updatedAt": now,
                "ui.nextStep": {
                    type: "DROP_PASS",
                    label: "Show Drop Pass to Driver at site drop",
                    lockedUntil: "DROP_VERIFY",
                },
            },
        }
    ).catch(() => null);

    return {
        success: true,
        message: "Transport trip started.",
        trip: trip.toObject ? trip.toObject() : trip,
    };
}

export async function markDriverReturned({ tripId, actorStaffId = null, note = "", staffContext = null } = {}) {
    const tripObjectId = asObjectId(tripId);
    if (!tripObjectId) {
        const err = new Error("tripId is required.");
        err.statusCode = 400;
        throw err;
    }

    const trip = await TransportTrip.findOne({ _id: tripObjectId, isActive: true });
    if (!trip) {
        const err = new Error("Transport trip not found.");
        err.statusCode = 404;
        throw err;
    }

    if (staffContext) {
        assertRole(staffContext, [OPS_STAFF_ROLES.TRANSPORT_DRIVER, OPS_STAFF_ROLES.WORKER_STATION_MANAGER], "Only the assigned Transport Driver or Station Manager can close this trip.");
        await assertCanAccessTransportTrip(trip, staffContext);
    }

    trip.status = "DRIVER_RETURNED_STATION";
    trip.driverReturnedAt = trip.driverReturnedAt || new Date();
    if (note) trip.meta.warnings = [...new Set([...(trip.meta?.warnings || []), cleanText(note)])];
    await trip.save();

    const readinessScope = trip.isRouteTrip && trip.routePlanId
        ? { routePlanId: trip.routePlanId, isActive: true }
        : { _id: trip.readinessTaskId };

    await LabourReadinessTask.updateMany(
        readinessScope,
        {
            $set: {
                status: "DRIVER_RETURNED_STATION",
            },
        }
    ).catch(() => null);

    if (trip.isRouteTrip && trip.routePlanId) {
        await TransportRoutePlan.updateOne(
            { _id: trip.routePlanId, isActive: true },
            {
                $set: {
                    status: "COMPLETED",
                    "meta.lastCalculatedAt": trip.driverReturnedAt || new Date(),
                },
            }
        ).catch(() => null);
    }

    return {
        success: true,
        message: "Driver return marked.",
        trip: trip.toObject ? trip.toObject() : trip,
    };
}

export async function updateTransportTripAfterScan({ workerJobId, stage, event, scanner, scanContext = {} }) {
    const workerJobObjectId = asObjectId(workerJobId);
    if (!workerJobObjectId || !["BOARDING_VERIFY", "DROP_VERIFY"].includes(stage)) return null;

    const trip = await TransportTrip.findOne({ isActive: true, "workers.workerJobId": workerJobObjectId });
    if (!trip) return null;

    const now = new Date();
    const worker = trip.workers.find((item) => String(item.workerJobId) === String(workerJobObjectId));
    if (!worker) return null;

    assertRouteTripScanContext({ trip, worker, stage, scanContext });

    if (stage === "BOARDING_VERIFY") {
        if (String(scanner?.role || "").toUpperCase() !== OPS_STAFF_ROLES.LABOUR_INCHARGE) return null;
        worker.status = "BOARDED_VEHICLE";
        worker.boardedAt = worker.boardedAt || now;
        worker.boardingScanEventId = event?._id || worker.boardingScanEventId || null;
        worker.lastScanEventId = event?._id || null;
        trip.pickupStartedAt = trip.pickupStartedAt || now;
    }

    if (stage === "DROP_VERIFY") {
        worker.status = "DROPPED_AT_SITE";
        worker.droppedAt = worker.droppedAt || now;
        worker.dropScanEventId = event?._id || worker.dropScanEventId || null;
        worker.lastScanEventId = event?._id || null;
        trip.droppedAt = trip.droppedAt || now;

        if (trip.isRouteTrip && worker.stopNo) {
            const stop = (trip.stops || []).find((item) => Number(item.stopNo || 1) === Number(worker.stopNo));
            if (stop) {
                stop.status = "REACHED";
                stop.actualReachedAt = stop.actualReachedAt || now;
            }
        }
    }

    recalculateRouteStops(trip);
    trip.summary = calculateTripSummary(trip.workers);
    trip.status = calculateTripStatus(trip);
    await trip.save();

    const readinessQuery = trip.isRouteTrip && trip.routePlanId
        ? { routePlanId: trip.routePlanId, isActive: true, "workers.workerJobId": workerJobObjectId }
        : { _id: trip.readinessTaskId, isActive: true };
    const readinessTasks = await LabourReadinessTask.find(readinessQuery);
    for (const readiness of readinessTasks) {
        const rw = readiness.workers.find((item) => String(item.workerJobId) === String(workerJobObjectId));
        if (rw) {
            if (stage === "BOARDING_VERIFY") {
                rw.status = "BOARDED_VEHICLE";
                rw.boardingVerifiedAt = rw.boardingVerifiedAt || now;
            }
            if (stage === "DROP_VERIFY") {
                rw.status = "DROPPED_AT_SITE";
                rw.droppedAt = rw.droppedAt || now;
            }
            rw.lastUpdatedBy = scanner?.staffId || null;
            rw.note = stage === "BOARDING_VERIFY" ? "Boarding scan completed." : "Drop scan completed.";
        }
        readiness.status = stage === "DROP_VERIFY" ? "DROPPED_AT_SITE" : "BOARDING_STARTED";
        readiness.summary = calculateReadinessSummary(readiness.workers);
        await readiness.save();
    }

    if (trip.isRouteTrip && trip.routePlanId) {
        await syncRoutePlanFromTrip(trip, { now, scanEventId: event?._id || null }).catch(() => null);
    }

    return trip;
}

export async function updateTransportTripAfterSupervisorSiteScan({ workerJobId, scanner = {}, scanEventId = null, scanContext = {} } = {}) {
    const workerJobObjectId = asObjectId(workerJobId);
    if (!workerJobObjectId) return null;

    const trip = await TransportTrip.findOne({ isActive: true, "workers.workerJobId": workerJobObjectId });
    if (!trip) return null;

    const worker = trip.workers.find((item) => String(item.workerJobId) === String(workerJobObjectId));
    if (!worker) return null;

    assertRouteTripScanContext({ trip, worker, stage: "SUPERVISOR_SITE_VERIFY", scanContext });

    const now = new Date();
    worker.siteVerifiedAt = worker.siteVerifiedAt || now;
    worker.siteVerifiedBy = asObjectId(scanner?.staffId);
    worker.siteScanEventId = scanEventId || worker.siteScanEventId || null;
    worker.lastScanEventId = scanEventId || worker.lastScanEventId || null;

    if (trip.isRouteTrip && worker.stopNo) {
        const stop = (trip.stops || []).find((item) => Number(item.stopNo || 1) === Number(worker.stopNo));
        if (stop) {
            const stopWorkers = (trip.workers || []).filter((item) => Number(item.stopNo || 1) === Number(worker.stopNo) && !["MISSING", "CANCELLED"].includes(String(item.status || "").toUpperCase()));
            const verified = stopWorkers.filter((item) => item.siteVerifiedAt);
            if (stopWorkers.length && verified.length === stopWorkers.length) {
                stop.supervisorVerifiedAt = stop.supervisorVerifiedAt || now;
            }
        }
    }

    await trip.save();
    if (trip.isRouteTrip && trip.routePlanId) {
        await syncRoutePlanFromTrip(trip, { now, scanEventId }).catch(() => null);
    }
    return trip;
}

