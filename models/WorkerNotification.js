import mongoose from "mongoose";

const { Schema } = mongoose;

const WorkerNotificationActionSchema = new Schema(
  {
    key: { type: String, trim: true, uppercase: true, default: "" },
    labelKey: { type: String, trim: true, default: "" },
    label: { type: String, trim: true, default: "" },
    deepLink: { type: String, trim: true, default: "" },
    data: { type: Schema.Types.Mixed, default: {} },
  },
  { _id: false }
);

const WorkerNotificationSchema = new Schema(
  {
    notificationId: { type: String, required: true, trim: true, unique: true, index: true },
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    businessKey: { type: String, required: true, trim: true },
    threadKey: { type: String, required: true, trim: true, index: true },
    source: {
      kind: {
        type: String,
        enum: ["PRIORITY_EVENT", "NORMAL_PUSH", "LEGACY_PUSH", "SYSTEM"],
        required: true,
        index: true,
      },
      eventId: { type: String, trim: true, default: "", index: true },
      recordId: { type: Schema.Types.ObjectId, default: null },
      sourceType: { type: String, trim: true, default: "" },
      transportGroup: {
        type: String,
        enum: ["PRIORITY", "NORMAL", "SYSTEM"],
        default: "SYSTEM",
        index: true,
      },
      origin: { type: String, trim: true, default: "" },
    },
    type: { type: String, required: true, uppercase: true, trim: true, index: true },
    category: { type: String, enum: ["ATTENDANCE", "WORK", "CHECKOUT", "SITE_SAFETY", "SYSTEM"], default: "SYSTEM", index: true },
    priority: { type: String, enum: ["LOW", "NORMAL", "HIGH", "CRITICAL"], default: "NORMAL", index: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, trim: true, default: "" },
    iconKey: { type: String, trim: true, default: "notification" },
    accentKey: { type: String, trim: true, default: "neutral" },
    presentation: {
      status: { type: String, trim: true, default: "" },
      template: { type: String, trim: true, default: "" },
      imageUrl: { type: String, trim: true, default: "" },
    },
    actions: { type: [WorkerNotificationActionSchema], default: [] },
    data: { type: Schema.Types.Mixed, default: {} },
    metadata: { type: Schema.Types.Mixed, default: {} },
    delivery: {
      desiredPresentations: { type: [String], default: [] },
      lastAttemptAt: { type: Date, default: null },
      channels: {
        inApp: {
          persisted: { type: Boolean, default: true },
          persistedAt: { type: Date, default: Date.now },
        },
        realtime: {
          attempted: { type: Boolean, default: false },
          emitted: { type: Boolean, default: false },
          attemptedAt: { type: Date, default: null },
          emittedAt: { type: Date, default: null },
          reason: { type: String, trim: true, default: "" },
        },
        socket: {
          attempted: { type: Boolean, default: false },
          success: { type: Boolean, default: false },
          attemptedAt: { type: Date, default: null },
        },
        fcm: {
          attempted: { type: Boolean, default: false },
          successCount: { type: Number, default: 0 },
          failureCount: { type: Number, default: 0 },
          attemptedAt: { type: Date, default: null },
          errorCode: { type: String, trim: true, default: "" },
        },
        normalPush: {
          attempted: { type: Boolean, default: false },
          sent: { type: Boolean, default: false },
          attemptedAt: { type: Date, default: null },
          errorCode: { type: String, trim: true, default: "" },
        },
      },
    },
    targetDateKey: { type: String, trim: true, default: "", index: true },
    occurredAt: { type: Date, required: true, default: Date.now, index: true },
    expiresAt: { type: Date, default: null, index: true },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },
    isArchived: { type: Boolean, default: false, index: true },
    archivedAt: { type: Date, default: null },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: "worker-notifications", minimize: false }
);

WorkerNotificationSchema.index({ workerId: 1, businessKey: 1 }, { unique: true });
WorkerNotificationSchema.index({ workerId: 1, isArchived: 1, occurredAt: -1, _id: -1 });
WorkerNotificationSchema.index({ workerId: 1, isRead: 1, isArchived: 1, occurredAt: -1 });
WorkerNotificationSchema.index({ workerId: 1, category: 1, occurredAt: -1 });
WorkerNotificationSchema.index({ workerId: 1, threadKey: 1, occurredAt: -1 });
WorkerNotificationSchema.index({
  isArchived: 1,
  isRead: 1,
  expiresAt: 1,
  occurredAt: 1,
});

export default mongoose.models.WorkerNotification || mongoose.model("WorkerNotification", WorkerNotificationSchema);
