import mongoose from "mongoose";
import AttendanceLocation from "../models/AttendanceLocation.js";
import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../models/executionJobs/ExecutionJobAssignment.js";
import WorkerJob from "../models/intelligence/WorkerJob.js";

const ACTIVE_WORKER_STATUSES = ["ASSIGNED", "ACCEPTED"];
const ACTIVE_ASSIGNMENT_STATUSES = ["PARTIALLY_ASSIGNED", "TEAM_ASSIGNED", "ACTIVE"];
const ACTIVE_WORKER_JOB_STATUSES = ["ASSIGNED", "REACHED_SITE", "CHECKED_IN", "WORK_STARTED"];

const idString = (value) => (value ? String(value) : "");
const isValidId = (value) => mongoose.Types.ObjectId.isValid(idString(value));

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (value) => (Number(value) * Math.PI) / 180;
  const earthRadiusM = 6371000;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLon = toRad(Number(lon2) - Number(lon1));
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) ** 2;
  return earthRadiusM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function addBinding(map, locationId, binding) {
  if (!isValidId(locationId)) return;

  const key = idString(locationId);
  const current = map.get(key) || { locationId, contexts: [] };
  const signature = `${binding.context}:${binding.executionJobId || binding.workerJobId || "normal"}`;

  if (
    !current.contexts.some(
      (item) =>
        `${item.context}:${item.executionJobId || item.workerJobId || "normal"}` === signature
    )
  ) {
    current.contexts.push(binding);
  }

  map.set(key, current);
}

/**
 * Resolve all attendance locations the current worker is genuinely allowed to
 * use. Execution-job locations are authoritative and are resolved from both:
 *
 * 1. the worker/assignment acceptance binding; and
 * 2. ExecutionJob.attendanceSetup.attendanceLocationId.
 *
 * The second source is important for older accepted assignments where the job
 * location was created correctly but the assignment binding was never
 * backfilled. When at least one active execution-job location exists, normal
 * assigned locations are intentionally omitted from the nearby list so the
 * worker sees only the site they must attend for the active job.
 */
export async function resolveAuthorizedAttendanceBindings({ vendor }) {
  const vendorId = vendor?._id;
  if (!vendorId) return [];

  const jobBindings = new Map();
  const normalBindings = new Map();

  const assignments = await ExecutionJobAssignment.find({
    status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    workers: {
      $elemMatch: {
        workerId: vendorId,
        status: { $in: ACTIVE_WORKER_STATUSES },
      },
    },
  })
    .select("executionJobId attendanceBinding workers workerPoolId status")
    .lean();

  const executionJobIds = assignments
    .map((assignment) => assignment?.executionJobId)
    .filter(isValidId);

  const executionJobs = executionJobIds.length
    ? await ExecutionJob.find({
        _id: { $in: executionJobIds },
        status: { $nin: ["CANCELLED", "COMPLETED"] },
        "attendanceSetup.status": "READY",
        "attendanceSetup.attendanceLocationId": { $ne: null },
      })
        .select("_id status readiness attendanceSetup attendanceConfig target title")
        .lean()
    : [];

  const jobById = new Map(
    executionJobs.map((job) => [idString(job._id), job])
  );

  for (const assignment of assignments) {
    const worker = (assignment.workers || []).find(
      (item) =>
        idString(item?.workerId) === idString(vendorId) &&
        ACTIVE_WORKER_STATUSES.includes(String(item?.status || ""))
    );

    const executionJob = jobById.get(idString(assignment.executionJobId));

    // Prefer the immutable worker acceptance snapshot, then assignment binding,
    // and finally the execution-job attendance setup created after readiness.
    const locationId =
      worker?.acceptanceContext?.attendanceLocationId ||
      assignment?.attendanceBinding?.attendanceLocationId ||
      executionJob?.attendanceSetup?.attendanceLocationId ||
      null;

    addBinding(jobBindings, locationId, {
      context: "JOB",
      source: worker?.acceptanceContext?.attendanceLocationId
        ? "WORKER_ACCEPTANCE"
        : assignment?.attendanceBinding?.attendanceLocationId
          ? "EXECUTION_JOB_ASSIGNMENT"
          : "EXECUTION_JOB_ATTENDANCE_SETUP",
      executionJobId: assignment.executionJobId,
      assignmentId: assignment._id,
      workerPoolId: assignment.workerPoolId || null,
      workerJobId: null,
      roleKey: worker?.roleKey || "",
      roleName: worker?.roleName || "",
      paymentType: worker?.paymentType || "",
      shiftSnapshot:
        worker?.acceptanceContext?.shiftSnapshot ||
        executionJob?.attendanceConfig?.shiftSnapshot ||
        null,
      jobStatus: executionJob?.status || "",
      jobTitle: executionJob?.title || "",
    });
  }

  // If the worker has an active execution-job attendance site, that site is the
  // only location shown for check-in. Normal assignedLocationIds are fallback
  // attendance sites, not additional choices during an active job.
  if (!jobBindings.size) {
    for (const locationId of vendor.assignedLocationIds || []) {
      addBinding(normalBindings, locationId, {
        context: "NORMAL",
        source: "VENDOR_ASSIGNMENT",
        executionJobId: null,
        assignmentId: null,
        workerJobId: null,
      });
    }

    const workerJobs = await WorkerJob.find({
      workerId: vendorId,
      isActive: true,
      status: { $in: ACTIVE_WORKER_JOB_STATUSES },
      "assignedAttendanceLocation.locationId": { $ne: null },
    })
      .select(
        "_id assignedAttendanceLocation assignedSite workOrderId poolId participationId roleKey roleName tradeKey status"
      )
      .lean();

    for (const workerJob of workerJobs) {
      addBinding(
        normalBindings,
        workerJob?.assignedAttendanceLocation?.locationId,
        {
          context: "NORMAL",
          source: "WORKER_JOB_ASSIGNMENT",
          executionJobId: null,
          assignmentId: null,
          workerJobId: workerJob._id,
          workOrderId: workerJob.workOrderId || null,
          poolId: workerJob.poolId || null,
          participationId: workerJob.participationId || null,
          roleKey: workerJob.roleKey || "",
          roleName: workerJob.roleName || "",
          tradeKey: workerJob.tradeKey || "",
        }
      );
    }
  }

  const selectedBindings = jobBindings.size ? jobBindings : normalBindings;
  const ids = [...selectedBindings.keys()].map(
    (id) => new mongoose.Types.ObjectId(id)
  );

  if (!ids.length) return [];

  const locations = await AttendanceLocation.find({
    _id: { $in: ids },
    isActive: true,
  }).lean();

  return locations.map((location) => ({
    ...selectedBindings.get(idString(location._id)),
    location,
  }));
}


/**
 * Return the nearest active AttendanceLocation documents for the worker's
 * current GPS position. This intentionally does not require a worker/job
 * assignment link. Assignment-aware bindings remain available for enriching
 * a location with JOB context when such a link exists.
 */
export async function resolveNearestAttendanceLocations({
  vendor,
  latitude,
  longitude,
  maxDistanceM = 20000,
  limit = 30,
}) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];

  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const safeMaxDistance = Math.min(
    Math.max(Number(maxDistanceM) || 20000, 250),
    50000
  );

  // Load assignment-aware bindings only to decorate a matching location with
  // execution-job context. They are NOT used to filter the nearby list.
  const authorizedBindings = await resolveAuthorizedAttendanceBindings({ vendor });
  const bindingByLocationId = new Map(
    authorizedBindings.map((binding) => [idString(binding.locationId), binding])
  );

  let locations = [];
  try {
    locations = await AttendanceLocation.find({
      isActive: true,
      geo: {
        $near: {
          $geometry: { type: "Point", coordinates: [lng, lat] },
          $maxDistance: safeMaxDistance,
        },
      },
    })
      .limit(safeLimit)
      .lean();
  } catch (error) {
    // Legacy records may not have a usable geo field. Fall back to lat/lng and
    // perform the distance sort in memory so those records remain visible.
    locations = await AttendanceLocation.find({
      isActive: true,
      lat: { $type: "number" },
      lng: { $type: "number" },
    })
      .limit(500)
      .lean();
  }

  const results = locations
    .map((location) => {
      const locLat = Number(location?.lat);
      const locLng = Number(location?.lng);
      if (!Number.isFinite(locLat) || !Number.isFinite(locLng)) return null;

      const distanceM = haversineMeters(lat, lng, locLat, locLng);
      if (!Number.isFinite(distanceM) || distanceM > safeMaxDistance) return null;

      const existingBinding = bindingByLocationId.get(idString(location._id));
      const binding = existingBinding || {
        locationId: location._id,
        location,
        contexts: [
          {
            context: "NORMAL",
            source: "NEAREST_ACTIVE_LOCATION",
            executionJobId: null,
            assignmentId: null,
            workerJobId: null,
          },
        ],
      };

      return decorateAuthorizedLocation({ binding, distanceM });
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        (a.distanceM ?? Number.MAX_SAFE_INTEGER) -
        (b.distanceM ?? Number.MAX_SAFE_INTEGER)
    )
    .slice(0, safeLimit);

  return results;
}

export async function resolveAuthorizedAttendanceLocation({
  vendor,
  locationId,
  executionJobId = null,
  workerJobId = null,
}) {
  if (!isValidId(locationId)) {
    return {
      allowed: false,
      code: "ATTENDANCE_LOCATION_REQUIRED",
      message: "Select the work site shown for your attendance.",
    };
  }

  const bindings = await resolveAuthorizedAttendanceBindings({ vendor });
  const match = bindings.find(
    (item) => idString(item.locationId) === idString(locationId)
  );

  if (!match) {
    const location = await AttendanceLocation.findOne({
      _id: locationId,
      isActive: true,
    }).lean();

    if (!location) {
      return {
        allowed: false,
        code: "ATTENDANCE_LOCATION_NOT_FOUND",
        message: "The selected attendance site is not available.",
      };
    }

    const fallbackContext = executionJobId
      ? {
          context: "JOB",
          source: "NEAREST_ACTIVE_LOCATION",
          executionJobId,
          assignmentId: null,
          workerPoolId: null,
          workerJobId: workerJobId || null,
        }
      : {
          context: "NORMAL",
          source: "NEAREST_ACTIVE_LOCATION",
          executionJobId: null,
          assignmentId: null,
          workerPoolId: null,
          workerJobId: workerJobId || null,
        };

    return {
      allowed: true,
      location,
      context: fallbackContext,
      contexts: [fallbackContext],
    };
  }

  let context = null;

  if (executionJobId) {
    context = match.contexts.find(
      (item) =>
        item.context === "JOB" &&
        idString(item.executionJobId) === idString(executionJobId)
    );

    if (!context) {
      return {
        allowed: false,
        code: "EXECUTION_JOB_LOCATION_MISMATCH",
        message: "The selected site does not belong to this job.",
      };
    }
  } else if (workerJobId) {
    context = match.contexts.find(
      (item) => idString(item.workerJobId) === idString(workerJobId)
    );

    if (!context) {
      return {
        allowed: false,
        code: "WORKER_JOB_LOCATION_MISMATCH",
        message: "The selected site does not belong to this assigned work.",
      };
    }
  } else {
    // Prefer a job context whenever the worker has an active execution job.
    context =
      match.contexts.find((item) => item.context === "JOB") ||
      match.contexts.find((item) => item.context === "NORMAL") ||
      match.contexts[0];
  }

  return {
    allowed: true,
    location: match.location,
    context,
    contexts: match.contexts,
  };
}

export function decorateAuthorizedLocation({ binding, distanceM }) {
  const location = binding.location;
  const roundedDistance = Number.isFinite(distanceM)
    ? Math.round(distanceM)
    : null;
  const radiusM = Math.max(25, Number(location.radiusM || 150));
  const jobContext = binding.contexts.find((item) => item.context === "JOB");

  return {
    _id: location._id,
    type: location.type,
    name: location.name,
    address: location.address || "",
    plotNo: location.plotNo || "",
    parentCommunityId: location.parentCommunityId || null,
    lat: location.lat,
    lng: location.lng,
    radiusM,
    distanceM: roundedDistance,
    withinRange:
      roundedDistance == null ? null : roundedDistance <= radiusM,
    attendanceContext: jobContext ? "JOB" : "NORMAL",
    executionJobId: jobContext?.executionJobId || null,
    assignmentId: jobContext?.assignmentId || null,
    workerPoolId: jobContext?.workerPoolId || null,
    jobTitle: jobContext?.jobTitle || "",
    authorizedContexts: binding.contexts,
  };
}
