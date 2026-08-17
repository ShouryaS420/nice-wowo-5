import mongoose from "mongoose";

const { Schema } = mongoose;

const WorkerPocketLedgerSchema = new Schema(
  {
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    sourceType: {
      type: String,
      enum: [
        "ATTENDANCE_HAJARI",
        "TARGET_JOB_EARNING",
        "EARLY_COMPLETION_BONUS",
        "QUALITY_BONUS",
        "SAFETY_BONUS",
        "ATTENDANCE_BONUS",
        "REWORK_ADJUSTMENT",
        "CONTRIBUTION_ADJUSTMENT",
        "DISCIPLINE_ADJUSTMENT",
        "MANUAL_ADJUSTMENT",
        "PAYOUT",
      ],
      required: true,
      index: true,
    },
    sourceKey: { type: String, required: true, unique: true, index: true },
    executionJobId: { type: Schema.Types.ObjectId, ref: "execution-jobs", default: null, index: true },
    executionJobAssignmentId: {
      type: Schema.Types.ObjectId,
      ref: "execution-job-assignments",
      default: null,
      index: true,
    },
    workDayId: { type: Schema.Types.ObjectId, ref: "WorkerWorkDay", default: null, index: true },
    weeklySettlementId: { type: Schema.Types.ObjectId, ref: "WorkerWeeklySettlement", default: null, index: true },
    dateKey: { type: String, default: "", index: true },
    weekStartKey: { type: String, default: "", index: true },
    title: { type: String, trim: true, required: true },
    description: { type: String, trim: true, default: "" },
    currency: { type: String, trim: true, uppercase: true, default: "INR" },
    amount: { type: Number, required: true },
    direction: { type: String, enum: ["CREDIT", "DEBIT"], default: "CREDIT", index: true },
    status: {
      type: String,
      enum: ["PENDING_APPROVAL", "APPROVED", "CREDITED", "SETTLED", "PAID", "REVERSED"],
      default: "CREDITED",
      index: true,
    },
    breakdown: { type: Schema.Types.Mixed, default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
    creditedAt: { type: Date, default: null },
    settledAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    reversedAt: { type: Date, default: null },
    metadata: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: "worker-pocket-ledger" }
);

WorkerPocketLedgerSchema.index({ workerId: 1, createdAt: -1 });
WorkerPocketLedgerSchema.index({ workerId: 1, status: 1, sourceType: 1 });
WorkerPocketLedgerSchema.index({
  workerId: 1,
  dateKey: 1,
  status: 1,
  sourceType: 1,
});
WorkerPocketLedgerSchema.index({
  workerId: 1,
  sourceType: 1,
  status: 1,
  direction: 1,
});

export default mongoose.models.WorkerPocketLedger ||
  mongoose.model("WorkerPocketLedger", WorkerPocketLedgerSchema);
