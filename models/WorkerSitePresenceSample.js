import mongoose from "mongoose";

const WorkerSitePresenceSampleSchema = new mongoose.Schema(
  {
    sampleKey: { type: String, required: true, unique: true, index: true },
    workerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "vendor-users",
      required: true,
      index: true,
    },
    attendanceSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AttendanceSession",
      required: true,
      index: true,
    },
    attendanceWindowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WorkerAttendanceWindow",
      default: null,
      index: true,
    },
    siteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AttendanceLocation",
      default: null,
      index: true,
    },
    point: {
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
      accuracyMeters: { type: Number, default: null },
      altitudeMeters: { type: Number, default: null },
      speedMps: { type: Number, default: null },
      headingDegrees: { type: Number, default: null },
    },
    capturedAt: { type: Date, required: true, index: true },
    receivedAt: { type: Date, default: Date.now, index: true },
    source: {
      type: String,
      enum: ["BACKGROUND_LOCATION", "FOREGROUND_RECONCILE", "MANUAL_DIAGNOSTIC"],
      default: "BACKGROUND_LOCATION",
    },
    language: { type: String, enum: ["en", "hi", "mr"], default: "en" },
    deviceTimestamp: { type: Date, default: null },
    deviceSnapshot: {
      taskStarted: { type: Boolean, default: null },
      samplingProfile: { type: String, default: "" },
      foregroundPermission: { type: String, default: "" },
      backgroundPermission: { type: String, default: "" },
      appState: { type: String, default: "" },
    },
    sessionSnapshot: {
      attendanceContext: { type: String, default: "NORMAL" },
      executionJobId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "execution-jobs",
        default: null,
      },
      activeLocationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AttendanceLocation",
        default: null,
      },
      checkedInAt: { type: Date, default: null },
    },
    siteSnapshot: {
      name: { type: String, default: "" },
      address: { type: String, default: "" },
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      radiusMeters: { type: Number, default: null },
      hasPolygon: { type: Boolean, default: false },
    },
    processing: {
      phase: { type: String, default: "SITE_EXIT_DETECTION_PHASE_3" },
      detectionEnabled: { type: Boolean, default: true },
      alertDispatchEnabled: { type: Boolean, default: false },
      accepted: { type: Boolean, default: true },
      rejectionReason: { type: String, default: "" },
      state: { type: String, default: "INSIDE" },
      transition: { type: String, default: "NONE" },
      distanceMeters: { type: Number, default: null },
      outsideDwellSeconds: { type: Number, default: 0 },
      consecutiveOutsideReadings: { type: Number, default: 0 },
      geofenceMode: { type: String, default: "UNAVAILABLE" },
      evaluation: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
  },
  { timestamps: true }
);

WorkerSitePresenceSampleSchema.index({
  attendanceSessionId: 1,
  capturedAt: -1,
});
WorkerSitePresenceSampleSchema.index({
  workerId: 1,
  receivedAt: -1,
});
WorkerSitePresenceSampleSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 60 * 60 * 24 * 30 }
);

export default mongoose.models.WorkerSitePresenceSample ||
  mongoose.model("WorkerSitePresenceSample", WorkerSitePresenceSampleSchema);
