import mongoose from "mongoose";

const { Schema } = mongoose;

const supervisorSnapshotSchema = new Schema(
  {
    staffId: { type: Schema.Types.ObjectId, ref: "Staff", required: true, index: true },
    name: { type: String, trim: true, default: "" },
    mobile: { type: String, trim: true, default: "" },
    role: { type: String, trim: true, default: "SITE_SUPERVISOR" },
    baseArea: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    zone: { type: String, trim: true, default: "" },
    distanceMeters: { type: Number, default: null },
    activeWorkload: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const siteSnapshotSchema = new Schema(
  {
    siteId: { type: Schema.Types.ObjectId, default: null },
    name: { type: String, trim: true, default: "" },
    address: { type: String, trim: true, default: "" },
    area: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    zone: { type: String, trim: true, default: "" },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    radiusMeters: { type: Number, default: 150, min: 25 },
  },
  { _id: false }
);

const readinessTaskSchema = new Schema(
  {
    executionJobId: {
      type: Schema.Types.ObjectId,
      ref: "execution-jobs",
      required: true,
      index: true,
    },
    executionJobAssignmentId: {
      type: Schema.Types.ObjectId,
      ref: "execution-job-assignments",
      required: true,
      index: true,
    },
    supervisorId: { type: Schema.Types.ObjectId, ref: "Staff", required: true, index: true },

    sourceType: { type: String, enum: ["DIRECT_ADMIN"], default: "DIRECT_ADMIN", index: true },
    taskType: {
      type: String,
      enum: ["PRE_POOL_SITE_READINESS"],
      default: "PRE_POOL_SITE_READINESS",
      index: true,
    },
    status: {
      type: String,
      enum: ["ASSIGNED", "ACCEPTED", "REACHED_SITE", "IN_PROGRESS", "READY", "BLOCKED", "NOT_FEASIBLE", "CANCELLED"],
      default: "ASSIGNED",
      index: true,
    },

    supervisorSnapshot: { type: supervisorSnapshotSchema, required: true },
    siteSnapshot: { type: siteSnapshotSchema, default: () => ({}) },
    categorySnapshot: { type: Schema.Types.Mixed, default: null },
    workTypeSnapshot: { type: Schema.Types.Mixed, default: null },
    optionSnapshot: { type: [Schema.Types.Mixed], default: [] },
    questionnaireSnapshot: { type: Schema.Types.Mixed, default: null },
    proposedWorkerRoles: { type: [Schema.Types.Mixed], default: [] },
    confirmedWorkerRoles: { type: [Schema.Types.Mixed], default: [] },

    scheduledAt: { type: Date, default: null },
    assignedAt: { type: Date, default: Date.now },
    acceptedAt: { type: Date, default: null },
    reachedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },

    decision: { type: String, enum: ["PENDING", "READY", "BLOCKED", "NOT_FEASIBLE"], default: "PENDING" },
    blockerCode: { type: String, trim: true, uppercase: true, default: "" },
    blockerNote: { type: String, trim: true, default: "" },
    proofPhotos: { type: [Schema.Types.Mixed], default: [] },
    checklistAnswers: { type: [Schema.Types.Mixed], default: [] },
    reachedLocation: { type: Schema.Types.Mixed, default: null },

    assignmentSource: {
      type: String,
      enum: ["AUTO_NEAREST", "MANUAL_ADMIN", "ADMIN_RETRY"],
      default: "AUTO_NEAREST",
    },
    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, default: null },
    updatedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, collection: "execution-job-readiness-tasks" }
);

readinessTaskSchema.index(
  { executionJobId: 1, taskType: 1, isActive: 1 },
  { unique: true, partialFilterExpression: { isActive: true } }
);
readinessTaskSchema.index({ supervisorId: 1, status: 1, isActive: 1 });

export default mongoose.models["execution-job-readiness-tasks"] ||
  mongoose.model("execution-job-readiness-tasks", readinessTaskSchema);
