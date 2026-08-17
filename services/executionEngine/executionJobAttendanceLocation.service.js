import AttendanceLocation from "../../models/AttendanceLocation.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";

const DEFAULT_RADIUS_M = 150;
const MAX_REUSE_DISTANCE_M = 75;
const EARTH_RADIUS_M = 6371000;

const text = (value) => String(value || "").trim();
const numberOrNull = (value) => {
  const valueAsNumber = Number(value);
  return Number.isFinite(valueAsNumber) ? valueAsNumber : null;
};

function validCoordinates(latitude, longitude) {
  const lat = numberOrNull(latitude);
  const lng = numberOrNull(longitude);
  if (lat === null || lng === null) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  return !(Math.abs(lat) < 0.000001 && Math.abs(lng) < 0.000001);
}

function coordinateCandidate(value, source) {
  if (!value || typeof value !== "object") return null;

  const directLat = numberOrNull(value.latitude ?? value.lat);
  const directLng = numberOrNull(value.longitude ?? value.lng);
  if (validCoordinates(directLat, directLng)) {
    return { latitude: directLat, longitude: directLng, source };
  }

  const geoCoordinates = value.geo?.coordinates || value.coordinates;
  if (Array.isArray(geoCoordinates) && geoCoordinates.length >= 2) {
    const latitude = numberOrNull(geoCoordinates[1]);
    const longitude = numberOrNull(geoCoordinates[0]);
    if (validCoordinates(latitude, longitude)) {
      return { latitude, longitude, source: `${source}_GEOJSON` };
    }
  }

  return null;
}

function resolveCoordinates(job) {
  const candidates = [
    coordinateCandidate(job.geoLocation, "EXECUTION_JOB_GEO_LOCATION"),
    coordinateCandidate(job.siteSnapshot, "EXECUTION_JOB_SITE_SNAPSHOT"),
    coordinateCandidate(job.readiness?.reachedLocation, "READINESS_REACHED_LOCATION"),
    coordinateCandidate(job.geo, "EXECUTION_JOB_GEO"),
  ].filter(Boolean);

  return candidates[0] || null;
}

function resolveSite(job, coordinates) {
  const snapshot = job.siteSnapshot || {};
  const workLocation = job.workLocation || {};
  const geoLocation = job.geoLocation || {};

  return {
    name:
      text(snapshot.name) ||
      text(snapshot.siteName) ||
      text(job.title) ||
      "Execution Job Site",
    address:
      text(geoLocation.formattedAddress) ||
      text(snapshot.address) ||
      text(workLocation.locationLabel),
    area: text(snapshot.area) || text(workLocation.locationLabel),
    city: text(snapshot.city),
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    radiusM: Math.max(
      25,
      numberOrNull(geoLocation.radiusMeters) ||
        numberOrNull(snapshot.radiusMeters ?? snapshot.radiusM) ||
        DEFAULT_RADIUS_M
    ),
    coordinateSource: coordinates.source,
  };
}

function radians(degrees) {
  return (degrees * Math.PI) / 180;
}

function distanceMeters(a, b) {
  const dLat = radians(b.latitude - a.latitude);
  const dLng = radians(b.longitude - a.longitude);
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const value =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

async function findReusableLocation(job, site) {
  const linked = await AttendanceLocation.findOne({
    isActive: true,
    type: "SITE",
    $or: [
      { "meta.executionJobId": job._id },
      ...(job.siteId ? [{ "meta.siteId": job.siteId }] : []),
    ],
  });

  if (linked && validCoordinates(linked.lat, linked.lng)) return linked;

  const candidates = await AttendanceLocation.find({
    isActive: true,
    type: "SITE",
    lat: { $gte: site.latitude - 0.0015, $lte: site.latitude + 0.0015 },
    lng: { $gte: site.longitude - 0.0015, $lte: site.longitude + 0.0015 },
  });

  return (
    candidates
      .filter((candidate) => validCoordinates(candidate.lat, candidate.lng))
      .map((candidate) => ({
        candidate,
        distance: distanceMeters(site, {
          latitude: Number(candidate.lat),
          longitude: Number(candidate.lng),
        }),
      }))
      .filter((entry) => entry.distance <= MAX_REUSE_DISTANCE_M)
      .sort((a, b) => a.distance - b.distance)[0]?.candidate || null
  );
}

async function syncPoolLocation(job, location, site) {
  await WorkerPool.updateMany(
    {
      executionJobId: job._id,
      isActive: true,
      status: { $nin: ["CANCELLED", "CLOSED"] },
    },
    {
      $set: {
        attendanceLocationId: location._id,
        attendanceLocationSnapshot: {
          name: location.name || site.name,
          address: location.address || site.address,
          latitude: Number(location.lat),
          longitude: Number(location.lng),
          radiusM: Number(location.radiusM || site.radiusM || DEFAULT_RADIUS_M),
        },
      },
    }
  );
}

export async function ensureExecutionJobAttendanceLocation({
  executionJobId,
  triggerSource = "SITE_READINESS_READY",
} = {}) {
  const job = await ExecutionJob.findById(executionJobId);
  if (!job) {
    throw Object.assign(new Error("EXECUTION_JOB_NOT_FOUND"), {
      code: "EXECUTION_JOB_NOT_FOUND",
      statusCode: 404,
    });
  }

  if (String(job.readiness?.status || "").toUpperCase() !== "READY") {
    throw Object.assign(new Error("SITE_READINESS_REQUIRED_BEFORE_ATTENDANCE_SETUP"), {
      code: "SITE_READINESS_REQUIRED_BEFORE_ATTENDANCE_SETUP",
      statusCode: 409,
    });
  }

  const existingLinkedId = job.attendanceSetup?.attendanceLocationId;
  if (existingLinkedId) {
    const linked = await AttendanceLocation.findOne({
      _id: existingLinkedId,
      isActive: true,
      type: "SITE",
    });
    if (linked && validCoordinates(linked.lat, linked.lng)) {
      const coordinates = {
        latitude: Number(linked.lat),
        longitude: Number(linked.lng),
        source: job.attendanceSetup?.coordinateSource || "EXISTING_LINK",
      };
      const site = resolveSite(job, coordinates);
      await syncPoolLocation(job, linked, site);
      return { job, location: linked, created: false, alreadyReady: true, site };
    }
  }

  job.attendanceSetup = {
    ...(job.attendanceSetup?.toObject?.() || job.attendanceSetup || {}),
    status: "CREATING",
    source: triggerSource,
    lastAttemptAt: new Date(),
    lastError: "",
  };
  await job.save();

  try {
    const coordinates = resolveCoordinates(job);
    if (!coordinates) {
      throw Object.assign(new Error("EXECUTION_JOB_VALID_SITE_COORDINATES_REQUIRED"), {
        code: "EXECUTION_JOB_VALID_SITE_COORDINATES_REQUIRED",
        statusCode: 422,
      });
    }

    const site = resolveSite(job, coordinates);
    let location = await findReusableLocation(job, site);
    let created = false;

    if (!location) {
      location = await AttendanceLocation.create({
        projectId: job.optionalWorkOrderId ? String(job.optionalWorkOrderId) : null,
        type: "SITE",
        name: site.name,
        address: site.address,
        lat: site.latitude,
        lng: site.longitude,
        radiusM: site.radiusM,
        isActive: true,
        attendancePolicy: { requireAssignment: true },
        meta: {
          source: "EXECUTION_JOB_READINESS",
          executionJobId: job._id,
          siteId: job.siteId || null,
          optionalWorkOrderId: job.optionalWorkOrderId || null,
          jobCode: job.jobCode || "",
          coordinateSource: site.coordinateSource,
          createdForReadinessAt: new Date(),
        },
      });
      created = true;
    } else {
      location.meta = {
        ...(location.meta || {}),
        executionJobId: job._id,
        siteId: job.siteId || location.meta?.siteId || null,
        jobCode: job.jobCode || location.meta?.jobCode || "",
        linkedFromReadinessAt: new Date(),
      };
      await location.save();
    }

    job.attendanceSetup = {
      ...(job.attendanceSetup?.toObject?.() || job.attendanceSetup || {}),
      status: "READY",
      attendanceLocationId: location._id,
      source: triggerSource,
      coordinateSource: site.coordinateSource,
      radiusM: Number(location.radiusM || site.radiusM),
      preparedAt: job.attendanceSetup?.preparedAt || new Date(),
      lastAttemptAt: new Date(),
      lastError: "",
      version: 1,
    };
    await job.save();
    await syncPoolLocation(job, location, site);

    return { job, location, site, created, alreadyReady: false };
  } catch (error) {
    await ExecutionJob.findByIdAndUpdate(job._id, {
      $set: {
        "attendanceSetup.status": "FAILED",
        "attendanceSetup.source": triggerSource,
        "attendanceSetup.lastAttemptAt": new Date(),
        "attendanceSetup.lastError": error?.message || "ATTENDANCE_LOCATION_SETUP_FAILED",
      },
    });
    throw error;
  }
}
