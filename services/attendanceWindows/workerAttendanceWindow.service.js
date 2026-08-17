import WorkerAttendanceWindow, {
  WORKER_ATTENDANCE_WINDOW_SOURCE,
  WORKER_ATTENDANCE_WINDOW_STATUS,
} from "../../models/WorkerAttendanceWindow.js";
import { computeCheckInWindow, computeCheckOutWindow, getShiftDefinition } from "../../utils/shiftPolicy.js";
import { toDateKeyIST } from "../../utils/dateKey.js";
import WorkerAppEvent from "../../models/WorkerAppEvent.js";

const IST_OFFSET_MINUTES = 330;
const DEFAULT_READINESS_LEAD_MINUTES = Math.max(0, Number(process.env.WORKER_ALERT_CHECKIN_LEAD_MINUTES || 15));
const DEFAULT_CHECKOUT_DUE_DELAY_MINUTES = Math.max(0, Math.min(240, Number(process.env.WORKER_ALERT_CHECKOUT_DUE_DELAY_MINUTES || 0)));
const DEFAULT_CHECKOUT_OVERDUE_DELAY_MINUTES = Math.max(0, Math.min(720, Number(process.env.WORKER_ALERT_CHECKOUT_OVERDUE_DELAY_MINUTES || 30)));
const DEFAULT_CHECKOUT_OVERDUE_REPEAT_INTERVAL_MINUTES = Math.max(5, Math.min(720, Number(process.env.WORKER_ALERT_CHECKOUT_OVERDUE_REPEAT_INTERVAL_MINUTES || 30)));
const DEFAULT_CHECKOUT_OVERDUE_MAX_REPEAT_COUNT = Math.max(1, Math.min(20, Number(process.env.WORKER_ALERT_CHECKOUT_OVERDUE_MAX_REPEAT_COUNT || 3)));

function validDate(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

export function dateAtIST(dateKey, hhmm) {
  const match = String(dateKey || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const time = String(hhmm || "").match(/^(\d{2}):(\d{2})$/);
  if (!match || !time) return null;
  const [, year, month, day] = match.map(Number);
  const [, hour, minute] = time.map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - IST_OFFSET_MINUTES * 60_000);
}

function normalizedStatus({ checkedInAt, checkedOutAt, expiresAt, cancelledAt, now = new Date() }) {
  if (cancelledAt) return WORKER_ATTENDANCE_WINDOW_STATUS.CANCELLED;
  if (checkedOutAt) return WORKER_ATTENDANCE_WINDOW_STATUS.CHECKED_OUT;
  if (checkedInAt) return WORKER_ATTENDANCE_WINDOW_STATUS.CHECKED_IN;
  if (expiresAt && new Date(expiresAt) <= now) return WORKER_ATTENDANCE_WINDOW_STATUS.EXPIRED;
  return WORKER_ATTENDANCE_WINDOW_STATUS.SCHEDULED;
}

function shiftTimes({ dateKey, shiftCode, startHHMM, endHHMM, checkInGraceMinutes, earlyCheckoutGraceMinutes, checkoutWindowMinutes }) {
  const base = getShiftDefinition(shiftCode);
  const shift = {
    ...base,
    startHHMM: startHHMM || base.startHHMM,
    endHHMM: endHHMM || base.endHHMM,
    graceInEarlyMins: Number.isFinite(Number(checkInGraceMinutes)) ? Number(checkInGraceMinutes) : 60,
    graceInLateMins: Number.isFinite(Number(checkInGraceMinutes)) ? Number(checkInGraceMinutes) : 60,
    earlyCheckoutGraceMins: Number.isFinite(Number(earlyCheckoutGraceMinutes)) ? Number(earlyCheckoutGraceMinutes) : 0,
    graceOutLateMins: Number.isFinite(Number(checkoutWindowMinutes)) ? Number(checkoutWindowMinutes) : 150,
  };
  const inWindow = computeCheckInWindow(shift);
  const outWindow = computeCheckOutWindow(shift);
  return {
    shift,
    checkInOpenAt: dateAtIST(dateKey, inWindow.openHHMM),
    checkInCloseAt: dateAtIST(dateKey, inWindow.closeHHMM),
    checkoutOpenAt: dateAtIST(dateKey, outWindow.openHHMM),
    checkoutCloseAt: dateAtIST(dateKey, outWindow.closeHHMM),
  };
}

async function upsertWindow({ filter, values, session }) {
  const query = WorkerAttendanceWindow.findOneAndUpdate(
    filter,
    { $set: values, $setOnInsert: { version: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  if (session) query.session(session);
  return query;
}

export async function upsertAdminApprovalAttendanceWindow({ authorization, requestId = null, session = null }) {
  if (!authorization) return null;
  const lead = DEFAULT_READINESS_LEAD_MINUTES;
  const checkInOpenAt = validDate(authorization.checkInOpenAt);
  const checkInCloseAt = validDate(authorization.checkInCloseAt);
  const checkoutOpenAt = validDate(authorization.checkoutOpenAt);
  const checkoutCloseAt = validDate(authorization.checkoutCloseAt);
  if (!checkInOpenAt || !checkInCloseAt || !checkoutOpenAt || !checkoutCloseAt) return null;
  const sourceKey = `ADMIN_APPROVAL:${authorization._id}`;
  return upsertWindow({
    filter: { workerId: authorization.workerId, dateKey: authorization.approvedDateKey, source: WORKER_ATTENDANCE_WINDOW_SOURCE.ADMIN_APPROVAL, sourceKey },
    values: {
      workerId: authorization.workerId,
      dateKey: authorization.approvedDateKey,
      source: WORKER_ATTENDANCE_WINDOW_SOURCE.ADMIN_APPROVAL,
      sourceKey,
      sourceRef: {
        attendanceAuthorizationId: authorization._id,
        attendanceApprovalRequestId: requestId || authorization.requestId,
      },
      site: {
        attendanceLocationId: authorization.attendanceLocationId || null,
        name: authorization.approvedLocationSnapshot?.name || "",
        address: authorization.approvedLocationSnapshot?.address || "",
        latitude: authorization.approvedLocationSnapshot?.latitude ?? null,
        longitude: authorization.approvedLocationSnapshot?.longitude ?? null,
        radiusM: Number(authorization.approvedLocationSnapshot?.radiusM || 150),
      },
      shift: { code: authorization.shiftCode || "", startHHMM: "", endHHMM: "", policyVersion: "ADMIN_APPROVAL_WINDOW_V1" },
      checkInOpenAt,
      checkInCloseAt,
      checkoutOpenAt,
      checkoutCloseAt,
      readinessTriggerAt: new Date(checkInOpenAt.getTime() - lead * 60_000),
      readinessLeadMinutes: lead,
      expiresAt: validDate(authorization.expiresAt) || checkoutCloseAt,
      status: normalizedStatus({ expiresAt: authorization.expiresAt }),
      metadata: { sourceAuthority: "AttendanceAuthorization", authorizationStatus: authorization.status },
    },
    session,
  });
}

export async function upsertJobAttendanceWindow({ workerId, job, assignment, acceptanceContext = {}, dateKey, session = null }) {
  if (!workerId || !job?._id || !assignment?._id) return null;
  const resolvedDateKey = dateKey || toDateKeyIST(job.target?.startAt || new Date());
  const shiftSnapshot = acceptanceContext.shiftSnapshot || {};
  const times = shiftTimes({
    dateKey: resolvedDateKey,
    shiftCode: shiftSnapshot.shiftCode || "SHIFT_09_18",
    startHHMM: shiftSnapshot.startHHMM,
    endHHMM: shiftSnapshot.endHHMM,
    checkInGraceMinutes: shiftSnapshot.checkInGraceMinutes,
    earlyCheckoutGraceMinutes: shiftSnapshot.earlyCheckoutGraceMinutes,
    checkoutWindowMinutes: shiftSnapshot.checkoutWindowMinutes,
  });
  const lead = DEFAULT_READINESS_LEAD_MINUTES;
  const sourceKey = `JOB:${job._id}:${assignment._id}`;
  const location = acceptanceContext.attendanceLocationSnapshot || {};
  return upsertWindow({
    filter: { workerId, dateKey: resolvedDateKey, source: WORKER_ATTENDANCE_WINDOW_SOURCE.JOB, sourceKey },
    values: {
      workerId,
      dateKey: resolvedDateKey,
      source: WORKER_ATTENDANCE_WINDOW_SOURCE.JOB,
      sourceKey,
      sourceRef: {
        executionJobId: job._id,
        executionJobAssignmentId: assignment._id,
        workerPoolId: acceptanceContext.poolId || null,
        participationId: acceptanceContext.participationId || null,
      },
      site: {
        attendanceLocationId: acceptanceContext.attendanceLocationId || null,
        siteId: job.siteId || null,
        name: location.name || job.siteSnapshot?.name || job.title || "Assigned work site",
        address: location.address || job.geoLocation?.formattedAddress || "",
        latitude: location.latitude ?? job.geoLocation?.latitude ?? null,
        longitude: location.longitude ?? job.geoLocation?.longitude ?? null,
        radiusM: Number(location.radiusM || job.geoLocation?.radiusMeters || 150),
      },
      shift: {
        code: times.shift.code || shiftSnapshot.shiftCode || "SHIFT_09_18",
        startHHMM: times.shift.startHHMM,
        endHHMM: times.shift.endHHMM,
        policyVersion: String(shiftSnapshot.version || "EXECUTION_JOB_SHIFT_V1"),
      },
      checkInOpenAt: times.checkInOpenAt,
      checkInCloseAt: times.checkInCloseAt,
      checkoutOpenAt: times.checkoutOpenAt,
      checkoutCloseAt: times.checkoutCloseAt,
      readinessTriggerAt: new Date(times.checkInOpenAt.getTime() - lead * 60_000),
      readinessLeadMinutes: lead,
      expiresAt: times.checkoutCloseAt,
      status: normalizedStatus({ expiresAt: times.checkoutCloseAt }),
      metadata: { sourceAuthority: "ExecutionJobAssignment", jobStatus: job.status, assignmentStatus: assignment.status },
    },
    session,
  });
}

export async function syncAttendanceWindowFromSession(attendanceSession, { mongoSession = null } = {}) {
  if (!attendanceSession?.vendorId || !attendanceSession?.dateKey) return null;
  const source = attendanceSession.executionJob?.executionJobId
    ? WORKER_ATTENDANCE_WINDOW_SOURCE.JOB
    : WORKER_ATTENDANCE_WINDOW_SOURCE.ADMIN_APPROVAL;
  const sourceId = source === WORKER_ATTENDANCE_WINDOW_SOURCE.JOB
    ? attendanceSession.executionJob.executionJobId
    : attendanceSession.attendanceContextSnapshot?.attendanceAuthorizationId;
  const filter = sourceId
    ? { workerId: attendanceSession.vendorId, dateKey: attendanceSession.dateKey, source, sourceKey: { $regex: String(sourceId) } }
    : { workerId: attendanceSession.vendorId, dateKey: attendanceSession.dateKey, source };
  const existing = await WorkerAttendanceWindow.findOne(filter).sort({ createdAt: -1 }).session(mongoSession || null);
  if (!existing) return null;

  const checkoutDueTriggerAt = existing.checkoutOpenAt
    ? new Date(new Date(existing.checkoutOpenAt).getTime() + DEFAULT_CHECKOUT_DUE_DELAY_MINUTES * 60_000)
    : null;
  const checkoutOverdueTriggerAt = checkoutDueTriggerAt
    ? new Date(checkoutDueTriggerAt.getTime() + DEFAULT_CHECKOUT_OVERDUE_DELAY_MINUTES * 60_000)
    : null;

  const query = WorkerAttendanceWindow.findOneAndUpdate(
    { _id: existing._id },
    {
      $set: {
        "sourceRef.attendanceSessionId": attendanceSession._id,
        checkedInAt: attendanceSession.checkInAt || null,
        checkedOutAt: attendanceSession.checkOutAt || null,
        status: normalizedStatus({ checkedInAt: attendanceSession.checkInAt, checkedOutAt: attendanceSession.checkOutAt }),
        ...(attendanceSession.checkOutAt
          ? {
              "alerts.checkoutDue.claimedAt": null,
              "alerts.checkoutOverdue.claimedAt": null,
              "alerts.checkoutOverdue.triggerAt": null,
            }
          : {}),
        ...(attendanceSession.checkInAt && !attendanceSession.checkOutAt && checkoutDueTriggerAt
          ? {
              "alerts.checkoutDue.triggerAt": checkoutDueTriggerAt,
              "alerts.checkoutDue.delayMinutes": DEFAULT_CHECKOUT_DUE_DELAY_MINUTES,
              ...(checkoutOverdueTriggerAt
                ? {
                    "alerts.checkoutOverdue.triggerAt": checkoutOverdueTriggerAt,
                    "alerts.checkoutOverdue.delayMinutes": DEFAULT_CHECKOUT_OVERDUE_DELAY_MINUTES,
                    "alerts.checkoutOverdue.repeatIntervalMinutes": DEFAULT_CHECKOUT_OVERDUE_REPEAT_INTERVAL_MINUTES,
                    "alerts.checkoutOverdue.maxRepeatCount": DEFAULT_CHECKOUT_OVERDUE_MAX_REPEAT_COUNT,
                  }
                : {}),
            }
          : {}),
      },
    },
    { new: true }
  );
  if (mongoSession) query.session(mongoSession);
  const updated = await query;

  if (attendanceSession.checkOutAt && updated?._id) {
    const expireQuery = WorkerAppEvent.updateMany(
      {
        workerId: attendanceSession.vendorId,
        type: { $in: ["CHECKOUT_DUE", "CHECKOUT_OVERDUE"] },
        status: { $in: ["CREATED", "DELIVERED", "SEEN"] },
        "payload.data.attendanceWindowId": String(updated._id),
      },
      {
        $set: {
          status: "EXPIRED",
          expiresAt: new Date(),
          deliverySource: "ATTENDANCE_CHECKOUT_COMPLETED",
        },
      }
    );
    if (mongoSession) expireQuery.session(mongoSession);
    await expireQuery;
  }

  return updated;
}

export async function cancelAttendanceWindow({ workerId, source, sourceKey, reason = "", cancelledBy = null }) {
  return WorkerAttendanceWindow.findOneAndUpdate(
    { workerId, source, sourceKey },
    { $set: { status: WORKER_ATTENDANCE_WINDOW_STATUS.CANCELLED, cancellation: { cancelledAt: new Date(), reason, cancelledBy } } },
    { new: true }
  );
}
