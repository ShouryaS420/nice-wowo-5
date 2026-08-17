import AttendanceLocation from "../../models/AttendanceLocation.js";

const normalize = (value = "") => String(value || "").trim().toUpperCase();
const numberOrNull = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

function buildLocationSnapshot(location, fallback = {}) {
  return {
    locationId: location?._id || fallback.locationId || null,
    name: location?.name || fallback.name || "Assigned work site",
    type: location?.type || fallback.type || "SITE",
    address: location?.address || fallback.address || "",
    latitude: numberOrNull(location?.lat ?? fallback.latitude),
    longitude: numberOrNull(location?.lng ?? fallback.longitude),
    radiusM: Math.max(25, numberOrNull(location?.radiusM ?? fallback.radiusM) || 150),
  };
}

function resolveShiftSnapshot(job = {}) {
  const attendanceConfig = job.attendanceConfig || {};
  const shiftCode = normalize(attendanceConfig.shiftCode || attendanceConfig.shiftId || "SHIFT_09_18");
  return {
    shiftCode,
    startHHMM: attendanceConfig.startHHMM || attendanceConfig.shiftStart || "",
    endHHMM: attendanceConfig.endHHMM || attendanceConfig.shiftEnd || "",
    checkInGraceMinutes: numberOrNull(attendanceConfig.checkInGraceMinutes),
    earlyCheckoutGraceMinutes: numberOrNull(attendanceConfig.earlyCheckoutGraceMinutes),
    checkoutWindowMinutes: numberOrNull(attendanceConfig.checkoutWindowMinutes),
    source: "EXECUTION_JOB_ACCEPTANCE",
    version: Number(attendanceConfig.policyVersion || 1),
    lockedAt: new Date(),
  };
}

export async function resolveExecutionJobAcceptanceBindings({ job, pool, session } = {}) {
  if (!job || !pool) {
    throw Object.assign(new Error("EXECUTION_JOB_ACCEPTANCE_CONTEXT_REQUIRED"), {
      code: "EXECUTION_JOB_ACCEPTANCE_CONTEXT_REQUIRED",
      statusCode: 409,
    });
  }

  const jobLocationId = job.attendanceSetup?.attendanceLocationId;
  const poolLocationId = pool.attendanceLocationId;
  const locationId = jobLocationId || poolLocationId;

  if (normalize(job.attendanceSetup?.status) !== "READY" || !locationId) {
    throw Object.assign(new Error("EXECUTION_JOB_ATTENDANCE_LOCATION_NOT_READY"), {
      code: "EXECUTION_JOB_ATTENDANCE_LOCATION_NOT_READY",
      statusCode: 409,
    });
  }

  if (jobLocationId && poolLocationId && String(jobLocationId) !== String(poolLocationId)) {
    throw Object.assign(new Error("EXECUTION_JOB_ATTENDANCE_LOCATION_MISMATCH"), {
      code: "EXECUTION_JOB_ATTENDANCE_LOCATION_MISMATCH",
      statusCode: 409,
    });
  }

  const query = AttendanceLocation.findOne({
    _id: locationId,
    isActive: true,
    type: "SITE",
  });
  if (session) query.session(session);
  const location = await query;

  const snapshot = buildLocationSnapshot(location, {
    locationId,
    ...(pool.attendanceLocationSnapshot?.toObject?.() || pool.attendanceLocationSnapshot || {}),
  });

  if (!location || snapshot.latitude === null || snapshot.longitude === null) {
    throw Object.assign(new Error("EXECUTION_JOB_ATTENDANCE_LOCATION_INVALID"), {
      code: "EXECUTION_JOB_ATTENDANCE_LOCATION_INVALID",
      statusCode: 409,
    });
  }

  return {
    attendanceLocationId: location._id,
    attendanceLocationSnapshot: snapshot,
    shiftSnapshot: resolveShiftSnapshot(job),
    bindingVersion: 1,
    linkedAt: new Date(),
  };
}

export function buildWorkerAcceptanceSnapshot({ offer, job, pool, participationId, paymentSnapshot, bindings } = {}) {
  return {
    offerId: offer?._id || null,
    poolId: pool?._id || null,
    participationId: participationId || null,
    executionJobId: job?._id || null,
    attendanceLocationId: bindings?.attendanceLocationId || null,
    attendanceLocationSnapshot: bindings?.attendanceLocationSnapshot || null,
    shiftSnapshot: bindings?.shiftSnapshot || null,
    paymentSnapshot: paymentSnapshot || null,
    acceptedAt: new Date(),
    version: 1,
  };
}
