import mongoose from "mongoose";
import AttendanceSession from "../../models/AttendanceSession.js";
import AttendanceApprovalRequest from "../../models/attendanceApproval/AttendanceApprovalRequest.js";
import {
  ACTIVE_ATTENDANCE_APPROVAL_STATUSES,
  ATTENDANCE_APPROVAL_AUDIT_ACTION,
  ATTENDANCE_APPROVAL_STATUS,
} from "../../constants/attendanceApproval.js";
import { writeAttendanceApprovalAudit } from "./attendanceApprovalAudit.service.js";
import { findNearestActiveAttendanceSupervisor } from "./attendanceApprovalSupervisor.service.js";
import { findWorkerAttendanceEligibleExecutionJobs } from "../executionJobs/workerActiveExecutionJob.service.js";

export function getISTDateKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getISTTimeParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)])
  );

  return {
    hour: Number(values.hour || 0),
    minute: Number(values.minute || 0),
    second: Number(values.second || 0),
  };
}

function addDaysToDateKey(dateKey, days) {
  const base = new Date(`${dateKey}T12:00:00+05:30`);
  base.setUTCDate(base.getUTCDate() + Number(days || 0));
  return getISTDateKey(base);
}

function istDateTime(dateKey, hour, minute = 0, second = 0) {
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const ss = String(second).padStart(2, "0");
  return new Date(`${dateKey}T${hh}:${mm}:${ss}+05:30`);
}

function endOfISTDateKey(dateKey) {
  return new Date(`${dateKey}T23:59:59.999+05:30`);
}

export function resolveAttendanceApprovalSchedule(now = new Date()) {
  const todayKey = getISTDateKey(now);
  const { hour, minute, second } = getISTTimeParts(now);
  const secondsNow = hour * 3600 + minute * 60 + second;

  // Before 08:00 IST, the 07:00–19:00 shift is the applicable shift.
  if (secondsNow < 8 * 3600) {
    return {
      requestTiming: "TODAY_SHIFT_07_19",
      shiftCode: "SHIFT_07_19",
      targetDateKey: todayKey,
      isNextDay: false,
      checkInOpenAt: istDateTime(todayKey, 6, 0),
      checkInCloseAt: istDateTime(todayKey, 8, 0),
      checkoutOpenAt: istDateTime(todayKey, 19, 0),
      checkoutCloseAt: istDateTime(todayKey, 21, 30),
      countdownTargetAt:
        secondsNow < 6 * 3600
          ? istDateTime(todayKey, 6, 0)
          : null,
      resolvedAt: now,
      resolvedTimeZone: "Asia/Kolkata",
    };
  }

  // From 08:00 through exactly 10:00 IST, use today's 09:00–18:00 shift.
  if (secondsNow <= 10 * 3600) {
    return {
      requestTiming: "TODAY_SHIFT_09_18",
      shiftCode: "SHIFT_09_18",
      targetDateKey: todayKey,
      isNextDay: false,
      checkInOpenAt: istDateTime(todayKey, 8, 0),
      checkInCloseAt: istDateTime(todayKey, 10, 0),
      checkoutOpenAt: istDateTime(todayKey, 18, 0),
      checkoutCloseAt: istDateTime(todayKey, 20, 30),
      countdownTargetAt: null,
      resolvedAt: now,
      resolvedTimeZone: "Asia/Kolkata",
    };
  }

  // After 10:00 IST, every new request is scheduled for tomorrow.
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  return {
    requestTiming: "TOMORROW_SHIFT_09_18",
    shiftCode: "SHIFT_09_18",
    targetDateKey: tomorrowKey,
    isNextDay: true,
    checkInOpenAt: istDateTime(tomorrowKey, 8, 0),
    checkInCloseAt: istDateTime(tomorrowKey, 10, 0),
    checkoutOpenAt: istDateTime(tomorrowKey, 18, 0),
    checkoutCloseAt: istDateTime(tomorrowKey, 20, 30),
    countdownTargetAt: istDateTime(tomorrowKey, 8, 0),
    resolvedAt: now,
    resolvedTimeZone: "Asia/Kolkata",
  };
}

function normalizeLocation(payload = {}) {
  const latitude = Number(payload.latitude ?? payload.lat);
  const longitude = Number(payload.longitude ?? payload.lng);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    const error = new Error("Valid worker latitude and longitude are required");
    error.code = "VALID_LOCATION_REQUIRED";
    error.statusCode = 400;
    throw error;
  }
  return {
    latitude,
    longitude,
    accuracy: Number.isFinite(Number(payload.accuracy)) ? Number(payload.accuracy) : null,
    address: String(payload.address || payload.formattedAddress || "").trim(),
    source: "WORKER_DEVICE",
  };
}


export async function createWorkerAttendanceApprovalRequest({ worker, location, device = {} }) {
  const workerId = worker?._id;
  if (!workerId) {
    const error = new Error("Authenticated worker is required");
    error.statusCode = 401;
    throw error;
  }
  if (worker.isActive === false || worker.isRestricted === true || worker.approvalStatus !== "APPROVED") {
    const error = new Error("Worker is not eligible to request attendance approval");
    error.code = "WORKER_NOT_ELIGIBLE";
    error.statusCode = 403;
    throw error;
  }

  const requestedLocation = normalizeLocation(location);
  const requestSchedule = resolveAttendanceApprovalSchedule(new Date());
  const requestedDateKey = requestSchedule.targetDateKey;

  const openSession = await AttendanceSession.findOne({
    vendorId: workerId,
    status: { $in: ["OPEN", "CHECKED_IN", "ACTIVE"] },
  }).select("_id").lean();
  if (openSession) {
    const error = new Error("An attendance session is already active");
    error.code = "OPEN_ATTENDANCE_SESSION_EXISTS";
    error.statusCode = 409;
    throw error;
  }

  const activeExecutionJobs = await findWorkerAttendanceEligibleExecutionJobs(workerId);
  const activeExecutionJobIds = activeExecutionJobs.map((job) => job._id);
  if (activeExecutionJobIds.length > 0) {
    const error = new Error("An assigned job is available. Use job attendance instead");
    error.code = "ACTIVE_EXECUTION_JOB_EXISTS";
    error.statusCode = 409;
    error.details = { executionJobIds: activeExecutionJobIds };
    throw error;
  }

  const existing = await AttendanceApprovalRequest.findOne({
    workerId,
    requestedDateKey,
    status: { $in: ACTIVE_ATTENDANCE_APPROVAL_STATUSES },
  }).lean();
  if (existing) {
    return { request: existing, created: false, duplicate: true };
  }

  const supervisor = await findNearestActiveAttendanceSupervisor(requestedLocation);
  if (!supervisor) {
    const error = new Error("No active supervisor is available in this area");
    error.code = "NO_ACTIVE_SUPERVISOR_AVAILABLE";
    error.statusCode = 409;
    throw error;
  }

  try {
    const request = await AttendanceApprovalRequest.create({
      workerId,
      requestedDateKey,
      requestedLocation,
      requestSchedule,
      workerSnapshot: {
        name: worker.profile?.fullName || worker.fullName || worker.username || "",
        mobile: worker.mobile || "",
        photoUrl: worker.profile?.photoUrl || "",
        department: worker.department || "",
        skills: Array.isArray(worker.skills) ? worker.skills : [],
        preferredLanguage: worker.profile?.preferredLanguage || "en",
        approvalStatus: worker.approvalStatus || "",
      },
      attendanceScope: { checkInAllowed: true, checkoutAllowed: true },
      assignedSupervisorId: supervisor._id,
      supervisorAssignment: {
        assignmentSource: "NEAREST_ACTIVE",
        distanceMeters: Number.isFinite(Number(supervisor.distanceMeters)) ? Number(supervisor.distanceMeters) : null,
        assignedAt: new Date(),
      },
      activeExecutionJobIdsAtRequest: [],
      openAttendanceSessionIdAtRequest: null,
      expiresAt: endOfISTDateKey(requestedDateKey),
    });

    await writeAttendanceApprovalAudit({
      requestId: request._id,
      workerId,
      action: ATTENDANCE_APPROVAL_AUDIT_ACTION.REQUESTED,
      toStatus: request.status,
      actorType: "WORKER",
      actorId: workerId,
      metadata: {
        device,
        requestedLocation,
        requestSchedule,
      },
    });
    await writeAttendanceApprovalAudit({
      requestId: request._id,
      workerId,
      action: ATTENDANCE_APPROVAL_AUDIT_ACTION.SUPERVISOR_ASSIGNED,
      toStatus: request.status,
      actorType: "SYSTEM",
      metadata: {
        supervisorId: supervisor._id,
        assignmentSource: "NEAREST_ACTIVE",
        distanceMeters: supervisor.distanceMeters ?? null,
      },
    });

    return { request: request.toObject(), created: true, duplicate: false };
  } catch (error) {
    if (error?.code === 11000) {
      const request = await AttendanceApprovalRequest.findOne({ workerId, requestedDateKey }).lean();
      return { request, created: false, duplicate: true };
    }
    throw error;
  }
}

export async function getCurrentWorkerAttendanceApproval(workerId, now = new Date()) {
  const todayKey = getISTDateKey(now);
  const tomorrowKey = addDaysToDateKey(todayKey, 1);
  const currentSchedule = resolveAttendanceApprovalSchedule(now);

  const requests = await AttendanceApprovalRequest.find({
    workerId,
    requestedDateKey: { $in: [todayKey, tomorrowKey] },
    status: {
      $in: [
        ...ACTIVE_ATTENDANCE_APPROVAL_STATUSES,
        ATTENDANCE_APPROVAL_STATUS.REJECTED,
      ],
    },
  })
    .sort({ requestedAt: -1 })
    .populate("assignedSupervisorId", "name role")
    .lean();

  if (!requests.length) return null;

  // Prefer the request that belongs to the currently actionable approval date.
  // Example: after today's check-in cutoff, a rejected/expired today request
  // must not block a new request for tomorrow.
  const request =
    requests.find(
      (item) =>
        String(item?.requestedDateKey || "") ===
        String(currentSchedule.targetDateKey || "")
    ) ||
    requests[0];

  if (
    request.expiresAt &&
    new Date(request.expiresAt) < now &&
    ACTIVE_ATTENDANCE_APPROVAL_STATUSES.includes(request.status)
  ) {
    await AttendanceApprovalRequest.updateOne(
      { _id: request._id, status: request.status },
      { $set: { status: ATTENDANCE_APPROVAL_STATUS.EXPIRED } }
    );
    request.status = ATTENDANCE_APPROVAL_STATUS.EXPIRED;
  }

  return request;
}
