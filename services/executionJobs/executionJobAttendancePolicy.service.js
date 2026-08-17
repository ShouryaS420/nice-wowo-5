import mongoose from "mongoose";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import AttendanceSession from "../../models/AttendanceSession.js";

const STARTABLE_JOB_STATUSES = new Set(["READY_TO_START", "IN_PROGRESS"]);
const READINESS_RELEASED_STATUSES = new Set(["READY", "RELEASED", "READY_TO_START"]);
const PRE_CREW_STARTABLE_STATUSES = new Set([
  "MATCHING_WORKERS",
  "PARTIALLY_ASSIGNED",
  "TEAM_ASSIGNED",
]);

function isExecutionJobStartable(job) {
  const status = String(job?.status || "").toUpperCase();
  const readinessStatus = String(job?.readiness?.status || "").toUpperCase();

  if (STARTABLE_JOB_STATUSES.has(status)) return true;

  // Supervisor readiness is the site-release authority. Do not block an
  // accepted worker merely because the remaining crew is still being filled.
  return (
    READINESS_RELEASED_STATUSES.has(readinessStatus) &&
    PRE_CREW_STARTABLE_STATUSES.has(status)
  );
}
const TERMINAL_JOB_STATUSES = new Set(["COMPLETED", "CANCELLED", "SETTLED", "PAID"]);

function toFiniteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const values = [lat1, lng1, lat2, lng2].map(toFiniteNumber);
  if (values.some((value) => value === null)) return null;
  const [aLat, aLng, bLat, bLng] = values;
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadiusMeters = 6371000;
  const deltaLat = toRadians(bLat - aLat);
  const deltaLng = toRadians(bLng - aLng);
  const sinLat = Math.sin(deltaLat / 2);
  const sinLng = Math.sin(deltaLng / 2);
  const h = sinLat * sinLat + Math.cos(toRadians(aLat)) * Math.cos(toRadians(bLat)) * sinLng * sinLng;
  return 2 * earthRadiusMeters * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function resolveExecutionJobAttendanceContract(job) {
  const checkInRequired = job?.attendanceConfig?.checkInRequired !== false;
  const geofenceRequired = checkInRequired && job?.attendanceConfig?.geofenceRequired !== false;
  const latitude = toFiniteNumber(job?.geoLocation?.latitude);
  const longitude = toFiniteNumber(job?.geoLocation?.longitude);
  const radiusMeters = Math.max(25, Number(job?.geoLocation?.radiusMeters || 150));

  return {
    checkInRequired,
    geofenceRequired,
    siteId: job?.siteId || null,
    geoLocation:
      latitude !== null && longitude !== null
        ? { latitude, longitude, radiusMeters, formattedAddress: job?.geoLocation?.formattedAddress || "" }
        : null,
    allowedCheckInSources: ["HOME", "JOB_SCREEN"],
    allowedCheckOutSources: ["HOME", "JOB_SCREEN"],
    sharedSession: true,
  };
}

export function validateExecutionJobAttendanceConfiguration(job) {
  const errors = [];
  const contract = resolveExecutionJobAttendanceContract(job);

  if (contract.geofenceRequired && !contract.geoLocation) {
    errors.push({ field: "geoLocation", code: "GEOFENCE_COORDINATES_REQUIRED" });
  }
  if (contract.checkInRequired && !job?.siteId && !contract.geoLocation) {
    errors.push({ field: "siteId", code: "ATTENDANCE_SITE_OR_COORDINATES_REQUIRED" });
  }
  if (!contract.checkInRequired && job?.attendanceConfig?.geofenceRequired === true) {
    errors.push({ field: "attendanceConfig.geofenceRequired", code: "GEOFENCE_REQUIRES_CHECKIN" });
  }

  return { valid: errors.length === 0, errors, contract };
}

export async function evaluateExecutionJobCheckIn({
  executionJobId,
  workerId,
  latitude,
  longitude,
  source = "HOME",
}) {
  if (!mongoose.isValidObjectId(executionJobId)) {
    return { allowed: false, code: "INVALID_EXECUTION_JOB_ID" };
  }
  if (!mongoose.isValidObjectId(workerId)) {
    return { allowed: false, code: "INVALID_WORKER_ID" };
  }

  const job = await ExecutionJob.findById(executionJobId).lean();
  if (!job) return { allowed: false, code: "EXECUTION_JOB_NOT_FOUND" };

  const contract = resolveExecutionJobAttendanceContract(job);
  if (!contract.allowedCheckInSources.includes(source)) {
    return { allowed: false, code: "CHECKIN_SOURCE_NOT_ALLOWED", contract };
  }
  if (!contract.checkInRequired) {
    return { allowed: false, code: "CHECKIN_NOT_REQUIRED_FOR_JOB", contract, job };
  }
  if (TERMINAL_JOB_STATUSES.has(job.status)) {
    return { allowed: false, code: "JOB_NOT_ACTIVE", contract, job };
  }
  if (!isExecutionJobStartable(job)) {
    return { allowed: false, code: "JOB_NOT_READY_TO_START", contract, job };
  }

  const assignment = await ExecutionJobAssignment.findOne({ executionJobId: job._id }).lean();
  if (!assignment) return { allowed: false, code: "JOB_ASSIGNMENT_NOT_FOUND", contract, job };

  const workerIds = (assignment.workers || [])
    .filter((item) => ["ASSIGNED", "ACCEPTED"].includes(String(item?.status || "")))
    .map((item) => String(item?.workerId || item?._id || item))
    .filter(Boolean);
  if (!workerIds.includes(String(workerId))) {
    return { allowed: false, code: "WORKER_NOT_ASSIGNED_TO_JOB", contract, job, assignment };
  }

  const openSession = await AttendanceSession.findOne({ vendorId: workerId, status: "OPEN" }).lean();
  if (openSession) {
    const sameJob = String(openSession.executionJob?.executionJobId || "") === String(job._id);
    return {
      allowed: false,
      code: sameJob ? "ALREADY_CHECKED_IN_TO_JOB" : "ACTIVE_ATTENDANCE_ALREADY_EXISTS",
      contract,
      job,
      assignment,
      activeSession: openSession,
    };
  }

  let distanceMeters = null;
  if (contract.geofenceRequired) {
    distanceMeters = haversineMeters(
      latitude,
      longitude,
      contract.geoLocation?.latitude,
      contract.geoLocation?.longitude
    );
    if (distanceMeters === null) {
      return { allowed: false, code: "WORKER_LOCATION_REQUIRED", contract, job, assignment };
    }
    if (distanceMeters > contract.geoLocation.radiusMeters) {
      return {
        allowed: false,
        code: "OUTSIDE_JOB_GEOFENCE",
        distanceMeters,
        allowedRadiusMeters: contract.geoLocation.radiusMeters,
        contract,
        job,
        assignment,
      };
    }
  }

  return {
    allowed: true,
    code: "CHECKIN_ALLOWED",
    distanceMeters,
    allowedRadiusMeters: contract.geoLocation?.radiusMeters || null,
    contract,
    job,
    assignment,
  };
}
