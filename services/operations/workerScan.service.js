import crypto from "crypto";
import mongoose from "mongoose";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerStationAssignment from "../../models/station/WorkerStationAssignment.js";
import WarkrStation from "../../models/station/WarkrStation.js";
import WorkerScanToken from "../../models/operations/WorkerScanToken.js";
import WorkerScanEvent from "../../models/operations/WorkerScanEvent.js";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import ExecutionStationGroup from "../../models/operations/ExecutionStationGroup.js";
import TransportTrip from "../../models/operations/TransportTrip.js";
import ExecutionSupervisorAssignment from "../../models/operations/ExecutionSupervisorAssignment.js";
import { updateTransportTripAfterScan } from "./transportDispatch.service.js";
import { applySupervisorSiteVerified } from "./supervisorSiteVerification.service.js";

const EARTH_RADIUS_M = 6371000;
const TOKEN_TTL_SECONDS = 30;
const MAX_WORKER_SCANNER_DISTANCE_M = 30;
const MAX_LOCATION_ACCURACY_M = 75;

const STAGE_CONFIG = {
    STATION_VERIFY: {
        label: "Station verification",
        targetType: "STATION",
        allowedRoles: ["LABOUR_INCHARGE", "WORKER_STATION_MANAGER"],
        targetRadiusM: 120,
    },
    BOARDING_VERIFY: {
        label: "Vehicle boarding verification",
        targetType: "STATION",
        allowedRoles: ["LABOUR_INCHARGE"],
        targetRadiusM: 120,
    },
    DROP_VERIFY: {
        label: "Site drop verification",
        targetType: "SITE",
        allowedRoles: ["TRANSPORT_DRIVER"],
        targetRadiusM: 120,
    },
    SUPERVISOR_SITE_VERIFY: {
        label: "Supervisor site verification",
        targetType: "SITE",
        allowedRoles: ["SITE_SUPERVISOR", "SITE_ENGINEER"],
        targetRadiusM: 100,
    },
};

function toNumber(value, fallback = null) {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
}

function normalizeStage(stage) {
    const key = String(stage || "").trim().toUpperCase();
    if (!STAGE_CONFIG[key]) {
        const err = new Error("Invalid scan stage.");
        err.statusCode = 400;
        err.details = { allowedStages: Object.keys(STAGE_CONFIG) };
        throw err;
    }
    return key;
}

function normalizeRole(role) {
    const key = String(role || "")
        .trim()
        .replace(/[\s-]+/g, "_")
        .toUpperCase();

    const aliases = {
        STATION_MANAGER: "WORKER_STATION_MANAGER",
        WARKR_STATION_MANAGER: "WORKER_STATION_MANAGER",
        LABOR_INCHARGE: "LABOUR_INCHARGE",
        DRIVER: "TRANSPORT_DRIVER",
        BUS_DRIVER: "TRANSPORT_DRIVER",
        SUPERVISOR: "SITE_SUPERVISOR",
        ENGINEER: "SITE_ENGINEER",
    };

    return aliases[key] || key;
}

function isValidCoordinate(latitude, longitude) {
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
    if (Math.abs(lat) < 0.000001 && Math.abs(lng) < 0.000001) return false;
    return true;
}

function makeLocation(input = {}) {
    const latitude = toNumber(input.latitude ?? input.lat);
    const longitude = toNumber(input.longitude ?? input.lng);
    const accuracyM = toNumber(input.accuracyM ?? input.accuracy);

    if (!isValidCoordinate(latitude, longitude)) {
        const err = new Error("Valid latitude and longitude are required.");
        err.statusCode = 400;
        throw err;
    }

    if (Number.isFinite(accuracyM) && accuracyM > MAX_LOCATION_ACCURACY_M) {
        const err = new Error("Location accuracy is too low. Please move to an open area and try again.");
        err.statusCode = 400;
        err.details = { accuracyM, maxAccuracyM: MAX_LOCATION_ACCURACY_M };
        throw err;
    }

    return {
        latitude,
        longitude,
        accuracyM: Number.isFinite(accuracyM) ? accuracyM : null,
        capturedAt: input.capturedAt ? new Date(input.capturedAt) : new Date(),
    };
}

function toRad(value) {
    return (value * Math.PI) / 180;
}

function haversineMeters(a, b) {
    if (!a || !b) return null;
    const lat1 = toNumber(a.latitude ?? a.lat);
    const lon1 = toNumber(a.longitude ?? a.lng);
    const lat2 = toNumber(b.latitude ?? b.lat);
    const lon2 = toNumber(b.longitude ?? b.lng);
    if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null;

    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const x =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return Math.round(2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)));
}

function hashToken(token) {
    return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function createRawToken() {
    return `wscan_${crypto.randomBytes(24).toString("hex")}`;
}

function pickSiteLocation(job) {
    const site = job?.assignedSite || {};
    const snapshot = job?.siteSnapshot || {};
    const lat = toNumber(site.latitude ?? snapshot.latitude);
    const lng = toNumber(site.longitude ?? snapshot.longitude);

    if (!isValidCoordinate(lat, lng)) return null;

    return {
        type: "SITE",
        refId: job?.assignedAttendanceLocation?.locationId || null,
        name: site.name || job?.title || "Assigned Site",
        address: site.address || snapshot.address || "",
        latitude: lat,
        longitude: lng,
        radiusM: Math.max(50, toNumber(site.radiusMeters, toNumber(job?.assignedAttendanceLocation?.radiusM, 100)) || 100),
    };
}

function pickCoordinates(...sources) {
    for (const source of sources) {
        if (!source) continue;

        const lat = toNumber(
            source.latitude ??
            source.lat ??
            source.location?.latitude ??
            source.location?.lat ??
            source.geo?.latitude ??
            source.geo?.lat ??
            (Array.isArray(source.coordinates) ? source.coordinates[1] : undefined) ??
            (Array.isArray(source.location?.coordinates) ? source.location.coordinates[1] : undefined) ??
            (Array.isArray(source.geo?.coordinates) ? source.geo.coordinates[1] : undefined)
        );
        const lng = toNumber(
            source.longitude ??
            source.lng ??
            source.location?.longitude ??
            source.location?.lng ??
            source.geo?.longitude ??
            source.geo?.lng ??
            (Array.isArray(source.coordinates) ? source.coordinates[0] : undefined) ??
            (Array.isArray(source.location?.coordinates) ? source.location.coordinates[0] : undefined) ??
            (Array.isArray(source.geo?.coordinates) ? source.geo.coordinates[0] : undefined)
        );

        if (isValidCoordinate(lat, lng)) {
            return { latitude: lat, longitude: lng };
        }
    }

    return null;
}

function makeStationTarget({ station = null, assignment = null, snapshot = null, coordinates, radiusM = 120, fallbackName = "Warkr Station" }) {
    if (!coordinates || !isValidCoordinate(coordinates.latitude, coordinates.longitude)) return null;

    return {
        type: "STATION",
        refId: station?._id || assignment?.stationId || null,
        name: station?.name || snapshot?.name || assignment?.stationKey || fallbackName,
        address: station?.location?.address || snapshot?.address || "",
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        radiusM,
    };
}

async function pickStationSnapshotTarget(job) {
    const task = await LabourReadinessTask.findOne({
        isActive: true,
        "workers.workerJobId": job._id,
    }).lean();

    const taskCoordinates = pickCoordinates(task?.stationSnapshot);
    if (taskCoordinates) {
        return makeStationTarget({
            snapshot: task.stationSnapshot,
            coordinates: taskCoordinates,
            radiusM: task.stationSnapshot?.radiusMeters || 120,
            fallbackName: task.stationName || "Warkr Station",
        });
    }

    const group = await ExecutionStationGroup.findOne({
        isActive: true,
        "groupedWorkers.workerJobId": job._id,
    }).lean();

    const groupCoordinates = pickCoordinates(group?.stationSnapshot);
    if (groupCoordinates) {
        return makeStationTarget({
            snapshot: group.stationSnapshot,
            coordinates: groupCoordinates,
            radiusM: group.stationSnapshot?.radiusMeters || 120,
            fallbackName: group.stationName || "Warkr Station",
        });
    }

    return null;
}

async function pickStationLocation(job, workerLocation = null) {
    const assignment = await WorkerStationAssignment.findOne({
        workerId: job.workerId,
        isActive: true,
        status: "ACTIVE",
    }).lean();

    const station = assignment?.stationId ? await WarkrStation.findById(assignment.stationId).lean() : null;
    const stationCoordinates = pickCoordinates(station?.location, station);

    if (stationCoordinates) {
        return {
            assignment,
            station,
            target: makeStationTarget({
                station,
                assignment,
                coordinates: stationCoordinates,
                radiusM: 120,
            }),
            gpsSource: "WARKR_STATION",
        };
    }

    const snapshotTarget = await pickStationSnapshotTarget(job);
    if (snapshotTarget) {
        return {
            assignment,
            station,
            target: snapshotTarget,
            gpsSource: "EXECUTION_STATION_SNAPSHOT",
        };
    }

    const fallbackCoordinates = pickCoordinates(workerLocation);
    if (fallbackCoordinates) {
        return {
            assignment,
            station,
            target: makeStationTarget({
                station,
                assignment,
                coordinates: fallbackCoordinates,
                radiusM: 45,
                fallbackName: "Station scan point",
            }),
            gpsSource: "WORKER_CURRENT_LOCATION_FALLBACK",
        };
    }

    return { assignment: assignment || null, station: station || null, target: null, gpsSource: "MISSING" };
}

async function resolveWorkerJob({ workerJobId, workerId = null }) {
    if (!mongoose.Types.ObjectId.isValid(String(workerJobId))) {
        const err = new Error("Invalid WorkerJob id.");
        err.statusCode = 400;
        throw err;
    }

    const query = { _id: workerJobId, isActive: true };
    if (workerId) query.workerId = workerId;

    const job = await WorkerJob.findOne(query);
    if (!job) {
        const err = new Error("Assigned WorkerJob not found.");
        err.statusCode = 404;
        throw err;
    }

    return job;
}

async function resolveTargetLocation({ job, stage, workerLocation = null }) {
    const config = STAGE_CONFIG[stage];

    if (config.targetType === "SITE") {
        const routeSite = await pickRouteStopSiteLocation(job).catch(() => ({ target: null }));
        const target = routeSite?.target || pickSiteLocation(job);
        if (!target) {
            const err = new Error("Assigned site GPS is missing for this WorkerJob or route stop.");
            err.statusCode = 400;
            throw err;
        }
        return { targetLocation: { ...target, radiusM: config.targetRadiusM }, stationAssignment: null };
    }

    const stationResult = await pickStationLocation(job, workerLocation);
    if (!stationResult.target) {
        const err = new Error("Worker station GPS is missing and current worker GPS could not be used for secure scan.");
        err.statusCode = 400;
        err.details = {
            workerId: job.workerId,
            workerJobId: job._id,
            stationAssignment: stationResult.assignment || null,
            station: stationResult.station || null,
            gpsSource: stationResult.gpsSource || "MISSING",
            fix: "Add latitude/longitude to warkr-stations.location or ensure the Worker App sends current GPS while generating QR.",
        };
        throw err;
    }

    return {
        targetLocation: {
            ...stationResult.target,
            radiusM: config.targetRadiusM,
        },
        stationAssignment: stationResult.assignment,
    };
}


async function loadReadinessContext(workerJobId) {
    const task = await LabourReadinessTask.findOne({
        isActive: true,
        "workers.workerJobId": workerJobId,
    });
    const worker = task?.workers?.find((item) => String(item.workerJobId) === String(workerJobId)) || null;
    return { task, worker };
}

async function loadTransportContext(workerJobId) {
    const trip = await TransportTrip.findOne({
        isActive: true,
        "workers.workerJobId": workerJobId,
    });
    const worker = trip?.workers?.find((item) => String(item.workerJobId) === String(workerJobId)) || null;
    return { trip, worker };
}

function idString(value) {
    if (!value) return "";
    return String(value?._id || value || "");
}

function idsEqual(a, b) {
    const left = idString(a);
    const right = idString(b);
    return Boolean(left && right && left === right);
}

function objectIdOrNull(value) {
    if (!value || !mongoose.Types.ObjectId.isValid(String(value))) return null;
    return new mongoose.Types.ObjectId(String(value));
}

function findTripWorker(trip, workerJobId) {
    const id = idString(workerJobId);
    return (trip?.workers || []).find((item) => idString(item.workerJobId) === id) || null;
}

function findRouteStop(trip, { stopNo, dispatchPlanId, workOrderId } = {}) {
    const safeStopNo = Number(stopNo);
    const dispatchId = idString(dispatchPlanId);
    const workOrder = idString(workOrderId);

    return (trip?.stops || []).find((stop) => {
        if (Number.isFinite(safeStopNo) && Number(stop?.stopNo) === safeStopNo) return true;
        if (dispatchId && idString(stop?.dispatchPlanId) === dispatchId) return true;
        if (workOrder && idString(stop?.workOrderId) === workOrder) return true;
        return false;
    }) || null;
}

function nextPendingRouteStopNo(trip) {
    const stops = [...(trip?.stops || [])].sort((a, b) => Number(a.stopNo || 0) - Number(b.stopNo || 0));
    const pending = stops.find((stop) => !["DROPPED", "SKIPPED", "CANCELLED"].includes(String(stop.status || "").toUpperCase()));
    return Number(pending?.stopNo || 1);
}

function normalizeRouteWorkerStatus(status) {
    const upper = String(status || "").toUpperCase();
    if (upper === "DROPPED_AT_SITE") return "DROPPED_AT_STOP";
    if (["PENDING_BOARDING", "BOARDED_VEHICLE", "IN_TRANSIT", "DROPPED_AT_STOP", "MISSING", "CANCELLED"].includes(upper)) return upper;
    return "PENDING_BOARDING";
}

async function loadRouteScanContext(workerJobId) {
    const { task, worker: readinessWorker } = await loadReadinessContext(workerJobId);
    const { trip, worker: tripWorker } = await loadTransportContext(workerJobId);
    const stopNo = Number(
        tripWorker?.stopNo ||
        task?.routeStopNo ||
        task?.routeAssignment?.stopNo ||
        1
    );
    const stop = findRouteStop(trip, {
        stopNo,
        dispatchPlanId: tripWorker?.dispatchPlanId || task?.dispatchPlanId,
        workOrderId: tripWorker?.workOrderId || task?.workOrderId,
    });

    return { task, readinessWorker, trip, tripWorker, stop, stopNo };
}

function buildRouteScanContext({ job, task = null, trip = null, tripWorker = null, stop = null, stopNo = null } = {}) {
    const routeStopNo = Number(stopNo || tripWorker?.stopNo || task?.routeStopNo || job?.opsMovement?.routeStopNo || stop?.stopNo || 0) || null;
    const vehicle = trip?.assignedVehicle || task?.assignedVehicle || job?.opsMovement?.assignedVehicle || {};
    return {
        routePlanId: objectIdOrNull(trip?.routePlanId || task?.routePlanId || job?.opsMovement?.routePlanId),
        routeCode: String(trip?.routeCode || task?.routeCode || job?.opsMovement?.routeCode || "").trim().toUpperCase(),
        routeStopNo,
        stopNo: routeStopNo,
        batchKey: String(task?.batchKey || job?.opsMovement?.batchKey || "").trim().toUpperCase(),
        dispatchPlanId: objectIdOrNull(tripWorker?.dispatchPlanId || task?.dispatchPlanId || job?.opsMovement?.dispatchPlanId),
        readinessTaskId: objectIdOrNull(task?._id || job?.opsMovement?.readinessTaskId),
        transportTripId: objectIdOrNull(trip?._id || job?.opsMovement?.transportTripId),
        routeCodeDisplay: String(trip?.routeCode || task?.routeCode || job?.opsMovement?.routeCode || "").trim(),
        vehicleNumber: String(vehicle?.vehicleNumber || "").trim().toUpperCase(),
        siteName: stop?.siteSnapshot?.name || stop?.siteSnapshot?.area || task?.siteSnapshot?.name || task?.siteSnapshot?.area || job?.assignedSite?.name || "",
        stationName: trip?.stationSnapshot?.name || task?.stationSnapshot?.name || task?.stationName || "",
    };
}

async function getWorkerRouteScanContext(job) {
    const context = await loadRouteScanContext(job._id);
    return buildRouteScanContext({ job, ...context });
}

function makeRouteSiteTarget(stop, task, job) {
    const site = stop?.siteSnapshot || task?.siteSnapshot || job?.assignedSite || job?.siteSnapshot || {};
    const lat = toNumber(site.latitude ?? site.lat);
    const lng = toNumber(site.longitude ?? site.lng);
    if (!isValidCoordinate(lat, lng)) return null;

    return {
        type: "SITE",
        refId: stop?.dispatchPlanId || task?.dispatchPlanId || job?.assignedAttendanceLocation?.locationId || null,
        name: site.name || site.area || job?.title || "Assigned route stop",
        address: site.address || "",
        latitude: lat,
        longitude: lng,
        radiusM: Math.max(50, toNumber(site.radiusMeters ?? site.radiusM, 100) || 100),
    };
}

async function pickRouteStopSiteLocation(job) {
    const context = await loadRouteScanContext(job._id);
    const target = makeRouteSiteTarget(context.stop, context.task, job);
    return target ? { target, context } : { target: null, context };
}

function assertAssignedDriverForTrip({ trip, scanner }) {
    const assignedDriverId = idString(trip?.assignedDriver?.staffId || trip?.assignedVehicle?.driverStaffId);
    const scannerStaffId = idString(scanner?.staffId);
    if (!assignedDriverId) {
        throw makeStageError("Route driver is not assigned for this transport trip.", {
            tripId: idString(trip?._id),
            routePlanId: idString(trip?.routePlanId),
        });
    }
    // if (assignedDriverId !== scannerStaffId) {
    //     throw makeStageError("Only the assigned Transport Driver can scan Drop Pass for this route.", {
    //         assignedDriverId,
    //         scannerStaffId,
    //         tripId: idString(trip?._id),
    //         routeCode: trip?.routeCode || "",
    //     });
    // }
}

function assertRouteStopIntegrity({ job, task, trip, tripWorker, stop, stopNo, stage }) {
    if (!trip?.isRouteTrip) return;
    if (!tripWorker) {
        throw makeStageError("Worker is not mapped to this route trip.", {
            workerJobId: idString(job?._id),
            routePlanId: idString(trip?.routePlanId),
        });
    }
    if (!trip.routePlanId || !trip.routeCode) {
        throw makeStageError("Route trip is missing route identity.", { tripId: idString(trip?._id) });
    }
    if (!stop) {
        throw makeStageError("Worker route stop is missing on this trip.", {
            workerJobId: idString(job?._id),
            routePlanId: idString(trip.routePlanId),
            stopNo,
        });
    }
    if (tripWorker.routePlanId && !idsEqual(tripWorker.routePlanId, trip.routePlanId)) {
        throw makeStageError("Worker route assignment does not match this route trip.", {
            workerRoutePlanId: idString(tripWorker.routePlanId),
            tripRoutePlanId: idString(trip.routePlanId),
        });
    }
    if (Number(tripWorker.stopNo || 0) !== Number(stop.stopNo || 0)) {
        throw makeStageError("Worker is not assigned to this route stop.", {
            workerStopNo: tripWorker.stopNo,
            routeStopNo: stop.stopNo,
        });
    }
    if (tripWorker.dispatchPlanId && stop.dispatchPlanId && !idsEqual(tripWorker.dispatchPlanId, stop.dispatchPlanId)) {
        throw makeStageError("Worker dispatch plan does not match this route stop.", {
            workerDispatchPlanId: idString(tripWorker.dispatchPlanId),
            stopDispatchPlanId: idString(stop.dispatchPlanId),
        });
    }
    if (task?.routePlanId && !idsEqual(task.routePlanId, trip.routePlanId)) {
        throw makeStageError("Readiness task route assignment does not match this route trip.", {
            taskRoutePlanId: idString(task.routePlanId),
            tripRoutePlanId: idString(trip.routePlanId),
        });
    }
    if (stage === "DROP_VERIFY") {
        const nextStopNo = nextPendingRouteStopNo(trip);
        if (Number(stop.stopNo) !== Number(nextStopNo)) {
            throw makeStageError("This worker belongs to a different route stop. Complete earlier route stop drops first.", {
                workerStopNo: Number(stop.stopNo),
                currentDropStopNo: nextStopNo,
                routeCode: trip.routeCode || "",
            });
        }
    }
}

function makeStageError(message, details = {}) {
    const err = new Error(message);
    err.statusCode = 400;
    err.details = details;
    return err;
}

async function assertAssignedSupervisorForScan({ job, scanner }) {
    const scannerStaffId = scanner?.staffId;
    if (!scannerStaffId) throw makeStageError("Assigned supervisor identity is required.");

    const assignment = await ExecutionSupervisorAssignment.findOne({
        workOrderId: job.workOrderId,
        isActive: true,
        status: { $nin: ["CANCELLED", "DAY_COMPLETED"] },
    }).lean();

    if (!assignment?.assignedSupervisor?.staffId) {
        throw makeStageError("Execution supervisor is not assigned for this work order.");
    }

    if (String(assignment.assignedSupervisor.staffId) !== String(scannerStaffId)) {
        throw makeStageError("Only the assigned Execution Supervisor can scan Site Pass for this work order.", {
            assignedSupervisorId: String(assignment.assignedSupervisor.staffId),
            scannerStaffId: String(scannerStaffId),
        });
    }
}

async function assertWorkerStageCanProceed({ job, stage, scanner = null }) {
    const routeContext = await loadRouteScanContext(job._id);
    const { task, readinessWorker, trip, tripWorker, stop, stopNo } = routeContext;
    const readinessStatus = String(readinessWorker?.status || "PENDING").toUpperCase();
    const tripStatus = String(trip?.status || "").toUpperCase();
    const tripWorkerStatus = String(tripWorker?.status || "").toUpperCase();
    const movementStage = String(job?.opsMovement?.currentStage || "READY_PENDING").toUpperCase();
    const dispatchMode = String(task?.dispatchMode || job?.opsMovement?.dispatchMode || "").toUpperCase();

    if (stage === "STATION_VERIFY") {
        if (["VERIFIED_AT_STATION", "BOARDED_VEHICLE", "IN_TRANSIT", "DROPPED_AT_SITE", "SITE_VERIFIED_BY_SUPERVISOR"].includes(readinessStatus) || ["VERIFIED_AT_STATION", "BOARDED_VEHICLE", "IN_TRANSIT", "DROPPED_AT_SITE", "SITE_VERIFIED_BY_SUPERVISOR"].includes(movementStage)) {
            throw makeStageError("Station Pass is already completed for this worker.", { readinessStatus, movementStage });
        }
        return;
    }

    if (stage === "BOARDING_VERIFY") {
        if (dispatchMode !== "TRANSPORT") {
            throw makeStageError("Boarding Pass is only required for transport dispatch.", { dispatchMode });
        }
        if (!trip) {
            throw makeStageError("Transport trip is not created yet for this worker.");
        }
        if (trip?.isRouteTrip) {
            assertRouteStopIntegrity({ job, task, trip, tripWorker, stop, stopNo, stage });
        }
        if (!trip.driverReachedStationAt && !["DRIVER_REACHED_STATION", "PARTIAL_BOARDED", "READY_TO_START"].includes(tripStatus)) {
            throw makeStageError("Driver has not marked reached station yet. Boarding is not open.", { tripStatus });
        }
        if (readinessStatus !== "VERIFIED_AT_STATION") {
            throw makeStageError("Station Pass must be scanned before Boarding Pass.", { readinessStatus });
        }
        if (["BOARDED_VEHICLE", "IN_TRANSIT", "DROPPED_AT_SITE", "SITE_VERIFIED_BY_SUPERVISOR"].includes(tripWorkerStatus) || ["BOARDED_VEHICLE", "BOARDING_COMPLETED", "IN_TRANSIT", "DROPPED_AT_SITE", "SITE_VERIFIED_BY_SUPERVISOR"].includes(movementStage)) {
            throw makeStageError("Boarding Pass is already completed for this worker.", { tripWorkerStatus, movementStage });
        }
        return;
    }

    if (stage === "DROP_VERIFY") {
        if (dispatchMode !== "TRANSPORT") {
            throw makeStageError("Drop Pass is only required for transport dispatch.", { dispatchMode });
        }
        if (!trip || !["IN_TRANSIT", "PARTIAL_DROPPED"].includes(tripStatus)) {
            throw makeStageError("Trip must be in transit before Drop Pass scan.", { tripStatus });
        }
        if (!["IN_TRANSIT"].includes(tripWorkerStatus) && movementStage !== "IN_TRANSIT") {
            throw makeStageError("Worker must be in transit before Drop Pass scan.", { tripWorkerStatus, movementStage });
        }
        assertAssignedDriverForTrip({ trip, scanner });
        if (trip?.isRouteTrip) {
            assertRouteStopIntegrity({ job, task, trip, tripWorker, stop, stopNo, stage });
        }
        return;
    }

    if (stage === "SUPERVISOR_SITE_VERIFY") {
        if (scanner) await assertAssignedSupervisorForScan({ job, scanner });
        if (dispatchMode === "TRANSPORT" && trip?.isRouteTrip) {
            assertRouteStopIntegrity({ job, task, trip, tripWorker, stop, stopNo, stage });
            if (!["DROPPED_AT_SITE"].includes(tripWorkerStatus) && movementStage !== "DROPPED_AT_SITE") {
                throw makeStageError("Driver has not dropped this worker at the assigned route stop yet.", {
                    tripWorkerStatus,
                    movementStage,
                    routeCode: trip.routeCode || "",
                    routeStopNo: stopNo,
                });
            }
        }
        const siteReady = dispatchMode === "TRANSPORT"
            ? readinessStatus === "DROPPED_AT_SITE" || movementStage === "DROPPED_AT_SITE"
            : readinessStatus === "LEFT_STATION" || movementStage === "LEFT_STATION";
        if (!siteReady && movementStage !== "SITE_VERIFIED_BY_SUPERVISOR") {
            throw makeStageError("Worker has not reached the site handover stage yet.", { dispatchMode, readinessStatus, movementStage });
        }
    }
}

export async function generateWorkerScanToken({ workerJobId, workerId, stage, workerLocation, deviceId = "" }) {
    const normalizedStage = normalizeStage(stage);
    const location = makeLocation(workerLocation);
    const job = await resolveWorkerJob({ workerJobId, workerId });
    await assertWorkerStageCanProceed({ job, stage: normalizedStage });
    const { targetLocation } = await resolveTargetLocation({
        job,
        stage: normalizedStage,
        workerLocation: location,
    });
    const scanContext = await getWorkerRouteScanContext(job).catch(() => ({}));

    await WorkerScanToken.updateMany(
        {
            workerJobId: job._id,
            stage: normalizedStage,
            status: "ACTIVE",
        },
        {
            $set: {
                status: "EXPIRED",
                revokedAt: new Date(),
            },
        }
    );

    const rawToken = createRawToken();
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + TOKEN_TTL_SECONDS * 1000);

    const tokenDoc = await WorkerScanToken.create({
        workerJobId: job._id,
        workerId: job.workerId,
        workOrderId: job.workOrderId || null,
        poolId: job.poolId || null,
        stage: normalizedStage,
        tokenHash,
        tokenPreview: rawToken.slice(-8).toUpperCase(),
        nonce: crypto.randomBytes(8).toString("hex"),
        expiresAt,
        workerLocation: location,
        targetLocation,
        issuedBy: {
            source: "WORKER_APP",
            deviceId: String(deviceId || ""),
        },
    });

    return {
        token: rawToken,
        tokenPreview: tokenDoc.tokenPreview,
        expiresAt,
        ttlSeconds: TOKEN_TTL_SECONDS,
        stage: normalizedStage,
        workerJobId: String(job._id),
        targetLocation,
        qrPayload: JSON.stringify({
            v: 1,
            type: "WARKR_WORKER_SCAN",
            token: rawToken,
            stage: normalizedStage,
            workerJobId: String(job._id),
            exp: expiresAt.toISOString(),
            routePlanId: scanContext?.routePlanId ? String(scanContext.routePlanId) : undefined,
            routeCode: scanContext?.routeCode || undefined,
            routeStopNo: scanContext?.routeStopNo || undefined,
            stopNo: scanContext?.stopNo || undefined,
            dispatchPlanId: scanContext?.dispatchPlanId ? String(scanContext.dispatchPlanId) : undefined,
            readinessTaskId: scanContext?.readinessTaskId ? String(scanContext.readinessTaskId) : undefined,
            transportTripId: scanContext?.transportTripId ? String(scanContext.transportTripId) : undefined,
            vehicleNumber: scanContext?.vehicleNumber || undefined,
        }),
    };
}

async function rejectScan({ tokenDoc = null, stage, scanner, scannerLocation, workerLocation, targetLocation, reason, metadata = {} }) {
    await WorkerScanEvent.create({
        workerJobId: tokenDoc?.workerJobId || metadata.workerJobId || new mongoose.Types.ObjectId(),
        workerId: tokenDoc?.workerId || metadata.workerId || new mongoose.Types.ObjectId(),
        workOrderId: tokenDoc?.workOrderId || null,
        poolId: tokenDoc?.poolId || null,
        tokenId: tokenDoc?._id || null,
        stage: stage || tokenDoc?.stage || "STATION_VERIFY",
        scanner,
        scannerLocation,
        workerLocation,
        targetLocation,
        status: "REJECTED",
        reason,
        metadata: {
            ...(metadata || {}),
            scanContext: tokenDoc?.scanContext || metadata?.scanContext || {},
        },
    }).catch(() => null);

    const err = new Error(reason);
    err.statusCode = 400;
    err.details = metadata;
    throw err;
}


function calculateLabourTaskSummary(workers = []) {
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
        const status = String(worker.status || "PENDING").toUpperCase();
        if (status === "PENDING") summary.pendingCount += 1;
        if (status === "READY_AT_STATION") summary.readyCount += 1;
        if (status === "VERIFIED_AT_STATION") summary.verifiedCount += 1;
        if (status === "LATE") summary.lateCount += 1;
        if (status === "MISSING") summary.missingCount += 1;
        if (status === "LEFT_STATION") summary.leftStationCount += 1;
        if (status === "BOARDED_VEHICLE") summary.boardedCount += 1;
        if (status === "IN_TRANSIT") summary.inTransitCount += 1;
        if (status === "DROPPED_AT_SITE") summary.droppedCount += 1;
    }

    return summary;
}

function calculateLabourTaskStatus(task) {
    const summary = calculateLabourTaskSummary(task.workers || []);
    if (task.dispatchMode === "ATTENTION_REQUIRED") return "ATTENTION_REQUIRED";
    if (summary.droppedCount > 0) return "DROPPED_AT_SITE";
    if (summary.inTransitCount > 0) return "IN_TRANSIT";
    if (summary.leftStationCount > 0) return "DISPATCH_STARTED";
    if (summary.boardedCount > 0) return "BOARDING_STARTED";
    if (summary.missingCount > 0) return "MISSING_WORKERS";
    if (summary.totalWorkers > 0 && summary.pendingCount === 0 && summary.lateCount === 0) return "READY_TO_LEAVE";
    if (summary.readyCount > 0 || summary.verifiedCount > 0 || summary.lateCount > 0) return "PARTIAL_READY";
    return "PENDING";
}

function scanStageToReadinessStatus(stage) {
    if (stage === "STATION_VERIFY") return "VERIFIED_AT_STATION";
    if (stage === "BOARDING_VERIFY") return "BOARDED_VEHICLE";
    return null;
}

async function applyAcceptedScanSideEffects({ tokenDoc, stage, scanner, event }) {
    const now = new Date();
    const scanContext = tokenDoc?.scanContext || {};
    const readinessStatus = scanStageToReadinessStatus(stage);

    if (readinessStatus) {
        const task = await LabourReadinessTask.findOne({
            isActive: true,
            "workers.workerJobId": tokenDoc.workerJobId,
        });

        if (task) {
            const worker = task.workers.find((item) => String(item.workerJobId) === String(tokenDoc.workerJobId));
            if (worker && !["LEFT_STATION", "CANCELLED", "MISSING"].includes(worker.status)) {
                worker.status = readinessStatus;
                worker.lastUpdatedBy = scanner?.staffId || null;
                if (stage === "STATION_VERIFY") {
                    worker.verifiedAt = worker.verifiedAt || now;
                    worker.readyAt = worker.readyAt || now;
                }
                if (stage === "BOARDING_VERIFY") {
                    worker.readyAt = worker.readyAt || now;
                    worker.boardingVerifiedAt = worker.boardingVerifiedAt || now;
                    worker.note = worker.note || "Boarding scan completed.";
                }

                task.startedAt = task.startedAt || now;
                task.readyMarkedAt = task.readyMarkedAt || now;
                task.summary = calculateLabourTaskSummary(task.workers);
                task.status = calculateLabourTaskStatus(task);
                await task.save();

                await ExecutionStationGroup.updateOne(
                    { _id: task.stationGroupId, "groupedWorkers.workerJobId": tokenDoc.workerJobId },
                    {
                        $set: {
                            "groupedWorkers.$.stationDispatchStatus": readinessStatus,
                        },
                    }
                ).catch(() => null);
            }
        }
    }

    const movementPatch = {
        "opsMovement.lastScanStage": stage,
        "opsMovement.lastScanEventId": event?._id || null,
        "opsMovement.updatedAt": now,
    };

    if (scanContext?.routePlanId) movementPatch["opsMovement.routePlanId"] = scanContext.routePlanId;
    if (scanContext?.routeCode) movementPatch["opsMovement.routeCode"] = scanContext.routeCode;
    if (scanContext?.routeStopNo) movementPatch["opsMovement.routeStopNo"] = scanContext.routeStopNo;
    if (scanContext?.batchKey) movementPatch["opsMovement.batchKey"] = scanContext.batchKey;
    if (scanContext?.dispatchPlanId) movementPatch["opsMovement.dispatchPlanId"] = scanContext.dispatchPlanId;
    if (scanContext?.readinessTaskId) movementPatch["opsMovement.readinessTaskId"] = scanContext.readinessTaskId;
    if (scanContext?.transportTripId) movementPatch["opsMovement.transportTripId"] = scanContext.transportTripId;

    if (stage === "STATION_VERIFY") {
        movementPatch["opsMovement.currentStage"] = "VERIFIED_AT_STATION";
        movementPatch["opsMovement.stationVerifiedAt"] = now;
    }
    if (stage === "BOARDING_VERIFY") {
        movementPatch["opsMovement.dispatchMode"] = "TRANSPORT";
        movementPatch["opsMovement.currentStage"] = "BOARDED_VEHICLE";
        movementPatch["opsMovement.boardingVerifiedAt"] = now;
        movementPatch["ui.nextStep"] = {
            type: "WAIT_LABOUR_RELEASE",
            label: "Wait for Labour Incharge to release vehicle",
            lockedUntil: "LABOUR_LEFT_STATION",
        };
    }
    if (stage === "DROP_VERIFY") {
        movementPatch["opsMovement.dispatchMode"] = "TRANSPORT";
        movementPatch["opsMovement.currentStage"] = "DROPPED_AT_SITE";
        movementPatch["opsMovement.droppedAtSiteAt"] = now;
        movementPatch["ui.nextStep"] = {
            type: "SITE_PASS",
            label: "Show Site Pass to Supervisor",
            lockedUntil: "SUPERVISOR_SITE_VERIFY",
        };
    }
    if (stage === "SUPERVISOR_SITE_VERIFY") {
        movementPatch["opsMovement.currentStage"] = "SITE_VERIFIED_BY_SUPERVISOR";
        movementPatch["opsMovement.supervisorSiteVerifiedAt"] = now;
        movementPatch["opsMovement.siteCheckInUnlockedAt"] = now;
        movementPatch["opsMovement.siteVerifiedBy"] = scanner?.staffId || null;
        movementPatch["ui.canMarkReached"] = true;
        movementPatch["ui.canCheckIn"] = false;
        movementPatch["ui.nextStep"] = {
            type: "SITE_CHECK_IN",
            label: "Start site check-in",
            unlockedAt: now,
        };
    }

    await WorkerJob.updateOne({ _id: tokenDoc.workerJobId }, { $set: movementPatch }).catch(() => null);

    if (["BOARDING_VERIFY", "DROP_VERIFY"].includes(stage)) {
        await updateTransportTripAfterScan({
            workerJobId: tokenDoc.workerJobId,
            stage,
            event,
            scanner,
            scanContext,
        }).catch(() => null);
    }

    if (stage === "SUPERVISOR_SITE_VERIFY") {
        await applySupervisorSiteVerified({
            workerJobId: tokenDoc.workerJobId,
            scanner,
            scanEventId: event?._id || null,
            scanContext,
        }).catch(() => null);
    }
}

export async function verifyWorkerScanToken({ token, stage, scanner, scannerLocation }) {
    const normalizedStage = normalizeStage(stage);
    const scannerLoc = makeLocation(scannerLocation);
    const scannerRole = normalizeRole(scanner?.role);
    const config = STAGE_CONFIG[normalizedStage];

    if (!config.allowedRoles.includes(scannerRole)) {
        return rejectScan({
            stage: normalizedStage,
            scanner: { ...scanner, role: scannerRole },
            scannerLocation: scannerLoc,
            reason: "Scanner role is not allowed for this scan stage.",
            metadata: { allowedRoles: config.allowedRoles, scannerRole },
        });
    }

    const tokenHash = hashToken(token);
    const tokenDoc = await WorkerScanToken.findOne({ tokenHash });

    if (!tokenDoc) {
        return rejectScan({
            stage: normalizedStage,
            scanner: { ...scanner, role: scannerRole },
            scannerLocation: scannerLoc,
            reason: "Invalid or expired scan code.",
        });
    }

    if (tokenDoc.stage !== normalizedStage) {
        return rejectScan({
            tokenDoc,
            stage: normalizedStage,
            scanner: { ...scanner, role: scannerRole },
            scannerLocation: scannerLoc,
            reason: "This scan code is for a different stage.",
            metadata: { expectedStage: tokenDoc.stage, receivedStage: normalizedStage },
        });
    }

    if (tokenDoc.status !== "ACTIVE") {
        return rejectScan({
            tokenDoc,
            scanner: { ...scanner, role: scannerRole },
            scannerLocation: scannerLoc,
            reason: "This scan code has already been used or expired.",
            metadata: { status: tokenDoc.status },
        });
    }

    if (new Date(tokenDoc.expiresAt).getTime() < Date.now()) {
        tokenDoc.status = "EXPIRED";
        tokenDoc.revokedAt = new Date();
        await tokenDoc.save();
        return rejectScan({
            tokenDoc,
            scanner: { ...scanner, role: scannerRole },
            scannerLocation: scannerLoc,
            reason: "This scan code has expired. Ask the worker to show a fresh QR.",
        });
    }

    const scanJob = await WorkerJob.findById(tokenDoc.workerJobId).lean();
    if (!scanJob) {
        return rejectScan({
            tokenDoc,
            scanner: { ...scanner, role: scannerRole },
            scannerLocation: scannerLoc,
            reason: "Assigned WorkerJob not found for this scan.",
        });
    }

    try {
        await assertWorkerStageCanProceed({ job: scanJob, stage: normalizedStage, scanner: { ...scanner, role: scannerRole } });
    } catch (error) {
        return rejectScan({
            tokenDoc,
            scanner: { ...scanner, role: scannerRole },
            scannerLocation: scannerLoc,
            reason: error.message,
            metadata: error.details || {},
        });
    }

    const targetLocation = tokenDoc.targetLocation || {};
    const workerLocation = tokenDoc.workerLocation || {};
    const scannerToWorkerM = haversineMeters(scannerLoc, workerLocation);
    const scannerToTargetM = haversineMeters(scannerLoc, targetLocation);
    const workerToTargetM = haversineMeters(workerLocation, targetLocation);

    if (!Number.isFinite(scannerToWorkerM) || scannerToWorkerM > MAX_WORKER_SCANNER_DISTANCE_M) {
        return rejectScan({
            tokenDoc,
            scanner: { ...scanner, role: scannerRole },
            scannerLocation: scannerLoc,
            workerLocation,
            targetLocation,
            reason: "Worker phone and scanner phone are not at the same location.",
            metadata: { scannerToWorkerM, maxDistanceM: MAX_WORKER_SCANNER_DISTANCE_M },
        });
    }

    const targetRadiusM = toNumber(targetLocation.radiusM, config.targetRadiusM) || config.targetRadiusM;
    if (!Number.isFinite(scannerToTargetM) || scannerToTargetM > targetRadiusM) {
        return rejectScan({
            tokenDoc,
            scanner: { ...scanner, role: scannerRole },
            scannerLocation: scannerLoc,
            workerLocation,
            targetLocation,
            reason: "Scanner is not near the required station/site location.",
            metadata: { scannerToTargetM, targetRadiusM },
        });
    }

    tokenDoc.status = "USED";
    tokenDoc.usedAt = new Date();
    await tokenDoc.save();

    const event = await WorkerScanEvent.create({
        workerJobId: tokenDoc.workerJobId,
        workerId: tokenDoc.workerId,
        workOrderId: tokenDoc.workOrderId || null,
        poolId: tokenDoc.poolId || null,
        tokenId: tokenDoc._id,
        stage: normalizedStage,
        scanner: {
            staffId: scanner?.staffId || null,
            role: scannerRole,
            name: scanner?.name || "",
        },
        scannerLocation: scannerLoc,
        workerLocation,
        targetLocation,
        distances: {
            scannerToWorkerM,
            scannerToTargetM,
            workerToTargetM,
        },
        status: "ACCEPTED",
        reason: "SCAN_ACCEPTED",
        metadata: {
            scanContext: tokenDoc.scanContext || {},
            routeStrictness: normalizedStage === "DROP_VERIFY" || normalizedStage === "SUPERVISOR_SITE_VERIFY"
                ? "OPS14J_STOP_WISE_ENFORCED"
                : "OPS14J_CONTEXT_AUDITED",
        },
    });

    await applyAcceptedScanSideEffects({
        tokenDoc,
        stage: normalizedStage,
        scanner: { ...scanner, role: scannerRole },
        event,
    });

    return {
        success: true,
        event,
        workerJobId: tokenDoc.workerJobId,
        workerId: tokenDoc.workerId,
        workOrderId: tokenDoc.workOrderId,
        poolId: tokenDoc.poolId,
        stage: normalizedStage,
        distances: {
            scannerToWorkerM,
            scannerToTargetM,
            workerToTargetM,
        },
        targetLocation,
    };
}

export async function getWorkerScanHistory({ workerJobId, workerId = null }) {
    const query = { workerJobId };
    if (workerId) query.workerId = workerId;

    return WorkerScanEvent.find(query).sort({ createdAt: -1 }).lean();
}

export function getScanStageConfig() {
    return STAGE_CONFIG;
}
