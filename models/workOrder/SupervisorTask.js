import mongoose from "mongoose";

const { Schema } = mongoose;

const supervisorTaskSchema = new Schema(
  {
    taskSource: {
      type: String,
      enum: ["WORK_ORDER_VERIFICATION", "EXECUTION_JOB_READINESS"],
      default: "WORK_ORDER_VERIFICATION",
      index: true,
    },

    workOrderId: {
      type: Schema.Types.ObjectId,
      ref: "work-orders",
      default: null,
      index: true,
      required() {
        return this.taskSource === "WORK_ORDER_VERIFICATION";
      },
    },

    workOrderNo: {
      type: String,
      trim: true,
      default: "",
      index: true,
      required() {
        return this.taskSource === "WORK_ORDER_VERIFICATION";
      },
    },

    executionJobId: {
      type: Schema.Types.ObjectId,
      ref: "execution-jobs",
      default: null,
      index: true,
      required() {
        return this.taskSource === "EXECUTION_JOB_READINESS";
      },
    },

    executionJobAssignmentId: {
      type: Schema.Types.ObjectId,
      ref: "execution-job-assignments",
      default: null,
      index: true,
    },

    executionJobReadinessTaskId: {
      type: Schema.Types.ObjectId,
      ref: "execution-job-readiness-tasks",
      default: null,
      index: true,
      required() {
        return this.taskSource === "EXECUTION_JOB_READINESS";
      },
    },

    supervisorId: {
      type: Schema.Types.ObjectId,
      required: true,
      index: true,
    },

    supervisorEntityType: {
      type: String,
      enum: ["VENDOR_USER", "STAFF"],
      default: "VENDOR_USER",
      index: true,
    },

    clientId: {
      type: Schema.Types.ObjectId,
      ref: "client-users",
      default: null,
      index: true,
      required() {
        return this.taskSource === "WORK_ORDER_VERIFICATION";
      },
    },

    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "work-categories",
      default: null,
      index: true,
    },

    workTypeId: {
      type: Schema.Types.ObjectId,
      ref: "work-types",
      default: null,
      index: true,
    },

    title: { type: String, trim: true, default: "" },

    priority: {
      type: String,
      enum: ["LOW", "NORMAL", "HIGH", "URGENT"],
      default: "NORMAL",
      index: true,
    },

    materialChecklist: { type: Array, default: [] },
    missingMaterialItems: { type: Array, default: [] },
    materialNotes: { type: String, trim: true, default: "" },
    materialCheckedAt: { type: Date, default: null },

    status: {
      type: String,
      enum: [
        "ASSIGNED",
        "ACCEPTED",
        "VISIT_CONFIRMED",
        "REACHED_SITE",
        "IN_PROGRESS",
        "SITE_PHOTO_PENDING",
        "SITE_PROOF_DONE",
        "MATERIAL_CHECK_PENDING",
        "MATERIAL_CHECK_DONE",
        "FEASIBILITY_PENDING",
        "VERIFICATION_SUBMITTED",
        "VERIFICATION_COMPLETED",
        "CLIENT_ACTION_REQUIRED",
        "REVISION_REQUIRED",
        "TECHNICAL_REVIEW_REQUIRED",
        "READY_FOR_WORKER_PLANNING",
        "READY_FOR_WORKER_ASSIGNMENT",
        "READY",
        "BLOCKED",
        "NOT_FEASIBLE",
        "ON_HOLD",
        "ESCALATED",
        "COMPLETED",
        "CANCELLED",
      ],
      default: "ASSIGNED",
      index: true,
    },

    assignedAt: { type: Date, default: Date.now },
    acceptedAt: { type: Date, default: null },
    visitConfirmedAt: { type: Date, default: null },
    dueAt: { type: Date, default: null },

    assignmentSource: {
      type: String,
      enum: ["MANUAL_ADMIN", "AUTO_SYSTEM", "AUTO_NEAREST", "ADMIN_RETRY"],
      default: "MANUAL_ADMIN",
    },

    slot: {
      date: { type: String, trim: true, default: "" },
      slotKey: { type: String, trim: true, default: "" },
      startTime: { type: String, trim: true, default: "" },
      endTime: { type: String, trim: true, default: "" },
      display: { type: String, trim: true, default: "" },
    },

    activeStep: { type: String, default: "details", index: true },
    isVerificationCompleted: { type: Boolean, default: false, index: true },
    verificationSubmittedAt: { type: Date, default: null },

    materialVerificationId: {
      type: Schema.Types.ObjectId,
      ref: "material-verifications",
      default: null,
    },

    startedAt: { type: Date, default: null },

    liveLocation: {
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      accuracy: { type: Number, default: 0 },
      heading: { type: Number, default: 0 },
      speed: { type: Number, default: 0 },
      distanceMeters: { type: Number, default: 0 },
      recordedAt: { type: Date, default: null },
    },

    sourceSnapshot: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, trim: true, default: "" },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: "supervisor-tasks" }
);

supervisorTaskSchema.index(
  { workOrderId: 1, supervisorId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      taskSource: "WORK_ORDER_VERIFICATION",
      workOrderId: { $type: "objectId" },
    },
  }
);

supervisorTaskSchema.index(
  { executionJobReadinessTaskId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      taskSource: "EXECUTION_JOB_READINESS",
      executionJobReadinessTaskId: { $type: "objectId" },
    },
  }
);

supervisorTaskSchema.index({ supervisorId: 1, taskSource: 1, status: 1, createdAt: -1 });

export default mongoose.models["supervisor-tasks"] ||
  mongoose.model("supervisor-tasks", supervisorTaskSchema);
