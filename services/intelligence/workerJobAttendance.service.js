import mongoose from "mongoose";
import AttendanceLocation from "../../models/AttendanceLocation.js";
import WorkerJob from "../../models/intelligence/WorkerJob.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import WorkerSiteAttendance from "../../models/intelligence/WorkerSiteAttendance.js";
import { getIO } from "../realtime/socket.js";

const DEFAULT_REACH_RADIUS_METERS = 100;
const EARTH_RADIUS_METERS = 6371000;

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

export function haversineMeters(from, to) {
  const lat1 = toNumber(from?.latitude ?? from?.lat);
  const lng1 = toNumber(from?.longitude ?? from?.lng);
  const lat2 = toNumber(to?.latitude ?? to?.lat);
  const lng2 = toNumber(to?.longitude ?? to?.lng);

  if ([lat1, lng1, lat2, lng2].some((v) => v === null)) {
    return null;
  }

  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

function normalizeAssignedSite(job) {
  const assignedSite = job.assignedSite || {};
  const snapshot = job.siteSnapshot || {};

  const latitude = toNumber(
    assignedSite.latitude ?? assignedSite.lat ?? snapshot.latitude ?? snapshot.lat
  );
  const longitude = toNumber(
    assignedSite.longitude ?? assignedSite.lng ?? snapshot.longitude ?? snapshot.lng
  );

  const radiusMeters =
    toNumber(assignedSite.radiusMeters ?? assignedSite.radiusM) ||
    toNumber(job.assignedAttendanceLocation?.radiusM) ||
    DEFAULT_REACH_RADIUS_METERS;

  return {
    name: assignedSite.name || snapshot.name || job.title || "Assigned Site",
    area: assignedSite.area || snapshot.area || "",
    city: assignedSite.city || snapshot.city || "",
    address: assignedSite.address || snapshot.address || "",
    latitude,
    longitude,
    radiusMeters,
  };
}

function getDateKey(date = new Date()) {
  // IST-safe enough for this module; main attendance can keep its own date util.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function safeEmit(room, event, payload) {
  try {
    getIO().to(room).emit(event, payload);
  } catch (error) {
    // Do not fail attendance update because socket is not initialized in tests/CLI.
    console.error("[WORKER_JOB_ATTENDANCE][EMIT_FAILED]", event, error.message);
  }
}

function emitReachedEvents(job, attendance) {
  const payload = {
    workerJobId: String(job._id),
    workOrderId: String(job.workOrderId),
    poolId: job.poolId ? String(job.poolId) : null,
    workerId: String(job.workerId),
    roleKey: job.roleKey,
    roleName: job.roleName,
    status: job.status,
    reachedAt: job.reachedAt || job.siteReachedAt,
    reachedDistanceMeters: attendance?.reachedDistanceMeters ?? job.reachedDistanceMeters,
  };

  safeEmit(`worker:${job.workerId}`, "workerJob:reached", payload);
  safeEmit(`worker:${job.workerId}`, "workerJob:updated", payload);
  safeEmit(`workOrder:${job.workOrderId}`, "workerJob:reached", payload);
  safeEmit(`workOrder:${job.workOrderId}`, "workOrder:worker-reached", payload);
  safeEmit(`workOrder:${job.workOrderId}`, "workOrder:attendance-updated", payload);
}

export async function markWorkerJobReached({ jobId, workerId, location }) {
  const lat = toNumber(location?.lat ?? location?.latitude);
  const lng = toNumber(location?.lng ?? location?.longitude);
  const accuracyM = toNumber(location?.accuracyM ?? location?.accuracy);

  if (lat === null || lng === null) {
    const error = new Error("Current latitude and longitude are required.");
    error.statusCode = 400;
    throw error;
  }

  const job = await WorkerJob.findOne({
    _id: jobId,
    workerId,
    isActive: true,
  });

  if (!job) {
    const error = new Error("Assigned work not found.");
    error.statusCode = 404;
    throw error;
  }

  const status = String(job.status || "").toUpperCase();
  const movement = job.opsMovement || {};
  const movementStage = String(movement.currentStage || "").toUpperCase();
  const isOpsQrGatedJob = Boolean(
    movement.readinessTaskId ||
    movement.stationGroupId ||
    movement.dispatchPlanId ||
    movement.transportTripId ||
    movement.stationVerifiedAt ||
    movement.boardingVerifiedAt ||
    movement.labourLeftStationAt ||
    movement.droppedAtSiteAt ||
    movement.supervisorSiteVerifiedAt
  );
  const siteCheckInUnlocked = Boolean(
    !isOpsQrGatedJob ||
    job.ui?.canMarkReached ||
    movement.siteCheckInUnlockedAt ||
    movementStage === "SITE_VERIFIED_BY_SUPERVISOR"
  );

  if (!siteCheckInUnlocked) {
    const error = new Error("Supervisor Site Pass scan is required before worker check-in can start.");
    error.statusCode = 403;
    error.details = {
      currentStage: movementStage || "READY_PENDING",
      requiredStage: "SITE_VERIFIED_BY_SUPERVISOR",
    };
    throw error;
  }

  if (!["ASSIGNED", "REACHED_SITE"].includes(status)) {
    const error = new Error(
      ["CHECKED_IN", "WORK_STARTED"].includes(status)
        ? "You are already checked in for this work."
        : "This work cannot start check-in now."
    );
    error.statusCode = 400;
    throw error;
  }

  // Ensure existing jobs have a real AttendanceLocation before opening selfie.
  // This does NOT commit reached/check-in. It only repairs the site allocation.
  if (!job.assignedAttendanceLocation?.locationId) {
    await repairWorkerJobAttendanceLocation(job._id);
  }

  const freshJob = await WorkerJob.findById(job._id);
  const assignedSite = normalizeAssignedSite(freshJob || job);

  if (assignedSite.latitude === null || assignedSite.longitude === null) {
    const error = new Error("Assigned site location is not configured for this work.");
    error.statusCode = 422;
    throw error;
  }

  const distanceMeters = haversineMeters(
    { latitude: lat, longitude: lng },
    { latitude: assignedSite.latitude, longitude: assignedSite.longitude }
  );

  if (distanceMeters === null) {
    const error = new Error("Could not calculate distance from assigned site.");
    error.statusCode = 400;
    throw error;
  }

  if (distanceMeters > assignedSite.radiusMeters) {
    const error = new Error(
      `You are ${distanceMeters}m away from the assigned site. Reach within ${assignedSite.radiusMeters}m to continue.`
    );
    error.statusCode = 403;
    error.details = {
      distanceMeters,
      allowedRadiusMeters: assignedSite.radiusMeters,
      assignedSite,
    };
    throw error;
  }

  // Keep assignedSite normalized, but do not mark REACHED_SITE here.
  // Final reached + checked-in commit happens in /vendor/attendance/checkin after selfie succeeds.
  freshJob.assignedSite = {
    ...(freshJob.assignedSite?.toObject?.() || freshJob.assignedSite || {}),
    ...assignedSite,
  };
  await freshJob.save();

  return {
    job: freshJob,
    attendance: null,
    distanceMeters,
    allowedRadiusMeters: assignedSite.radiusMeters,
    assignedSite,
    canContinueToSelfie: true,
  };
}

// -----------------------------------------------------------------------------
// FIX-2 compatibility exports
// These functions repair/link AttendanceLocation for WorkerJobs while preserving
// markWorkerJobReached export used by workerMyWork.controller.js.
// -----------------------------------------------------------------------------

const DEFAULT_RADIUS_M = 100;

function repairToNumber(value, fallback = null) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeText(value) {
  return String(value || "").trim();
}

function isValidCoordinatePair(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;

  // Never create a SITE AttendanceLocation at null-island fallback.
  if (Math.abs(lat) < 0.000001 && Math.abs(lng) < 0.000001) return false;

  return true;
}

function pickValidCoordinatePair(...pairs) {
  for (const pair of pairs) {
    const lat = repairToNumber(pair?.latitude ?? pair?.lat);
    const lng = repairToNumber(pair?.longitude ?? pair?.lng);
    if (isValidCoordinatePair(lat, lng)) return { latitude: lat, longitude: lng };
  }
  return null;
}

function getPlainDoc(doc) {
  return doc?.toObject ? doc.toObject() : doc || {};
}

function getCoordinatePairFromCandidate(candidate) {
  if (!candidate || typeof candidate !== "object") return null;

  const direct = pickValidCoordinatePair(candidate);
  if (direct) return direct;

  const nestedPairs = [
    candidate.location,
    candidate.geo,
    candidate.position,
    candidate.coords,
    candidate.coordinates,
    candidate.mapLocation,
    candidate.siteLocation,
  ];

  for (const nested of nestedPairs) {
    if (!nested) continue;

    if (Array.isArray(nested) && nested.length >= 2) {
      // Support both [lng, lat] GeoJSON and [lat, lng] accidental app arrays.
      const geoJson = { latitude: nested[1], longitude: nested[0] };
      const latLng = { latitude: nested[0], longitude: nested[1] };
      const pair = pickValidCoordinatePair(geoJson, latLng);
      if (pair) return pair;
      continue;
    }

    if (typeof nested === "object") {
      const pair = getCoordinatePairFromCandidate(nested);
      if (pair) return pair;
    }
  }

  return null;
}

function pickSiteCoordinatesWithSource(...sources) {
  for (const source of sources) {
    const pair = getCoordinatePairFromCandidate(source?.value);
    if (pair) {
      return { ...pair, source: source?.name || "UNKNOWN" };
    }
  }
  return null;
}

function getAssignedSiteFromJobForRepair(job) {
  const plainJob = getPlainDoc(job);
  const assignedSite = plainJob?.assignedSite || {};
  const siteSnapshot = plainJob?.siteSnapshot || {};
  const poolSiteSnapshot = plainJob?.poolSiteSnapshot || {};

  // IMPORTANT:
  // Never use assignedAttendanceLocation.lat/lng as the source of truth for repair,
  // because that object is exactly what we are repairing and may already contain 0,0.
  // Priority: WorkerJob.assignedSite -> WorkerJob.siteSnapshot -> WorkerPool.siteSnapshot.
  const coords = pickSiteCoordinatesWithSource(
    { name: "WORKER_JOB_ASSIGNED_SITE", value: assignedSite },
    { name: "WORKER_JOB_SITE_SNAPSHOT", value: siteSnapshot },
    { name: "WORKER_POOL_SITE_SNAPSHOT", value: poolSiteSnapshot }
  );

  if (!coords) return null;

  const radiusMeters = Math.max(
    25,
    repairToNumber(
      assignedSite.radiusMeters ?? assignedSite.radiusM,
      repairToNumber(
        siteSnapshot.radiusMeters ?? siteSnapshot.radiusM,
        repairToNumber(poolSiteSnapshot.radiusMeters ?? poolSiteSnapshot.radiusM, DEFAULT_RADIUS_M)
      )
    ) || DEFAULT_RADIUS_M
  );

  return {
    name:
      normalizeText(assignedSite.name) ||
      normalizeText(siteSnapshot.name) ||
      normalizeText(poolSiteSnapshot.name) ||
      normalizeText(plainJob?.title) ||
      "Assigned Site",
    area:
      normalizeText(assignedSite.area) ||
      normalizeText(siteSnapshot.area) ||
      normalizeText(poolSiteSnapshot.area),
    city:
      normalizeText(assignedSite.city) ||
      normalizeText(siteSnapshot.city) ||
      normalizeText(poolSiteSnapshot.city),
    address:
      normalizeText(assignedSite.address) ||
      normalizeText(siteSnapshot.address) ||
      normalizeText(poolSiteSnapshot.address),
    latitude: coords.latitude,
    longitude: coords.longitude,
    radiusMeters,
    coordinateSource: coords.source,
  };
}

async function getAssignedSiteFromJobOrPoolForRepair(job) {
  const plainJob = getPlainDoc(job);
  let poolSiteSnapshot = plainJob?.poolSiteSnapshot || {};
  let poolTitle = "";
  let poolCityKey = "";

  // Always load pool snapshot when poolId exists. This makes repair safe even if
  // WorkerJob.assignedSite / siteSnapshot were polluted with 0,0 during older patches.
  if (plainJob?.poolId) {
    const pool = await WorkerPool.findById(plainJob.poolId)
      .select("siteSnapshot workTitle cityKey")
      .lean();

    if (pool?.siteSnapshot) poolSiteSnapshot = pool.siteSnapshot;
    poolTitle = pool?.workTitle || "";
    poolCityKey = pool?.cityKey || "";
  }

  return getAssignedSiteFromJobForRepair({
    ...plainJob,
    poolSiteSnapshot,
    title: plainJob.title || poolTitle || "Assigned Site",
    assignedSite: plainJob.assignedSite || {},
    siteSnapshot: plainJob.siteSnapshot || {},
    cityKey: plainJob.cityKey || poolCityKey || "",
  });
}

function escapeRegex(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function repairHaversineMeters(aLat, aLng, bLat, bLng) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function findExistingAttendanceLocationForRepair(site) {
  if (!site) return null;

  const nearByQuery = {
    type: "SITE",
    isActive: true,
    lat: { $gte: site.latitude - 0.0015, $lte: site.latitude + 0.0015 },
    lng: { $gte: site.longitude - 0.0015, $lte: site.longitude + 0.0015 },
  };

  const candidates = await AttendanceLocation.find(nearByQuery).lean();

  const closeMatch = candidates
    .filter((loc) => isValidCoordinatePair(loc.lat, loc.lng))
    .map((loc) => ({
      loc,
      distanceM: repairHaversineMeters(site.latitude, site.longitude, Number(loc.lat), Number(loc.lng)),
    }))
    .filter((item) => Number.isFinite(item.distanceM) && item.distanceM <= Math.max(50, site.radiusMeters))
    .sort((a, b) => a.distanceM - b.distanceM)[0]?.loc;

  if (closeMatch) return closeMatch;

  if (site.address) {
    return AttendanceLocation.findOne({
      type: "SITE",
      isActive: true,
      address: new RegExp(escapeRegex(site.address), "i"),
      lat: { $ne: 0 },
      lng: { $ne: 0 },
    }).lean();
  }

  return null;
}

export async function findOrCreateAttendanceLocationForWorkerJob(job) {
  const site = await getAssignedSiteFromJobOrPoolForRepair(job);

  if (!site) {
    return {
      success: false,
      reason: "WorkerJob does not have valid assigned site latitude/longitude",
      location: null,
      assignedSite: null,
    };
  }

  const existing = await findExistingAttendanceLocationForRepair(site);

  if (existing?._id && isValidCoordinatePair(existing.lat, existing.lng)) {
    return {
      success: true,
      created: false,
      location: existing,
      assignedSite: site,
    };
  }

  if (!isValidCoordinatePair(site.latitude, site.longitude)) {
    return {
      success: false,
      reason: "Refused to create AttendanceLocation because final site GPS is invalid",
      location: null,
      assignedSite: site,
    };
  }

  const created = await AttendanceLocation.create({
    type: "SITE",
    name: site.name || "Assigned Site",
    address: site.address || "",
    lat: site.latitude,
    lng: site.longitude,
    radiusM: site.radiusMeters || DEFAULT_RADIUS_M,
    isActive: true,
    attendancePolicy: {
      requireAssignment: true,
    },
    meta: {
      source: "WORKER_JOB_BACKFILL",
      workerJobId: job?._id || null,
      workOrderId: job?.workOrderId || null,
      poolId: job?.poolId || null,
      roleKey: job?.roleKey || "",
      title: job?.title || "",
      coordinateSource: site.coordinateSource || "UNKNOWN",
    },
  });

  return {
    success: true,
    created: true,
    location: created.toObject ? created.toObject() : created,
    assignedSite: site,
  };
}

export async function repairWorkerJobAttendanceLocation(jobId) {
  if (!mongoose.Types.ObjectId.isValid(String(jobId))) {
    return { success: false, repaired: false, reason: "Invalid WorkerJob id" };
  }

  const job = await WorkerJob.findById(jobId);

  console.log('job:', job);

  if (!job) {
    return { success: false, repaired: false, reason: "WorkerJob not found" };
  }

  if (job.assignedAttendanceLocation?.locationId) {
    const existingLocation = await AttendanceLocation.findOne({
      _id: job.assignedAttendanceLocation.locationId,
      isActive: true,
    }).lean();

    if (existingLocation && isValidCoordinatePair(existingLocation.lat, existingLocation.lng)) {
      return {
        success: true,
        repaired: false,
        reason: "WorkerJob already has valid assigned attendance location",
        workerJobId: job._id,
        locationId: job.assignedAttendanceLocation.locationId,
      };
    }

    job.assignedAttendanceLocation.locationId = null;
    job.assignedAttendanceLocation.lat = null;
    job.assignedAttendanceLocation.lng = null;
  }

  const result = await findOrCreateAttendanceLocationForWorkerJob(job);

  if (!result.success || !result.location?._id) {
    return {
      success: false,
      repaired: false,
      reason: result.reason || "Unable to create/find AttendanceLocation",
      workerJobId: job._id,
    };
  }

  const assignedSite = result.assignedSite;
  const location = result.location;

  job.assignedSite = {
    name: assignedSite.name || job.assignedSite?.name || job.title || "Assigned Site",
    area: assignedSite.area || job.assignedSite?.area || "",
    city: assignedSite.city || job.assignedSite?.city || "",
    address: assignedSite.address || job.assignedSite?.address || location.address || "",
    latitude: assignedSite.latitude,
    longitude: assignedSite.longitude,
    radiusMeters: assignedSite.radiusMeters || location.radiusM || DEFAULT_RADIUS_M,
  };

  job.assignedAttendanceLocation = {
    locationId: location._id,
    name: location.name || assignedSite.name || "Assigned Site",
    type: location.type || "SITE",
    address: location.address || assignedSite.address || "",
    lat: repairToNumber(location.lat, assignedSite.latitude),
    lng: repairToNumber(location.lng, assignedSite.longitude),
    radiusM: repairToNumber(location.radiusM, assignedSite.radiusMeters || DEFAULT_RADIUS_M),
  };

  await job.save();

  return {
    success: true,
    repaired: true,
    createdLocation: Boolean(result.created),
    workerJobId: job._id,
    locationId: location._id,
  };
}

export async function cleanupInvalidWorkerJobAttendanceLocations() {
  const invalidLocations = await AttendanceLocation.find({
    type: "SITE",
    isActive: true,
    $or: [{ lat: 0, lng: 0 }, { "geo.coordinates": [0, 0] }],
    "meta.source": { $in: ["WORKER_JOB_BACKFILL", "WORKER_JOB_CREW_LOCK"] },
  }).select("_id meta");

  if (!invalidLocations.length) {
    return { checked: 0, disabledLocations: 0, unlinkedWorkerJobs: 0 };
  }

  const locationIds = invalidLocations.map((loc) => loc._id);

  const unlinkResult = await WorkerJob.updateMany(
    { "assignedAttendanceLocation.locationId": { $in: locationIds } },
    {
      $set: {
        "assignedAttendanceLocation.locationId": null,
        "assignedAttendanceLocation.lat": null,
        "assignedAttendanceLocation.lng": null,
      },
    }
  );

  const disableResult = await AttendanceLocation.updateMany(
    { _id: { $in: locationIds } },
    {
      $set: {
        isActive: false,
        "meta.disabledReason": "INVALID_ZERO_COORDINATES",
        "meta.disabledAt": new Date(),
      },
    }
  );

  return {
    checked: invalidLocations.length,
    disabledLocations: disableResult.modifiedCount || 0,
    unlinkedWorkerJobs: unlinkResult.modifiedCount || 0,
  };
}

export async function runWorkerJobAttendanceLocationBackfill({ limit = 100 } = {}) {
  const cleanupSummary = await cleanupInvalidWorkerJobAttendanceLocations();

  const jobs = await WorkerJob.find({
    isActive: true,
    status: { $in: ["ASSIGNED", "REACHED_SITE", "CHECKED_IN", "WORK_STARTED"] },
    $or: [
      { "assignedAttendanceLocation.locationId": null },
      { "assignedAttendanceLocation.locationId": { $exists: false } },
      { "assignedAttendanceLocation.lat": null },
      { "assignedAttendanceLocation.lng": null },
      { "assignedAttendanceLocation.lat": 0 },
      { "assignedAttendanceLocation.lng": 0 },
    ],
  })
    .sort({ createdAt: 1 })
    .limit(limit);

  const summary = {
    cleanup: cleanupSummary,
    checked: jobs.length,
    repaired: 0,
    createdLocations: 0,
    skipped: 0,
    failed: 0,
    details: [],
  };

  for (const job of jobs) {
    try {
      const result = await repairWorkerJobAttendanceLocation(job._id);

      if (result.repaired) {
        summary.repaired += 1;
        if (result.createdLocation) summary.createdLocations += 1;
      } else {
        summary.skipped += 1;
      }

      summary.details.push(result);
    } catch (err) {
      summary.failed += 1;
      const detail = {
        success: false,
        workerJobId: job._id,
        poolId: job.poolId || null,
        error: err?.message || String(err),
        stack: err?.stack || undefined,
        assignedSite: job.assignedSite || null,
        siteSnapshot: job.siteSnapshot || null,
        assignedAttendanceLocation: job.assignedAttendanceLocation || null,
      };
      console.error(
        `[worker-job-location-backfill][job-failed] workerJobId=${job._id} poolId=${job.poolId || ""} error=${detail.error}`
      );
      if (err?.stack) console.error(err.stack);
      summary.details.push(detail);
    }
  }

  return summary;
}

