import mongoose from "mongoose";

const { Schema } = mongoose;

export const WORKER_ATTENDANCE_WINDOW_SOURCE = Object.freeze({
  JOB: "JOB",
  ADMIN_APPROVAL: "ADMIN_APPROVAL",
});

export const WORKER_ATTENDANCE_WINDOW_STATUS = Object.freeze({
  SCHEDULED: "SCHEDULED",
  READY_FOR_CHECKIN: "READY_FOR_CHECKIN",
  CHECKED_IN: "CHECKED_IN",
  CHECKED_OUT: "CHECKED_OUT",
  CANCELLED: "CANCELLED",
  EXPIRED: "EXPIRED",
});

const WorkerAttendanceWindowSchema = new Schema(
  {
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    dateKey: { type: String, required: true, index: true },
    source: {
      type: String,
      enum: Object.values(WORKER_ATTENDANCE_WINDOW_SOURCE),
      required: true,
      index: true,
    },
    sourceKey: { type: String, required: true, trim: true, index: true },
    sourceRef: {
      attendanceAuthorizationId: { type: Schema.Types.ObjectId, ref: "AttendanceAuthorization", default: null },
      attendanceApprovalRequestId: { type: Schema.Types.ObjectId, ref: "AttendanceApprovalRequest", default: null },
      executionJobId: { type: Schema.Types.ObjectId, ref: "execution-jobs", default: null },
      executionJobAssignmentId: { type: Schema.Types.ObjectId, ref: "execution-job-assignments", default: null },
      workerPoolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null },
      participationId: { type: Schema.Types.ObjectId, ref: "worker-pool-participations", default: null },
      attendanceSessionId: { type: Schema.Types.ObjectId, ref: "AttendanceSession", default: null },
    },
    site: {
      attendanceLocationId: { type: Schema.Types.ObjectId, ref: "AttendanceLocation", default: null },
      siteId: { type: Schema.Types.ObjectId, ref: "client-sites", default: null },
      name: { type: String, trim: true, default: "" },
      address: { type: String, trim: true, default: "" },
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      radiusM: { type: Number, default: 150, min: 0 },
    },
    shift: {
      code: { type: String, trim: true, default: "" },
      startHHMM: { type: String, trim: true, default: "" },
      endHHMM: { type: String, trim: true, default: "" },
      policyVersion: { type: String, trim: true, default: "" },
    },
    checkInOpenAt: { type: Date, required: true, index: true },
    checkInCloseAt: { type: Date, required: true },
    checkoutOpenAt: { type: Date, required: true, index: true },
    checkoutCloseAt: { type: Date, required: true },
    readinessTriggerAt: { type: Date, required: true, index: true },
    readinessLeadMinutes: { type: Number, default: 15, min: 0, max: 180 },
    checkedInAt: { type: Date, default: null, index: true },
    checkedOutAt: { type: Date, default: null, index: true },
    status: {
      type: String,
      enum: Object.values(WORKER_ATTENDANCE_WINDOW_STATUS),
      default: WORKER_ATTENDANCE_WINDOW_STATUS.SCHEDULED,
      index: true,
    },
    cancellation: {
      cancelledAt: { type: Date, default: null },
      reason: { type: String, trim: true, default: "" },
      cancelledBy: { type: Schema.Types.ObjectId, default: null },
    },
    expiresAt: { type: Date, required: true, index: true },
    alerts: {
      checkInReadiness: {
        claimedAt: { type: Date, default: null },
        lastAttemptAt: { type: Date, default: null },
        attemptCount: { type: Number, default: 0, min: 0 },
        sentAt: { type: Date, default: null, index: true },
        eventId: { type: String, trim: true, default: "" },
        workerAppEventId: { type: Schema.Types.ObjectId, ref: "WorkerAppEvent", default: null },
        lastError: { type: String, trim: true, default: "" },
        snoozeCount: { type: Number, default: 0, min: 0, max: 20 },
        snoozedAt: { type: Date, default: null },
        snoozeUntil: { type: Date, default: null },
      },
      checkoutDue: {
        triggerAt: { type: Date, default: null, index: true },
        delayMinutes: { type: Number, default: 0, min: 0, max: 240 },
        claimedAt: { type: Date, default: null },
        lastAttemptAt: { type: Date, default: null },
        attemptCount: { type: Number, default: 0, min: 0 },
        sentAt: { type: Date, default: null, index: true },
        eventId: { type: String, trim: true, default: "" },
        workerAppEventId: { type: Schema.Types.ObjectId, ref: "WorkerAppEvent", default: null },
        lastError: { type: String, trim: true, default: "" },
      },
      checkoutOverdue: {
        triggerAt: { type: Date, default: null, index: true },
        delayMinutes: { type: Number, default: 30, min: 0, max: 720 },
        repeatIntervalMinutes: { type: Number, default: 30, min: 5, max: 720 },
        maxRepeatCount: { type: Number, default: 3, min: 1, max: 20 },
        repeatCount: { type: Number, default: 0, min: 0 },
        claimedAt: { type: Date, default: null },
        lastAttemptAt: { type: Date, default: null },
        attemptCount: { type: Number, default: 0, min: 0 },
        lastSentAt: { type: Date, default: null, index: true },
        lastEventId: { type: String, trim: true, default: "" },
        lastWorkerAppEventId: { type: Schema.Types.ObjectId, ref: "WorkerAppEvent", default: null },
        lastError: { type: String, trim: true, default: "" },
        snoozeCount: { type: Number, default: 0, min: 0, max: 20 },
      },
    },
    metadata: { type: Schema.Types.Mixed, default: {} },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, collection: "worker-attendance-windows" }
);

WorkerAttendanceWindowSchema.index({ workerId: 1, dateKey: 1, source: 1, sourceKey: 1 }, { unique: true });
WorkerAttendanceWindowSchema.index({ status: 1, readinessTriggerAt: 1 });
WorkerAttendanceWindowSchema.index({ status: 1, checkoutOpenAt: 1 });
WorkerAttendanceWindowSchema.index({ status: 1, "alerts.checkoutDue.triggerAt": 1 });
WorkerAttendanceWindowSchema.index({ status: 1, "alerts.checkoutOverdue.triggerAt": 1 });
WorkerAttendanceWindowSchema.index({ status: 1, checkoutCloseAt: 1 });
WorkerAttendanceWindowSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export default mongoose.models.WorkerAttendanceWindow ||
  mongoose.model("WorkerAttendanceWindow", WorkerAttendanceWindowSchema);
