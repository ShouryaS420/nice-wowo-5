import mongoose from "mongoose";

const { Schema } = mongoose;

const pointSnapshotSchema = new Schema(
  {
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    accuracyM: { type: Number, default: null },
    capturedAt: { type: Date, default: null },
  },
  { _id: false }
);

const assignedSiteSchema = new Schema(
  {
    name: { type: String, trim: true, default: "" },
    area: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    address: { type: String, trim: true, default: "" },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },
    radiusMeters: { type: Number, default: 100 },
  },
  { _id: false }
);

const workerSiteAttendanceSchema = new Schema(
  {
    workerJobId: {
      type: Schema.Types.ObjectId,
      ref: "worker-jobs",
      required: true,
      unique: true,
      index: true,
    },
    workerId: {
      type: Schema.Types.ObjectId,
      ref: "vendor-users",
      required: true,
      index: true,
    },
    workOrderId: {
      type: Schema.Types.ObjectId,
      ref: "work-orders",
      required: true,
      index: true,
    },
    poolId: {
      type: Schema.Types.ObjectId,
      ref: "worker-pools",
      default: null,
      index: true,
    },
    participationId: {
      type: Schema.Types.ObjectId,
      ref: "worker-pool-participations",
      default: null,
      index: true,
    },
    dateKey: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },
    assignedSite: {
      type: assignedSiteSchema,
      default: () => ({}),
    },
    status: {
      type: String,
      enum: ["ASSIGNED", "REACHED_SITE", "CHECKED_IN", "CHECKED_OUT", "DAY_COMPLETED", "CANCELLED", "NEEDS_REVIEW"],
      default: "ASSIGNED",
      index: true,
    },
    reachedAt: { type: Date, default: null },
    reachedLocation: { type: pointSnapshotSchema, default: () => ({}) },
    reachedDistanceMeters: { type: Number, default: null },
    reachedAccuracyM: { type: Number, default: null },

    checkInAt: { type: Date, default: null },
    checkInLocation: { type: pointSnapshotSchema, default: () => ({}) },
    checkInDistanceMeters: { type: Number, default: null },
    checkInSelfieUrl: { type: String, trim: true, default: "" },

    checkOutAt: { type: Date, default: null },
    checkOutLocation: { type: pointSnapshotSchema, default: () => ({}) },
    checkOutDistanceMeters: { type: Number, default: null },
    checkOutSelfieUrl: { type: String, trim: true, default: "" },

    flags: [{ type: String, trim: true }],
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

workerSiteAttendanceSchema.index({ workerId: 1, dateKey: 1 });
workerSiteAttendanceSchema.index({ workOrderId: 1, status: 1 });

export default mongoose.models["worker-site-attendances"] ||
  mongoose.model("worker-site-attendances", workerSiteAttendanceSchema);
