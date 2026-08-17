import mongoose from "mongoose";

const { Schema } = mongoose;

const WorkerAppEventSchema = new Schema(
  {
    eventId: { type: String, required: true, unique: true, index: true, trim: true },
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    type: { type: String, required: true, uppercase: true, trim: true, index: true },
    priority: { type: String, enum: ["LOW", "NORMAL", "HIGH", "CRITICAL"], default: "NORMAL", index: true },
    priorityWeight: { type: Number, default: 20, index: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ["CREATED", "DELIVERED", "SEEN", "ACTIONED", "DISMISSED", "EXPIRED"],
      default: "CREATED",
      index: true,
    },
    occurredAt: { type: Date, default: Date.now, required: true },
    deliveredAt: { type: Date, default: null },
    seenAt: { type: Date, default: null },
    actionedAt: { type: Date, default: null },
    dismissedAt: { type: Date, default: null },
    actionKey: { type: String, trim: true, default: "" },
    actionState: { type: Schema.Types.Mixed, default: {} },
    actionHistory: { type: [{ actionId: { type: String, required: true }, actionKey: { type: String, required: true }, at: { type: Date, default: Date.now }, source: { type: String, default: "WORKER_APP" }, status: { type: String, default: "COMPLETED" } }], default: [] },
    deliverySource: { type: String, trim: true, default: "" },
    deliveryDiagnostics: { type: Schema.Types.Mixed, default: null },
    dispatchCount: { type: Number, default: 0 },
    notification: {
      shownAt: { type: Date, default: null },
      openedAt: { type: Date, default: null },
      dismissedAt: { type: Date, default: null },
      actionedAt: { type: Date, default: null },
      actionKey: { type: String, trim: true, default: "" },
      channelId: { type: String, trim: true, default: "" },
      notificationId: { type: String, trim: true, default: "" },
      source: { type: String, trim: true, default: "" },
      history: {
        type: [{
          state: { type: String, required: true, uppercase: true, trim: true },
          at: { type: Date, default: Date.now },
          actionKey: { type: String, trim: true, default: "" },
          channelId: { type: String, trim: true, default: "" },
          notificationId: { type: String, trim: true, default: "" },
          source: { type: String, trim: true, default: "" },
        }],
        default: [],
      },
    },
    lifecycle: { type: [{ stage: { type: String, required: true, uppercase: true, trim: true }, at: { type: Date, default: Date.now }, source: { type: String, default: "SYSTEM", trim: true }, details: { type: Schema.Types.Mixed, default: {} } }], default: [] },
    lastLifecycleStage: { type: String, default: "", uppercase: true, trim: true, index: true },
    lastLifecycleAt: { type: Date, default: null, index: true },
    recoveryCount: { type: Number, default: 0 },
    expiresAt: { type: Date, default: null, index: true },
  },
  { timestamps: true, collection: "worker-app-events" }
);

WorkerAppEventSchema.index({ workerId: 1, status: 1, occurredAt: -1 });
WorkerAppEventSchema.index({ workerId: 1, expiresAt: 1 });
WorkerAppEventSchema.index({ workerId: 1, "notification.shownAt": -1 });
WorkerAppEventSchema.index({ type: 1, lastLifecycleStage: 1, lastLifecycleAt: -1 });

export default mongoose.models.WorkerAppEvent ||
  mongoose.model("WorkerAppEvent", WorkerAppEventSchema);
