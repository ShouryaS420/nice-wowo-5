import mongoose from "mongoose";

const { Schema } = mongoose;

export const EXECUTION_JOB_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "SUPERVISOR_ASSIGNMENT_PENDING",
  "SITE_READINESS_PENDING",
  "SITE_READINESS_IN_PROGRESS",
  "SITE_BLOCKED",
  "READY_FOR_WORKER_MATCHING",
  "MATCHING_WORKERS",
  "PARTIALLY_ASSIGNED",
  "TEAM_ASSIGNED",
  "READINESS_PENDING",
  "READY_TO_START",
  "IN_PROGRESS",
  "BLOCKED",
  "SUBMITTED_FOR_COMPLETION",
  "REWORK_REQUIRED",
  "COMPLETED",
  "EARNING_PENDING",
  "EARNING_APPROVED",
  "SETTLED",
  "PAID",
  "CANCELLED",
];

export const EXECUTION_JOB_PAYMENT_TYPES = ["TARGET_BASED", "HAJARI_BASED"];
export const EXECUTION_JOB_ASSIGNMENT_MODES = ["MANUAL", "AUTOMATIC"];

const workLocationSchema = new Schema(
  {
    building: { type: String, trim: true, default: "" },
    tower: { type: String, trim: true, default: "" },
    wing: { type: String, trim: true, default: "" },
    floor: { type: String, trim: true, default: "" },
    unit: { type: String, trim: true, default: "" },
    room: { type: String, trim: true, default: "" },
    zone: { type: String, trim: true, default: "" },
    locationLabel: { type: String, trim: true, default: "" },
  },
  { _id: false }
);

const geoLocationSchema = new Schema(
  {
    latitude: { type: Number, default: null, min: -90, max: 90 },
    longitude: { type: Number, default: null, min: -180, max: 180 },
    formattedAddress: { type: String, trim: true, default: "" },
    placeId: { type: String, trim: true, default: "" },
    radiusMeters: { type: Number, default: 150, min: 25, max: 5000 },
    source: {
      type: String,
      enum: ["EXISTING_SITE", "SEARCHED", "PIN_ADJUSTED", "SEARCH_AND_PIN_ADJUSTED", "MANUAL", ""],
      default: "",
    },
  },
  { _id: false }
);

const quantitySchema = new Schema(
  {
    planned: { type: Number, default: 0, min: 0 },
    submitted: { type: Number, default: 0, min: 0 },
    approved: { type: Number, default: 0, min: 0 },
    rejected: { type: Number, default: 0, min: 0 },
    unit: { type: String, trim: true, uppercase: true, default: "" },
  },
  { _id: false }
);

const targetSchema = new Schema(
  {
    startAt: { type: Date, default: null },
    deadlineAt: { type: Date, default: null },
    originalDeadlineAt: { type: Date, default: null },
    extendedDeadlineAt: { type: Date, default: null },
    extensionReason: { type: String, trim: true, default: "" },
    extendedAt: { type: Date, default: null },
    targetDurationDays: { type: Number, default: 1, min: 1 },
  },
  { _id: false }
);

const teamRequirementSchema = new Schema(
  {
    roleKey: { type: String, trim: true, uppercase: true, required: true },
    roleName: { type: String, trim: true, required: true },
    tradeKey: { type: String, trim: true, uppercase: true, default: "" },
    requiredCount: { type: Number, required: true, min: 1 },
    minimumSkillLevel: { type: String, trim: true, default: "" },
    referenceDailyRate: { type: Number, default: 0, min: 0 },
    targetAmountPerWorker: { type: Number, default: 0, min: 0 },
    hajariRate: { type: Number, default: 0, min: 0 },
    rolePoolAmount: { type: Number, default: 0, min: 0 },
  },
  { _id: true }
);

const attendanceConfigSchema = new Schema(
  {
    checkInRequired: { type: Boolean, default: true },
    geofenceRequired: { type: Boolean, default: true },
    sharedSessionRequired: { type: Boolean, default: true, immutable: true },
    allowedSources: {
      type: [String],
      enum: ["HOME", "JOB_SCREEN"],
      default: ["HOME", "JOB_SCREEN"],
    },
  },
  { _id: false }
);

const bonusRuleSchema = new Schema(
  {
    enabled: { type: Boolean, default: false },
    method: { type: String, enum: ["FIXED", "PERCENT_OF_TARGET"], default: "FIXED" },
    amount: { type: Number, default: 0, min: 0 },
    percent: { type: Number, default: 0, min: 0, max: 100 },
    maximumAmount: { type: Number, default: 0, min: 0 },
    approvalRequired: { type: Boolean, default: true },
  },
  { _id: false }
);

const paymentConfigSchema = new Schema(
  {
    paymentType: {
      type: String,
      enum: EXECUTION_JOB_PAYMENT_TYPES,
      required: true,
      default: "TARGET_BASED",
    },
    currency: { type: String, trim: true, uppercase: true, default: "INR" },
    totalWorkerPoolAmount: { type: Number, default: 0, min: 0 },
    totalRequiredWorkers: { type: Number, default: 0, min: 0 },
    earlyCompletionBonusEnabled: { type: Boolean, default: false },
    qualityBonusEnabled: { type: Boolean, default: false },
    safetyBonusEnabled: { type: Boolean, default: false },
    earlyCompletionBonus: { type: bonusRuleSchema, default: () => ({}) },
    qualityBonus: { type: bonusRuleSchema, default: () => ({}) },
    safetyBonus: { type: bonusRuleSchema, default: () => ({}) },
    calculationVersion: { type: Number, default: 1, min: 1 },
    calculatedAt: { type: Date, default: null },
    lockedAt: { type: Date, default: null },
    notes: { type: String, trim: true, default: "" },
  },
  { _id: false }
);

const executionJobSchema = new Schema(
  {
    jobCode: { type: String, trim: true, uppercase: true, unique: true, index: true, required: true },
    title: { type: String, trim: true, required: true, maxlength: 180 },
    description: { type: String, trim: true, default: "", maxlength: 5000 },

    templateId: { type: Schema.Types.ObjectId, ref: "JobTemplate", default: null, index: true },
    templateVersion: { type: Number, default: 0 },
    templateSnapshot: { type: Schema.Types.Mixed, default: null },
    dynamicFieldValues: { type: Schema.Types.Mixed, default: {} },

    sourceType: {
      type: String,
      enum: ["DIRECT_ADMIN", "WORK_ORDER_REFERENCE", "PROJECT_PLAN", "OTHER"],
      default: "DIRECT_ADMIN",
      index: true,
    },
    optionalWorkOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", default: null, index: true },

    categoryId: { type: Schema.Types.ObjectId, ref: "work-categories", required: true, index: true },
    workTypeId: { type: Schema.Types.ObjectId, ref: "work-types", required: true, index: true },
    categorySnapshot: { type: Schema.Types.Mixed, required: true },
    workTypeSnapshot: { type: Schema.Types.Mixed, required: true },
    staffingBlueprintVersion: { type: Number, default: 1, min: 1 },
    teamSource: { type: String, enum: ["WORKER_ROLE_TEMPLATE", "CATEGORY_FALLBACK", "ADMIN_OVERRIDE"], default: "CATEGORY_FALLBACK" },

    category: {
      key: { type: String, trim: true, uppercase: true, default: "" },
      name: { type: String, trim: true, required: true },
    },
    workType: {
      key: { type: String, trim: true, uppercase: true, default: "" },
      name: { type: String, trim: true, required: true },
    },

    siteId: { type: Schema.Types.ObjectId, ref: "client-sites", default: null, index: true },
    siteSnapshot: { type: Schema.Types.Mixed, default: null },
    workLocation: { type: workLocationSchema, default: () => ({}) },
    geoLocation: { type: geoLocationSchema, default: () => ({}) },
    geo: {
      type: { type: String, enum: ["Point"], default: "Point" },
      coordinates: { type: [Number], default: undefined },
    },

    quantity: { type: quantitySchema, default: () => ({}) },
    target: { type: targetSchema, default: () => ({}) },
    teamRequirements: { type: [teamRequirementSchema], default: [] },

    assignmentMode: {
      type: String,
      enum: EXECUTION_JOB_ASSIGNMENT_MODES,
      required: true,
      default: "MANUAL",
      index: true,
    },
    attendanceConfig: { type: attendanceConfigSchema, default: () => ({}) },
    attendanceSetup: {
      status: {
        type: String,
        enum: ["PENDING", "CREATING", "READY", "FAILED"],
        default: "PENDING",
        index: true,
      },
      attendanceLocationId: {
        type: Schema.Types.ObjectId,
        ref: "AttendanceLocation",
        default: null,
        index: true,
      },
      source: { type: String, trim: true, default: "" },
      coordinateSource: { type: String, trim: true, default: "" },
      radiusM: { type: Number, default: 150, min: 25, max: 5000 },
      preparedAt: { type: Date, default: null },
      lastAttemptAt: { type: Date, default: null },
      lastError: { type: String, trim: true, default: "" },
      version: { type: Number, default: 1, min: 1 },
    },
    paymentConfig: { type: paymentConfigSchema, default: () => ({}) },

    instructions: { type: [String], default: [] },
    safetyInstructions: { type: [String], default: [] },
    qualityInstructions: { type: [String], default: [] },
    attachments: { type: [Schema.Types.Mixed], default: [] },

    priority: { type: String, enum: ["LOW", "NORMAL", "HIGH", "URGENT"], default: "NORMAL", index: true },
    status: { type: String, enum: EXECUTION_JOB_STATUSES, default: "DRAFT", index: true },
    statusReason: { type: String, trim: true, default: "" },

    readiness: {
      required: { type: Boolean, default: true },
      status: {
        type: String,
        enum: ["NOT_REQUIRED", "PENDING", "IN_PROGRESS", "READY", "BLOCKED", "NOT_FEASIBLE"],
        default: "PENDING",
        index: true,
      },
      assignmentId: { type: Schema.Types.ObjectId, ref: "execution-job-assignments", default: null },
      taskId: { type: Schema.Types.ObjectId, ref: "execution-job-readiness-tasks", default: null },
      supervisorId: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
      assignedAt: { type: Date, default: null },
      questionnaireVersion: { type: Number, default: 1, min: 1 },
      releasedAt: { type: Date, default: null },
      releasedBy: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
      acceptedAt: { type: Date, default: null },
      reachedAt: { type: Date, default: null },
      reachedLocation: {
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        accuracy: { type: Number, default: null },
        distanceMeters: { type: Number, default: null },
      },
      siteProofs: { type: [Schema.Types.Mixed], default: [] },
      checklist: {
        previousWorkReady: { type: Boolean, default: false },
        materialsReady: { type: Boolean, default: false },
        toolsReady: { type: Boolean, default: false },
        drawingsReady: { type: Boolean, default: false },
        safetyReady: { type: Boolean, default: false },
      },
      feasibility: {
        decision: { type: String, enum: ["PENDING", "FEASIBLE", "BLOCKED"], default: "PENDING" },
        note: { type: String, trim: true, default: "" },
        decidedAt: { type: Date, default: null },
        decidedBy: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
      },
      blockerCode: { type: String, trim: true, uppercase: true, default: "" },
      blockerResponsibility: {
        type: String,
        enum: ["", "WORKER", "SITE", "CLIENT", "MATERIAL", "MANAGEMENT", "WEATHER", "MIXED", "NOT_DETERMINED"],
        default: "",
      },
      note: { type: String, trim: true, default: "" },
      updatedAt: { type: Date, default: null },
      updatedBy: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
    },

    workerMatching: {
      status: { type: String, enum: ["NOT_STARTED", "BLOCKED_BY_READINESS", "READY", "MATCHING", "WAITING_FOR_POOL_CREATION", "RETRY_REQUIRED", "TEAM_COMPLETE"], default: "NOT_STARTED" },
      readinessTriggeredAt: { type: Date, default: null },
      poolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null },
      poolCreatedAt: { type: Date, default: null },
      triggerSource: { type: String, trim: true, default: "" },
      lastAttemptAt: { type: Date, default: null },
      lastError: { type: String, trim: true, default: "" },
    },

    createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true, index: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
    publishedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
    publishedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
  },
  { timestamps: true, collection: "execution-jobs" }
);

executionJobSchema.index({ status: 1, createdAt: -1 });
executionJobSchema.index({ siteId: 1, status: 1, target: 1 });
executionJobSchema.index({ categoryId: 1, workTypeId: 1, status: 1 });
executionJobSchema.index({ "category.key": 1, "workType.key": 1, status: 1 });
executionJobSchema.index({ geo: "2dsphere" }, { sparse: true });

executionJobSchema.pre("validate", function normalizeAttendanceConfiguration(next) {
  if (this.attendanceConfig?.checkInRequired === false) {
    this.attendanceConfig.geofenceRequired = false;
  }
  this.attendanceConfig.sharedSessionRequired = true;
  this.attendanceConfig.allowedSources = ["HOME", "JOB_SCREEN"];
  next();
});

executionJobSchema.pre("validate", function setGeoFromCoordinates(next) {
  const lat = this.geoLocation?.latitude;
  const lng = this.geoLocation?.longitude;
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    this.geo = { type: "Point", coordinates: [lng, lat] };
  } else {
    this.geo = undefined;
  }
  next();
});

export default mongoose.models["execution-jobs"] || mongoose.model("execution-jobs", executionJobSchema);
