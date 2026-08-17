import mongoose from "mongoose";

const { Schema } = mongoose;

const workerSnapshotSchema = new Schema(
  {
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    name: { type: String, trim: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    roleKey: { type: String, trim: true, uppercase: true, required: true },
    roleName: { type: String, trim: true, required: true },
    tradeKey: { type: String, trim: true, uppercase: true, default: "" },
    skillLevel: { type: String, trim: true, default: "" },
    paymentType: { type: String, enum: ["TARGET_BASED", "HAJARI_BASED"], required: true },
    currency: { type: String, trim: true, uppercase: true, default: "INR" },
    referenceDailyRate: { type: Number, default: 0, min: 0 },
    targetDurationDays: { type: Number, default: 0, min: 0 },
    agreedTargetAmount: { type: Number, default: 0, min: 0 },
    hajariRate: { type: Number, default: 0, min: 0 },
    createsDailyHajari: { type: Boolean, default: false, immutable: true },
    targetAttendanceOnly: { type: Boolean, default: false, immutable: true },
    bonusPolicySnapshot: { type: Schema.Types.Mixed, default: null, immutable: true },
    paymentCalculationVersion: { type: Number, default: 1, min: 1, immutable: true },
    paymentSnapshotAt: { type: Date, default: Date.now, immutable: true },
    assignedAt: { type: Date, default: Date.now, immutable: true },
    acceptedAt: { type: Date, default: null },
    acceptanceContext: {
      offerId: { type: Schema.Types.ObjectId, ref: "worker-pool-offers", default: null, immutable: true },
      poolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null, immutable: true },
      participationId: { type: Schema.Types.ObjectId, ref: "worker-pool-participations", default: null, immutable: true },
      attendanceLocationId: { type: Schema.Types.ObjectId, ref: "AttendanceLocation", default: null, immutable: true },
      attendanceLocationSnapshot: { type: Schema.Types.Mixed, default: null, immutable: true },
      shiftSnapshot: { type: Schema.Types.Mixed, default: null, immutable: true },
      acceptedAt: { type: Date, default: null, immutable: true },
      version: { type: Number, default: 1, min: 1, immutable: true },
    },
    status: {
      type: String,
      enum: ["ASSIGNED", "OFFERED", "ACCEPTED", "REJECTED", "REPLACED", "REMOVED", "COMPLETED"],
      default: "ASSIGNED",
      index: true,
    },
    attendance: {
      daysWorked: { type: Number, default: 0, min: 0 },
      fullDays: { type: Number, default: 0, min: 0 },
      halfDays: { type: Number, default: 0, min: 0 },
      absentDays: { type: Number, default: 0, min: 0 },
      totalMinutes: { type: Number, default: 0, min: 0 },
      lastCheckInAt: { type: Date, default: null },
      lastCheckOutAt: { type: Date, default: null },
      lastSessionId: { type: Schema.Types.ObjectId, ref: "AttendanceSession", default: null },
      recordedDateKeys: { type: [String], default: [] },
    },
    earningBreakdown: { type: Schema.Types.Mixed, default: null },
    targetEarning: {
      agreedAmount: { type: Number, default: 0, min: 0 },
      dailyHajariGenerated: { type: Number, default: 0, min: 0 },
      pendingAmount: { type: Number, default: 0, min: 0 },
      participationUnits: { type: Number, default: 0, min: 0 },
      provisionalContributionPercent: { type: Number, default: 0, min: 0, max: 100 },
      approvedContributionPercent: { type: Number, default: 0, min: 0, max: 100 },
      approvedAmount: { type: Number, default: 0, min: 0 },
      creditedAmount: { type: Number, default: 0, min: 0 },
      status: {
        type: String,
        enum: ["NOT_STARTED", "IN_PROGRESS", "PENDING_APPROVAL", "APPROVED", "CREDITED", "ADJUSTED"],
        default: "NOT_STARTED",
      },
      lastParticipationDateKey: { type: String, default: "" },
      updatedAt: { type: Date, default: null },
    },
  },
  { _id: true }
);

const assignmentSchema = new Schema(
  {
    executionJobId: { type: Schema.Types.ObjectId, ref: "execution-jobs", required: true, unique: true, index: true },
    assignmentMode: { type: String, enum: ["MANUAL", "AUTOMATIC", "MIXED"], required: true, index: true },
    readinessSupervisorId: { type: Schema.Types.ObjectId, ref: "Staff", default: null, index: true },
    readinessTaskId: { type: Schema.Types.ObjectId, ref: "execution-job-readiness-tasks", default: null, index: true },
    readinessAssignment: {
      source: { type: String, trim: true, default: "" },
      status: { type: String, enum: ["UNASSIGNED", "ASSIGNED", "ACCEPTED", "COMPLETED", "BLOCKED", "CANCELLED"], default: "UNASSIGNED" },
      assignedAt: { type: Date, default: null },
      acceptedAt: { type: Date, default: null },
      completedAt: { type: Date, default: null },
      supervisorSnapshot: { type: Schema.Types.Mixed, default: null },
    },
    supervisorId: { type: Schema.Types.ObjectId, ref: "Staff", default: null, index: true },
    supervisorAssignment: {
      source: { type: String, trim: true, default: "" },
      status: { type: String, enum: ["UNASSIGNED", "ASSIGNED", "ACCEPTED", "RELEASED"], default: "UNASSIGNED" },
      assignedAt: { type: Date, default: null },
      acceptedAt: { type: Date, default: null },
      releasedAt: { type: Date, default: null },
      supervisorSnapshot: {
        name: { type: String, trim: true, default: "" },
        mobile: { type: String, trim: true, default: "" },
        role: { type: String, trim: true, default: "" },
        distanceMeters: { type: Number, default: null },
      },
    },
    teamId: { type: Schema.Types.ObjectId, default: null, index: true },
    workers: { type: [workerSnapshotSchema], default: [] },
    attendanceBinding: {
      status: { type: String, enum: ["PENDING", "READY", "FAILED"], default: "PENDING", index: true },
      attendanceLocationId: { type: Schema.Types.ObjectId, ref: "AttendanceLocation", default: null, index: true },
      snapshot: { type: Schema.Types.Mixed, default: null },
      linkedAt: { type: Date, default: null },
      lastError: { type: String, trim: true, default: "" },
      version: { type: Number, default: 1, min: 1 },
    },
    paymentSnapshot: {
      paymentType: { type: String, enum: ["TARGET_BASED", "HAJARI_BASED"], default: "TARGET_BASED" },
      currency: { type: String, trim: true, uppercase: true, default: "INR" },
      targetDurationDays: { type: Number, default: 0, min: 0 },
      totalRequiredWorkers: { type: Number, default: 0, min: 0 },
      totalWorkerPoolAmount: { type: Number, default: 0, min: 0 },
      roleBreakdown: { type: [Schema.Types.Mixed], default: [] },
      bonusPolicy: { type: Schema.Types.Mixed, default: null },
      calculationVersion: { type: Number, default: 1, min: 1 },
      lockedAt: { type: Date, default: null },
    },
    earningApproval: {
      status: { type: String, enum: ["NOT_STARTED", "PENDING", "APPROVED", "CREDITED", "REVERSED"], default: "NOT_STARTED" },
      calculationVersion: { type: String, default: "" },
      reconciliation: { type: Schema.Types.Mixed, default: null },
      approvedAt: { type: Date, default: null },
      approvedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
      reason: { type: String, trim: true, default: "" },
    },
    status: {
      type: String,
      enum: ["NOT_STARTED", "MATCHING", "PARTIALLY_ASSIGNED", "TEAM_ASSIGNED", "ACTIVE", "COMPLETED", "CANCELLED"],
      default: "NOT_STARTED",
      index: true,
    },
    workerPoolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null, index: true },
    assignmentDeadlineAt: { type: Date, default: null },
    manualFallbackAllowed: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
  },
  { timestamps: true, collection: "execution-job-assignments" }
);

assignmentSchema.index({ "workers.workerId": 1, status: 1 });

export default mongoose.models["execution-job-assignments"] ||
  mongoose.model("execution-job-assignments", assignmentSchema);
