import mongoose from "mongoose";
import TransportRoutePlan from "../../models/operations/TransportRoutePlan.js";
import ExecutionDispatchPlan from "../../models/operations/ExecutionDispatchPlan.js";
import ExecutionStationGroup from "../../models/operations/ExecutionStationGroup.js";
import OperationExecutionPlan from "../../models/operations/OperationExecutionPlan.js";
import LabourReadinessTask from "../../models/operations/LabourReadinessTask.js";
import {
    markTransportVehicleRouteAssignment,
    pickBestTransportVehicle,
} from "./transportFleet.service.js";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DEFAULT_MAX_STOPS_PER_ROUTE = 5;
const DEFAULT_BEARING_BUCKET_DEGREES = 60;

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

function compactObjectIds(values = []) {
    const seen = new Set();
    const ids = [];
    for (const value of values) {
        const id = asObjectId(value);
        if (!id) continue;
        const key = String(id);
        if (seen.has(key)) continue;
        seen.add(key);
        ids.push(id);
    }
    return ids;
}

function minDate(values = []) {
    const dates = values.map((value) => (value ? new Date(value) : null)).filter((date) => date && !Number.isNaN(date.getTime()));
    if (!dates.length) return null;
    return new Date(Math.min(...dates.map((date) => date.getTime())));
}

function maxDate(values = []) {
    const dates = values.map((value) => (value ? new Date(value) : null)).filter((date) => date && !Number.isNaN(date.getTime()));
    if (!dates.length) return null;
    return new Date(Math.max(...dates.map((date) => date.getTime())));
}

function addMinutes(date, minutes) {
    if (!date) return null;
    return new Date(new Date(date).getTime() + Number(minutes || 0) * 60 * 1000);
}

function getISTParts(date) {
    const base = date ? new Date(date) : new Date();
    const shifted = new Date(base.getTime() + IST_OFFSET_MS);
    return {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth() + 1,
        day: shifted.getUTCDate(),
        hour: shifted.getUTCHours(),
        minute: shifted.getUTCMinutes(),
    };
}

function pad2(value) {
    return String(value).padStart(2, "0");
}

function inferExecutionDateKey(dispatchPlan = {}) {
    if (dispatchPlan.executionDateKey) return cleanText(dispatchPlan.executionDateKey);
    const date = dispatchPlan.schedule?.targetPickupAt || dispatchPlan.schedule?.targetReadyAt || dispatchPlan.schedule?.shiftStartAt || dispatchPlan.createdAt || new Date();
    const parts = getISTParts(date);
    return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

function inferBatchKey(dispatchPlan = {}) {
    const existing = cleanUpper(dispatchPlan.batchKey);
    // OPS-14C: legacy records normally have MORNING. Convert generic MORNING to an actual pickup batch.
    if (existing && existing !== "MORNING" && existing !== "DEFAULT") return existing;
    const date = dispatchPlan.schedule?.targetPickupAt || dispatchPlan.schedule?.targetReadyAt || dispatchPlan.schedule?.shiftStartAt || dispatchPlan.createdAt || new Date();
    const { hour, minute } = getISTParts(date);
    const roundedHour = minute >= 45 ? hour + 1 : hour;
    return `BATCH_${pad2(roundedHour)}00`;
}

function isValidCoordinate(lat, lng) {
    const latitude = Number(lat);
    const longitude = Number(lng);
    return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}

function bearingDegrees(from = {}, to = {}) {
    if (!isValidCoordinate(from.latitude, from.longitude) || !isValidCoordinate(to.latitude, to.longitude)) return null;
    const lat1 = (Number(from.latitude) * Math.PI) / 180;
    const lat2 = (Number(to.latitude) * Math.PI) / 180;
    const dLng = ((Number(to.longitude) - Number(from.longitude)) * Math.PI) / 180;
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function bearingBucket(dispatchPlan = {}, bucketSize = DEFAULT_BEARING_BUCKET_DEGREES) {
    const bearing = bearingDegrees(dispatchPlan.stationSnapshot || {}, dispatchPlan.siteSnapshot || {});
    if (bearing === null) return "NO_GEO";
    return `BRG_${Math.floor(bearing / bucketSize) * bucketSize}`;
}

function distanceForSort(dispatchPlan = {}) {
    return toNumber(dispatchPlan.distance?.estimatedRouteMeters, toNumber(dispatchPlan.distance?.straightLineMeters, 0));
}

function routePrefix(stationKey, executionDateKey, batchKey, bucketKey) {
    const cleanDate = cleanUpper(executionDateKey).replace(/[^A-Z0-9]/g, "");
    const cleanBatch = cleanUpper(batchKey).replace(/[^A-Z0-9]/g, "");
    const cleanBucket = cleanUpper(bucketKey).replace(/[^A-Z0-9]/g, "");
    return `${cleanUpper(stationKey || "STATION")}-${cleanDate}-${cleanBatch}-${cleanBucket}`;
}

function formatRouteCode(prefix, sequenceNo) {
    return `${prefix}-R${String(sequenceNo).padStart(2, "0")}`;
}

function toRouteWorker(worker = {}, dispatchPlan = {}, stopNo = 1) {
    return {
        workerJobId: worker.workerJobId || null,
        workerId: worker.workerId || null,
        workOrderId: dispatchPlan.workOrderId || worker.workOrderId || null,
        dispatchPlanId: dispatchPlan._id || null,
        stopNo,
        workerSnapshot: {
            fullName: cleanText(worker.workerSnapshot?.fullName || worker.fullName),
            mobile: cleanText(worker.workerSnapshot?.mobile || worker.mobile),
            role: cleanText(worker.workerSnapshot?.role || worker.roleKey),
            skillCategory: cleanText(worker.workerSnapshot?.skillCategory || worker.skillCategory),
        },
        status: "PENDING_BOARDING",
    };
}

async function buildStops(dispatchPlans = []) {
    const groupIds = compactObjectIds(dispatchPlans.map((plan) => plan.stationGroupId));
    const groups = groupIds.length
        ? await ExecutionStationGroup.find({ _id: { $in: groupIds }, isActive: true }).lean()
        : [];
    const groupById = new Map(groups.map((group) => [String(group._id), group]));

    return dispatchPlans.map((plan, index) => {
        const stopNo = index + 1;
        const group = groupById.get(String(plan.stationGroupId || ""));
        const groupWorkers = Array.isArray(group?.groupedWorkers) ? group.groupedWorkers : [];
        const workers = groupWorkers.map((worker) => toRouteWorker(worker, plan, stopNo));
        return {
            stopNo,
            workOrderId: plan.workOrderId || null,
            poolId: plan.poolId || null,
            stationGroupId: plan.stationGroupId || null,
            dispatchPlanId: plan._id || null,
            siteSnapshot: plan.siteSnapshot || {},
            workerCount: Number(plan.workerCount || workers.length || 0),
            estimatedArrivalAt: plan.schedule?.targetArrivalAt || null,
            estimatedDropAt: plan.schedule?.targetDropAt || plan.schedule?.targetArrivalAt || null,
            workers,
            status: stopNo === 1 ? "NEXT_STOP" : "PENDING",
        };
    });
}

function summarizeRoute(stops = []) {
    const workers = stops.flatMap((stop) => stop.workers || []);
    return {
        totalStops: stops.length,
        totalWorkers: stops.reduce((sum, stop) => sum + Number(stop.workerCount || 0), 0),
        boardedCount: workers.filter((worker) => worker.status === "BOARDED_VEHICLE").length,
        droppedCount: workers.filter((worker) => worker.status === "DROPPED_AT_STOP").length,
        missingCount: workers.filter((worker) => worker.status === "MISSING").length,
    };
}

function collectRouteIds(dispatchPlans = []) {
    return {
        executionPlanIds: compactObjectIds(dispatchPlans.map((plan) => plan.executionPlanId)),
        workOrderIds: compactObjectIds(dispatchPlans.map((plan) => plan.workOrderId)),
        poolIds: compactObjectIds(dispatchPlans.map((plan) => plan.poolId)),
        dispatchPlanIds: compactObjectIds(dispatchPlans.map((plan) => plan._id)),
    };
}

function buildCapacityDecision(vehiclePick = {}, totalWorkers = 0) {
    const snapshot = vehiclePick?.assignmentSnapshot || {};
    const decision = vehiclePick?.capacityDecision || {};
    return {
        assignedWorkerCount: Number(totalWorkers || 0),
        usableCapacity: Number(snapshot.usableCapacity || vehiclePick?.vehicle?.capacity?.usableCapacity || 0),
        seatingCapacity: Number(snapshot.seatingCapacity || vehiclePick?.vehicle?.capacity?.seatingCapacity || 0),
        overflowCapacity: Number(snapshot.overflowCapacity || vehiclePick?.vehicle?.capacity?.overflowCapacity || 0),
        capacityMode: decision.capacityMode || snapshot.capacityMode || "UNKNOWN",
        overflowWorkers: Number(decision.overflowWorkers || snapshot.overflowWorkers || 0),
        splitReason: cleanText(decision.splitReason),
    };
}

function buildDriverSnapshot(vehicleSnapshot = {}) {
    return {
        staffId: vehicleSnapshot.driverStaffId || null,
        name: cleanText(vehicleSnapshot.driverName),
        mobile: cleanText(vehicleSnapshot.driverMobile),
        role: "TRANSPORT_DRIVER",
    };
}

function planWorkerCount(plan = {}) {
    return Math.max(0, toNumber(plan.workerCount, 0));
}

function sumPlanWorkers(plans = []) {
    return plans.reduce((sum, plan) => sum + planWorkerCount(plan), 0);
}

function vehicleIdKeyFromPick(vehiclePick = {}) {
    const vehicleId = vehiclePick?.assignmentSnapshot?.vehicleId || vehiclePick?.vehicle?._id;
    return vehicleId ? String(vehicleId) : "";
}

function driverIdKeyFromVehicleSnapshot(vehicleSnapshot = {}) {
    const driverId = vehicleSnapshot?.driverStaffId || vehicleSnapshot?.staffId;
    return driverId ? String(driverId) : "";
}

function routePlanIdSet(values = []) {
    return new Set((values || []).map((value) => String(value || "")).filter(Boolean));
}

function objectIdStringSet(values = []) {
    const set = new Set();
    for (const value of values || []) {
        const id = value?._id || value;
        if (id) set.add(String(id));
    }
    return set;
}

function dateOrNull(value) {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function routeScheduleFromPlans(plans = [], { returnBufferMinutes = 20, fallbackDurationMinutes = 60 } = {}) {
    const targetReadyAt = minDate(plans.map((plan) => plan.schedule?.targetReadyAt));
    const targetPickupAt = minDate(plans.map((plan) => plan.schedule?.targetPickupAt));
    const targetLeaveAt = minDate(plans.map((plan) => plan.schedule?.targetLeaveAt));
    const targetFirstDropAt = minDate(plans.map((plan) => plan.schedule?.targetDropAt || plan.schedule?.targetArrivalAt));
    const targetLastDropAt = maxDate(plans.map((plan) => plan.schedule?.targetDropAt || plan.schedule?.targetArrivalAt));
    const startAt = targetPickupAt || targetReadyAt || targetLeaveAt || minDate(plans.map((plan) => plan.createdAt)) || new Date();
    const estimatedReturnAt = targetLastDropAt ? addMinutes(targetLastDropAt, returnBufferMinutes) : addMinutes(startAt, fallbackDurationMinutes);
    const endAt = estimatedReturnAt || targetLastDropAt || addMinutes(startAt, fallbackDurationMinutes);

    return {
        targetReadyAt,
        targetPickupAt,
        targetLeaveAt,
        targetFirstDropAt,
        targetLastDropAt,
        estimatedReturnAt: endAt,
        timelineStartAt: startAt,
        timelineEndAt: endAt,
    };
}

function rangesOverlap(startA, endA, startB, endB, bufferMinutes = 0) {
    const aStart = dateOrNull(startA);
    const aEnd = dateOrNull(endA);
    const bStart = dateOrNull(startB);
    const bEnd = dateOrNull(endB);
    if (!aStart || !aEnd || !bStart || !bEnd) return false;
    const bufferMs = Math.max(0, Number(bufferMinutes || 0)) * 60 * 1000;
    return aStart.getTime() < bEnd.getTime() + bufferMs && bStart.getTime() < aEnd.getTime() + bufferMs;
}

function routePlanWindow(routePlan = {}) {
    const startAt = dateOrNull(routePlan.schedule?.targetPickupAt)
        || dateOrNull(routePlan.schedule?.targetReadyAt)
        || dateOrNull(routePlan.schedule?.targetLeaveAt)
        || dateOrNull(routePlan.createdAt);
    const endAt = dateOrNull(routePlan.schedule?.estimatedReturnAt)
        || dateOrNull(routePlan.schedule?.targetLastDropAt)
        || dateOrNull(routePlan.schedule?.targetFirstDropAt)
        || (startAt ? addMinutes(startAt, 60) : null);
    return { startAt, endAt };
}

async function findBusyTransportResources({
    stationKey,
    executionDateKey,
    startAt,
    endAt,
    ignoreDispatchPlanIds = [],
    ignoreRoutePlanIds = [],
    turnaroundBufferMinutes = 10,
} = {}) {
    const start = dateOrNull(startAt);
    const end = dateOrNull(endAt);
    if (!stationKey || !executionDateKey || !start || !end) {
        return { vehicleIds: [], driverIds: [], conflicts: [] };
    }

    const ignoredDispatchIds = objectIdStringSet(ignoreDispatchPlanIds);
    const ignoredRouteIds = routePlanIdSet(ignoreRoutePlanIds);
    const activeRouteStatuses = ["PLANNED", "READY_FOR_BOARDING", "BOARDING_STARTED", "IN_TRANSIT", "PARTIAL_DROPPED"];
    const existingRoutes = await TransportRoutePlan.find({
        isActive: true,
        stationKey: cleanUpper(stationKey),
        executionDateKey: cleanText(executionDateKey),
        status: { $in: activeRouteStatuses },
    }, {
        routeCode: 1,
        dispatchPlanIds: 1,
        assignedVehicle: 1,
        assignedDriver: 1,
        schedule: 1,
        status: 1,
    }).lean();

    const busyVehicleIds = new Set();
    const busyDriverIds = new Set();
    const conflicts = [];

    for (const route of existingRoutes) {
        if (ignoredRouteIds.has(String(route._id))) continue;
        const routeDispatchIds = objectIdStringSet(route.dispatchPlanIds || []);
        const sameDemand = [...routeDispatchIds].some((id) => ignoredDispatchIds.has(id));
        if (sameDemand) continue;

        const window = routePlanWindow(route);
        if (!rangesOverlap(start, end, window.startAt, window.endAt, turnaroundBufferMinutes)) continue;

        const vehicleId = route.assignedVehicle?.vehicleId ? String(route.assignedVehicle.vehicleId) : "";
        const driverId = route.assignedDriver?.staffId ? String(route.assignedDriver.staffId) : driverIdKeyFromVehicleSnapshot(route.assignedVehicle || {});
        if (vehicleId) busyVehicleIds.add(vehicleId);
        if (driverId) busyDriverIds.add(driverId);
        conflicts.push({
            routePlanId: route._id,
            routeCode: route.routeCode,
            vehicleId: route.assignedVehicle?.vehicleId || null,
            vehicleNumber: route.assignedVehicle?.vehicleNumber || "",
            driverStaffId: route.assignedDriver?.staffId || route.assignedVehicle?.driverStaffId || null,
            driverName: route.assignedDriver?.name || route.assignedVehicle?.driverName || "",
            startAt: window.startAt,
            endAt: window.endAt,
            status: route.status,
        });
    }

    return { vehicleIds: [...busyVehicleIds], driverIds: [...busyDriverIds], conflicts };
}

async function buildCapacityOptimizedChunks(group = {}, options = {}) {
    const maxStops = Math.max(1, Number(options.maxStopsPerRoute || DEFAULT_MAX_STOPS_PER_ROUTE));
    const returnBufferMinutes = Math.max(0, Number(options.returnBufferMinutes || 20));
    const turnaroundBufferMinutes = Math.max(0, Number(options.turnaroundBufferMinutes || 10));
    const plans = Array.isArray(group.plans) ? group.plans : [];
    const chunks = [];
    const usedVehicleIds = new Set();
    let cursor = 0;

    while (cursor < plans.length) {
        const chunk = [];
        let selectedPick = null;
        let selectedWorkerCount = 0;
        let selectedSchedule = null;
        let selectedTimeline = null;

        while (cursor < plans.length && chunk.length < maxStops) {
            const tentative = [...chunk, plans[cursor]];
            const tentativeWorkerCount = sumPlanWorkers(tentative);
            const firstPlan = tentative[0] || {};
            const tentativeSchedule = routeScheduleFromPlans(tentative, { returnBufferMinutes });
            const busyResources = await findBusyTransportResources({
                stationKey: group.stationKey,
                executionDateKey: group.executionDateKey,
                startAt: tentativeSchedule.timelineStartAt,
                endAt: tentativeSchedule.timelineEndAt,
                ignoreDispatchPlanIds: tentative.map((plan) => plan._id),
                turnaroundBufferMinutes,
            });
            const pick = await pickBestTransportVehicle({
                stationId: firstPlan.stationId,
                stationKey: group.stationKey,
                workerCount: tentativeWorkerCount,
                batchKey: group.batchKey,
                excludeVehicleIds: [...usedVehicleIds, ...busyResources.vehicleIds],
                excludeDriverStaffIds: busyResources.driverIds,
            }).catch((error) => ({ success: false, error: error.message, checked: 0 }));

            if (pick?.assignmentSnapshot?.vehicleNumber) {
                chunk.push(plans[cursor]);
                selectedPick = pick;
                selectedWorkerCount = tentativeWorkerCount;
                selectedSchedule = tentativeSchedule;
                selectedTimeline = {
                    timelineStartAt: tentativeSchedule.timelineStartAt,
                    timelineEndAt: tentativeSchedule.timelineEndAt,
                    excludedVehicleCount: busyResources.vehicleIds.length,
                    excludedDriverCount: busyResources.driverIds.length,
                    conflictCount: busyResources.conflicts.length,
                    turnaroundBufferMinutes,
                };
                cursor += 1;
                continue;
            }

            // If even a single site cannot fit any non-conflicting vehicle, keep the single-site route
            // as ATTENTION_REQUIRED instead of losing the demand.
            if (!chunk.length) {
                chunk.push(plans[cursor]);
                selectedPick = pick;
                selectedWorkerCount = tentativeWorkerCount;
                selectedSchedule = tentativeSchedule;
                selectedTimeline = {
                    timelineStartAt: tentativeSchedule.timelineStartAt,
                    timelineEndAt: tentativeSchedule.timelineEndAt,
                    excludedVehicleCount: busyResources.vehicleIds.length,
                    excludedDriverCount: busyResources.driverIds.length,
                    conflictCount: busyResources.conflicts.length,
                    turnaroundBufferMinutes,
                    warnings: busyResources.conflicts.length
                        ? ["No free vehicle/driver was found because all suitable resources overlap another active route window."]
                        : [],
                };
                cursor += 1;
            }
            break;
        }

        if (!chunk.length) break;
        const vehicleKey = vehicleIdKeyFromPick(selectedPick);
        if (vehicleKey) usedVehicleIds.add(vehicleKey);
        chunks.push({
            plans: chunk,
            vehiclePick: selectedPick,
            workerCount: selectedWorkerCount || sumPlanWorkers(chunk),
            schedule: selectedSchedule || routeScheduleFromPlans(chunk, { returnBufferMinutes }),
            timelineInfo: selectedTimeline || {},
            splitReason: chunks.length > 0 ? "Capacity/timeline split: the previous vehicle route reached capacity, stop limit, or time-window limit." : "",
        });
    }

    const isSplit = chunks.length > 1;
    return chunks.map((chunk, index) => ({
        ...chunk,
        splitInfo: {
            isSplit,
            splitGroupKey: `${group.stationKey}|${group.executionDateKey}|${group.batchKey}|${group.bucketKey}`,
            splitSequence: index + 1,
            splitCount: chunks.length,
            reason: isSplit ? "OPS-14E split this route bucket by vehicle capacity, stop limit, or time-window availability." : "",
        },
    }));
}

function groupDispatchPlans(dispatchPlans = [], options = {}) {
    const groups = new Map();
    const bucketSize = Number(options.bearingBucketDegrees || DEFAULT_BEARING_BUCKET_DEGREES);
    for (const plan of dispatchPlans) {
        const stationKey = cleanUpper(plan.stationKey, "UNASSIGNED");
        const executionDateKey = inferExecutionDateKey(plan);
        const batchKey = inferBatchKey(plan);
        const bucketKey = bearingBucket(plan, bucketSize);
        const key = `${stationKey}|${executionDateKey}|${batchKey}|${bucketKey}`;
        if (!groups.has(key)) groups.set(key, { stationKey, executionDateKey, batchKey, bucketKey, plans: [] });
        groups.get(key).plans.push(plan);
    }
    return [...groups.values()].map((group) => ({
        ...group,
        plans: group.plans.sort((a, b) => {
            const pickupA = a.schedule?.targetPickupAt ? new Date(a.schedule.targetPickupAt).getTime() : 0;
            const pickupB = b.schedule?.targetPickupAt ? new Date(b.schedule.targetPickupAt).getTime() : 0;
            if (pickupA !== pickupB) return pickupA - pickupB;
            return distanceForSort(a) - distanceForSort(b);
        }),
    }));
}

function buildDispatchQuery({ workOrderId, poolId, executionPlanId, includeAssigned = true } = {}) {
    const query = {
        isActive: true,
        dispatchMode: "TRANSPORT",
        transportRequired: true,
        status: { $nin: ["CANCELLED", "ATTENTION_REQUIRED"] },
    };
    const workOrderObjectId = asObjectId(workOrderId);
    const poolObjectId = asObjectId(poolId);
    const executionPlanObjectId = asObjectId(executionPlanId);
    if (workOrderObjectId) query.workOrderId = workOrderObjectId;
    if (poolObjectId) query.poolId = poolObjectId;
    if (executionPlanObjectId) query.executionPlanId = executionPlanObjectId;
    if (!includeAssigned) {
        query.$or = [
            { routePlanId: null },
            { routePlanId: { $exists: false } },
            { "routeAssignment.status": { $in: ["UNASSIGNED", "ROUTE_CANCELLED"] } },
        ];
    }
    return query;
}

export async function listTransportRoutePlans({ stationId, stationKey, executionDateKey, batchKey, status, vehicleId, driverStaffId, includeInactive = false } = {}) {
    const query = {};
    const stationObjectId = asObjectId(stationId);
    if (stationObjectId) query.stationId = stationObjectId;
    if (stationKey) query.stationKey = cleanUpper(stationKey);
    if (executionDateKey) query.executionDateKey = String(executionDateKey).trim();
    if (batchKey) query.batchKey = cleanUpper(batchKey);
    if (status) query.status = cleanUpper(status);
    const vehicleObjectId = asObjectId(vehicleId);
    const driverObjectId = asObjectId(driverStaffId);
    if (vehicleObjectId) query["assignedVehicle.vehicleId"] = vehicleObjectId;
    if (driverObjectId) query["assignedDriver.staffId"] = driverObjectId;
    if (!includeInactive) query.isActive = true;

    const routePlans = await TransportRoutePlan.find(query)
        .sort({ executionDateKey: 1, batchKey: 1, "schedule.targetPickupAt": 1, routeCode: 1 })
        .lean();

    return { success: true, count: routePlans.length, routePlans };
}

export async function getTransportRoutePlan(routePlanId) {
    const routePlanObjectId = asObjectId(routePlanId);
    if (!routePlanObjectId) {
        const err = new Error("routePlanId is required.");
        err.statusCode = 400;
        throw err;
    }

    const routePlan = await TransportRoutePlan.findOne({ _id: routePlanObjectId, isActive: true }).lean();
    if (!routePlan) {
        const err = new Error("Transport route plan not found.");
        err.statusCode = 404;
        throw err;
    }

    return { success: true, routePlan };
}

async function upsertRouteForChunk({ routeCode, group, chunk, sequenceNo, source = "manual", vehiclePick: providedVehiclePick = null, splitInfo = {}, timelineInfo = {}, routeSchedule = null } = {}) {
    const stops = await buildStops(chunk);
    const summary = summarizeRoute(stops);
    const totalWorkers = summary.totalWorkers;
    const firstPlan = chunk[0] || {};
    const vehiclePick = providedVehiclePick || await pickBestTransportVehicle({
        stationId: firstPlan.stationId,
        stationKey: group.stationKey,
        workerCount: totalWorkers,
        batchKey: group.batchKey,
    }).catch((error) => ({ success: false, error: error.message }));

    const assignedVehicle = vehiclePick?.assignmentSnapshot || firstPlan.assignedVehicle || {};
    const assignedDriver = buildDriverSnapshot(assignedVehicle);
    const capacityDecision = buildCapacityDecision(vehiclePick, totalWorkers);
    const warnings = [];

    const capacityNotes = [];
    if (!assignedVehicle?.vehicleNumber) warnings.push("No unused transport vehicle found for this capacity split.");
    if (!assignedDriver?.staffId) warnings.push("No transport driver found for this route group.");
    if (capacityDecision.capacityMode === "SPLIT_REQUIRED") warnings.push(capacityDecision.splitReason || "Route load is above available vehicle capacity.");
    if (capacityDecision.capacityMode === "OVERFLOW") capacityNotes.push(`Overflow mode: ${capacityDecision.overflowWorkers || 0} worker(s) above seating capacity.`);
    if (capacityDecision.capacityMode === "FULL_SEAT") capacityNotes.push("Full-seat mode: route is above preferred usable capacity but within seating capacity.");
    if (splitInfo?.isSplit) capacityNotes.push(`Split route ${splitInfo.splitSequence}/${splitInfo.splitCount}: bucket was split by capacity/stop/time-window availability.`);
    if (Number(timelineInfo?.excludedVehicleCount || 0) > 0 || Number(timelineInfo?.excludedDriverCount || 0) > 0) {
        capacityNotes.push(`Timeline check excluded ${timelineInfo.excludedVehicleCount || 0} vehicle(s) and ${timelineInfo.excludedDriverCount || 0} driver(s) already busy in this window.`);
    }
    for (const warning of timelineInfo?.warnings || []) warnings.push(warning);
    if (!stops.length) warnings.push("No dispatch stops found for this route group.");

    const ids = collectRouteIds(chunk);
    const schedule = routeSchedule || routeScheduleFromPlans(chunk, { returnBufferMinutes: 20 });

    const routePlan = await TransportRoutePlan.findOneAndUpdate(
        { routeCode, executionDateKey: group.executionDateKey, isActive: true },
        {
            $set: {
                ...ids,
                stationId: firstPlan.stationId || null,
                stationKey: group.stationKey,
                stationName: firstPlan.stationName || "",
                originSnapshot: firstPlan.stationSnapshot || {},
                executionDateKey: group.executionDateKey,
                batchKey: group.batchKey,
                routeCode,
                routeType: "MORNING_DROP",
                assignedVehicle,
                assignedDriver,
                capacityDecision,
                capacitySplit: {
                    isSplit: Boolean(splitInfo?.isSplit),
                    splitGroupKey: cleanText(splitInfo?.splitGroupKey),
                    splitSequence: Number(splitInfo?.splitSequence || sequenceNo || 1),
                    splitCount: Number(splitInfo?.splitCount || 1),
                    reason: cleanText(splitInfo?.reason),
                },
                schedule,
                stops,
                summary,
                status: warnings.length ? "ATTENTION_REQUIRED" : "PLANNED",
                "meta.source": `OPS14E_BATCH_REUSE_SCHEDULER:${source}`,
                "meta.batchingReason": `Grouped ${chunk.length} transport dispatch plan(s) from ${group.stationKey} for ${group.batchKey} / ${group.bucketKey}.`,
                "meta.capacityNotes": [...new Set(capacityNotes)],
                "meta.timelineNotes": [
                    `Window: ${schedule.timelineStartAt ? new Date(schedule.timelineStartAt).toISOString() : "NA"} → ${schedule.timelineEndAt ? new Date(schedule.timelineEndAt).toISOString() : "NA"}`,
                    `Turnaround buffer: ${timelineInfo?.turnaroundBufferMinutes ?? 10} min`,
                ],
                "meta.warnings": [...new Set(warnings)],
                "meta.lastCalculatedAt": new Date(),
                isActive: true,
            },
            $setOnInsert: {},
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    await markTransportVehicleRouteAssignment({
        vehicleId: assignedVehicle?.vehicleId,
        routePlanId: routePlan._id,
        routeCode: routePlan.routeCode,
        batchKey: group.batchKey,
        executionDateKey: group.executionDateKey,
        busyFrom: schedule.timelineStartAt,
        busyUntil: schedule.timelineEndAt,
        source: `OPS14E:${source}`,
    });

    await Promise.all(
        chunk.map((plan, index) => {
            const update = {
                $set: {
                    routePlanId: routePlan._id,
                    routeCode: routePlan.routeCode,
                    routeStopNo: index + 1,
                    batchKey: group.batchKey,
                    assignedVehicle,
                    status: warnings.length ? "ATTENTION_REQUIRED" : "TRANSPORT_READY",
                    "routeAssignment.status": warnings.length ? "UNASSIGNED" : "ROUTE_PLANNED",
                    "routeAssignment.assignedAt": new Date(),
                    "routeAssignment.assignedBy": `OPS14D:${source}`,
                    "meta.lastCalculatedAt": new Date(),
                },
            };
            if (warnings.length) update.$addToSet = { "meta.warnings": { $each: warnings } };
            return ExecutionDispatchPlan.updateOne({ _id: plan._id, isActive: true }, update);
        })
    );

    await Promise.all(
        chunk.map((plan, index) => LabourReadinessTask.updateMany(
            { dispatchPlanId: plan._id, isActive: true },
            {
                $set: {
                    routePlanId: routePlan._id,
                    routeCode: routePlan.routeCode,
                    routeStopNo: index + 1,
                    batchKey: group.batchKey,
                    assignedVehicle,
                },
            }
        ))
    );

    return routePlan;
}

export async function createTransportRoutePlansForDispatchPlans({ workOrderId, poolId = null, executionPlanId = null, source = "manual", includeAssigned = true, maxStopsPerRoute = DEFAULT_MAX_STOPS_PER_ROUTE, returnBufferMinutes = 20, turnaroundBufferMinutes = 10 } = {}) {
    const query = buildDispatchQuery({ workOrderId, poolId, executionPlanId, includeAssigned });
    const dispatchPlans = await ExecutionDispatchPlan.find(query).sort({ stationKey: 1, "schedule.targetPickupAt": 1, createdAt: 1 }).lean();
    const routePlans = [];
    const grouped = groupDispatchPlans(dispatchPlans);

    for (const group of grouped) {
        const chunks = await buildCapacityOptimizedChunks(group, { maxStopsPerRoute, returnBufferMinutes, turnaroundBufferMinutes });
        const prefix = routePrefix(group.stationKey, group.executionDateKey, group.batchKey, group.bucketKey);
        for (let index = 0; index < chunks.length; index += 1) {
            const sequenceNo = index + 1;
            const routeCode = formatRouteCode(prefix, sequenceNo);
            const routePlan = await upsertRouteForChunk({
                routeCode,
                group,
                chunk: chunks[index].plans,
                sequenceNo,
                source,
                vehiclePick: chunks[index].vehiclePick,
                splitInfo: chunks[index].splitInfo,
                timelineInfo: chunks[index].timelineInfo,
                routeSchedule: chunks[index].schedule,
            });
            routePlans.push(routePlan);
        }
    }

    const summary = {
        checkedDispatchPlans: dispatchPlans.length,
        groupedBuckets: grouped.length,
        routePlanCount: routePlans.length,
        plannedCount: routePlans.filter((route) => route.status === "PLANNED").length,
        attentionRequiredCount: routePlans.filter((route) => route.status === "ATTENTION_REQUIRED").length,
        overflowRouteCount: routePlans.filter((route) => route.capacityDecision?.capacityMode === "OVERFLOW").length,
        fullSeatRouteCount: routePlans.filter((route) => route.capacityDecision?.capacityMode === "FULL_SEAT").length,
        splitRouteCount: routePlans.filter((route) => route.capacitySplit?.isSplit).length,
        totalWorkers: routePlans.reduce((sum, route) => sum + Number(route.summary?.totalWorkers || 0), 0),
        uniqueVehicleCount: new Set(routePlans.map((route) => route.assignedVehicle?.vehicleId ? String(route.assignedVehicle.vehicleId) : "").filter(Boolean)).size,
        reusedVehicleRouteCount: routePlans.length - new Set(routePlans.map((route) => route.assignedVehicle?.vehicleId ? String(route.assignedVehicle.vehicleId) : "").filter(Boolean)).size,
        warnings: [...new Set(routePlans.flatMap((route) => route.meta?.warnings || []).filter(Boolean))],
        capacityNotes: [...new Set(routePlans.flatMap((route) => route.meta?.capacityNotes || []).filter(Boolean))],
        timelineNotes: [...new Set(routePlans.flatMap((route) => route.meta?.timelineNotes || []).filter(Boolean))],
    };

    return { success: true, count: routePlans.length, summary, routePlans };
}

export async function createTransportRoutePlansForExecutionPlan({ planId, source = "execution-plan", includeAssigned = true } = {}) {
    const planObjectId = asObjectId(planId);
    if (!planObjectId) return { success: false, ready: false, reason: "planId is required" };

    const plan = await OperationExecutionPlan.findById(planObjectId);
    if (!plan || !plan.isActive) return { success: false, ready: false, reason: "Execution plan not found" };

    const result = await createTransportRoutePlansForDispatchPlans({
        workOrderId: plan.workOrderId,
        poolId: plan.poolId,
        executionPlanId: plan._id,
        source,
        includeAssigned,
        returnBufferMinutes: 20,
        turnaroundBufferMinutes: 10,
    });

    plan.dispatchPlanning = {
        ...(plan.dispatchPlanning?.toObject ? plan.dispatchPlanning.toObject() : plan.dispatchPlanning || {}),
        routePlanCount: Number(result.summary?.routePlanCount || 0),
        routeAttentionRequiredCount: Number(result.summary?.attentionRequiredCount || 0),
        routeOverflowCount: Number(result.summary?.overflowRouteCount || 0),
        routeFullSeatCount: Number(result.summary?.fullSeatRouteCount || 0),
        routeSplitCount: Number(result.summary?.splitRouteCount || 0),
        routeWarnings: result.summary?.warnings || [],
        routeCapacityNotes: result.summary?.capacityNotes || [],
        routeTimelineNotes: result.summary?.timelineNotes || [],
        routeUniqueVehicleCount: Number(result.summary?.uniqueVehicleCount || 0),
        routeReusedVehicleRouteCount: Number(result.summary?.reusedVehicleRouteCount || 0),
        routePlannedAt: new Date(),
    };
    if (result.summary?.attentionRequiredCount > 0) {
        plan.status = "ATTENTION_REQUIRED";
        plan.meta.lastError = result.summary.warnings.join(" | ");
    } else if (Number(result.summary?.routePlanCount || 0) > 0) {
        plan.status = "LABOUR_READINESS_PENDING";
        plan.meta.lastError = "";
    }
    await plan.save();

    return {
        success: true,
        ready: Number(result.summary?.attentionRequiredCount || 0) === 0,
        planStatus: plan.status,
        routePlanning: result,
    };
}
