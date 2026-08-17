import mongoose from "mongoose";

const AuditEntrySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    type: { type: String, required: true },
    actorType: { type: String, default: "SYSTEM" },
    actorId: { type: mongoose.Schema.Types.ObjectId, default: null },
    note: { type: String, default: "" },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const WorkerSiteExitIncidentSchema = new mongoose.Schema(
  {
    incidentKey: { type: String, required: true, unique: true, index: true },
    workerId: { type: mongoose.Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    attendanceSessionId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceSession", required: true, index: true },
    attendanceWindowId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkerAttendanceWindow", default: null, index: true },
    presenceStateId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkerSitePresenceState", required: true, index: true },
    siteId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation", default: null, index: true },
    executionJobId: { type: mongoose.Schema.Types.ObjectId, ref: "execution-jobs", default: null, index: true },
    supervisorId: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", default: null, index: true },

    status: {
      type: String,
      enum: [
        "CONFIRMED",
        "ALERTED",
        "PERMISSION_REQUESTED",
        "PERMISSION_GRANTED",
        "PERMISSION_REJECTED",
        "ESCALATED",
        "RETURNED",
        "RESOLVED",
      ],
      default: "CONFIRMED",
      index: true,
    },
    active: { type: Boolean, default: true, index: true },
    severity: { type: String, enum: ["HIGH", "CRITICAL"], default: "CRITICAL", index: true },

    firstOutsideAt: { type: Date, default: null },
    confirmedAt: { type: Date, default: null, index: true },
    returnedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },

    latestDistanceMeters: { type: Number, default: null },
    maximumDistanceMeters: { type: Number, default: 0 },
    latestAccuracyMeters: { type: Number, default: null },
    latestSampleAt: { type: Date, default: null },

    siteSnapshot: {
      name: { type: String, default: "" },
      address: { type: String, default: "" },
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      radiusMeters: { type: Number, default: null },
    },

    permission: {
      status: {
        type: String,
        enum: ["NONE", "REQUESTED", "APPROVED", "REJECTED", "EXPIRED"],
        default: "NONE",
      },
      requestedAt: { type: Date, default: null },
      requestReason: { type: String, default: "" },
      decidedAt: { type: Date, default: null },
      decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", default: null },
      decisionReason: { type: String, default: "" },
      validUntil: { type: Date, default: null },
    },

    escalation: {
      level: { type: Number, default: 0, min: 0, max: 3 },
      alertCount: { type: Number, default: 1 },
      lastEscalatedAt: { type: Date, default: null },
      nextEscalationAt: { type: Date, default: null, index: true },
    },

    resolutionType: {
      type: String,
      enum: ["", "SITE_RETURNED", "SUPERVISOR_PERMISSION", "SUPERVISOR_RESOLVED", "CHECKED_OUT", "ADMIN_RESOLVED"],
      default: "",
    },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    resolutionNote: { type: String, default: "" },

    auditTrail: { type: [AuditEntrySchema], default: [] },
  },
  { timestamps: true }
);

WorkerSiteExitIncidentSchema.index({ supervisorId: 1, active: 1, updatedAt: -1 });
WorkerSiteExitIncidentSchema.index({ workerId: 1, attendanceSessionId: 1, active: 1 });
WorkerSiteExitIncidentSchema.index({ active: 1, "escalation.nextEscalationAt": 1 });

export default mongoose.models.WorkerSiteExitIncident ||
  mongoose.model("WorkerSiteExitIncident", WorkerSiteExitIncidentSchema);
