import mongoose from "mongoose";

const WorkerSitePresenceStateSchema = new mongoose.Schema(
  {
    workerId: { type: mongoose.Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    attendanceSessionId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceSession", required: true, unique: true, index: true },
    attendanceWindowId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkerAttendanceWindow", default: null, index: true },
    siteId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation", default: null, index: true },
    state: {
      type: String,
      enum: ["INSIDE", "CANDIDATE_OUTSIDE", "CONFIRMED_OUTSIDE", "RETURN_CANDIDATE", "PAUSED_EXCEPTION"],
      default: "INSIDE",
      index: true,
    },
    firstOutsideAt: { type: Date, default: null },
    confirmedOutsideAt: { type: Date, default: null },
    firstReturnAt: { type: Date, default: null },
    returnedAt: { type: Date, default: null },
    consecutiveOutsideReadings: { type: Number, default: 0 },
    consecutiveInsideReadings: { type: Number, default: 0 },
    latestDistanceMeters: { type: Number, default: null },
    maximumDistanceMeters: { type: Number, default: 0 },
    latestAccuracyMeters: { type: Number, default: null },
    latestSampleAt: { type: Date, default: null },
    geofenceSnapshot: {
      mode: { type: String, enum: ["CIRCLE", "POLYGON", "MULTI_POLYGON", "UNAVAILABLE"], default: "UNAVAILABLE" },
      radiusMeters: { type: Number, default: null },
      exitThresholdMeters: { type: Number, default: null },
      returnThresholdMeters: { type: Number, default: null },
      exitBufferMeters: { type: Number, default: null },
      returnBufferMeters: { type: Number, default: null },
    },
    policySnapshot: {
      version: { type: String, default: "SITE_EXIT_DETECTION_V1" },
      maxAccuracyMeters: { type: Number, default: 80 },
      requiredOutsideReadings: { type: Number, default: 3 },
      requiredInsideReadings: { type: Number, default: 2 },
      minimumOutsideDwellSeconds: { type: Number, default: 60 },
      minimumReturnDwellSeconds: { type: Number, default: 30 },
    },
    exception: {
      active: { type: Boolean, default: false },
      type: { type: String, default: "" },
      reason: { type: String, default: "" },
      validUntil: { type: Date, default: null },
    },
    alertDispatchEnabled: { type: Boolean, default: false },
    lastEvaluation: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

WorkerSitePresenceStateSchema.index({ workerId: 1, state: 1, updatedAt: -1 });

export default mongoose.models.WorkerSitePresenceState ||
  mongoose.model("WorkerSitePresenceState", WorkerSitePresenceStateSchema);
