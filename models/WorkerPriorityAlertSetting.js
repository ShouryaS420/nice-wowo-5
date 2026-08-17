import mongoose from "mongoose";
const { Schema } = mongoose;
const WorkerPriorityAlertSettingSchema = new Schema({
  key: { type: String, default: "GLOBAL", unique: true, index: true },
  enabled: { type: Boolean, default: true },
  events: {
    ATTENDANCE_APPROVED: { enabled: { type: Boolean, default: true }, soundEnabled: { type: Boolean, default: true } },
    CHECKIN_READINESS_DUE: { enabled: { type: Boolean, default: true }, leadMinutes: { type: Number, default: 15, min: 0, max: 120 }, soundEnabled: { type: Boolean, default: true } },
    CHECKOUT_DUE: { enabled: { type: Boolean, default: true }, delayMinutes: { type: Number, default: 0, min: 0, max: 240 }, soundEnabled: { type: Boolean, default: true } },
    CHECKOUT_OVERDUE: { enabled: { type: Boolean, default: true }, delayMinutes: { type: Number, default: 30, min: 0, max: 720 }, repeatIntervalMinutes: { type: Number, default: 30, min: 5, max: 720 }, maxRepeatCount: { type: Number, default: 3, min: 1, max: 20 }, soundEnabled: { type: Boolean, default: true }, loopSound: { type: Boolean, default: true } },
  },
  scheduler: { batchSize: { type: Number, default: 50, min: 1, max: 200 }, claimTtlMs: { type: Number, default: 120000, min: 30000, max: 900000 } },
  actions: { snoozeMinutes: { type: Number, default: 10, min: 5, max: 60 }, maxSnoozeCount: { type: Number, default: 3, min: 0, max: 20 } },
  updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
}, { timestamps: true, collection: "worker-priority-alert-settings" });
export default mongoose.models.WorkerPriorityAlertSetting || mongoose.model("WorkerPriorityAlertSetting", WorkerPriorityAlertSettingSchema);
