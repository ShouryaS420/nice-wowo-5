import mongoose from "mongoose";

const { Schema } = mongoose;

const WorkerPayoutSettlementSchema = new Schema(
  {
    settlementCode: { type: String, required: true, unique: true, index: true },
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    weekStartKey: { type: String, required: true, index: true },
    weekEndKey: { type: String, required: true },
    weeklySettlementId: { type: Schema.Types.ObjectId, ref: "WorkerWeeklySettlement", default: null, index: true },
    pocketLedgerEntryIds: [{ type: Schema.Types.ObjectId, ref: "WorkerPocketLedger" }],
    totals: {
      hajari: { type: Number, default: 0 },
      targetJobs: { type: Number, default: 0 },
      bonuses: { type: Number, default: 0 },
      adjustments: { type: Number, default: 0 },
      grossAmount: { type: Number, default: 0 },
      deductionAmount: { type: Number, default: 0 },
      netAmount: { type: Number, default: 0 },
    },
    status: {
      type: String,
      enum: ["DRAFT", "LOCKED", "PAID", "REVERSED"],
      default: "DRAFT",
      index: true,
    },
    lockedAt: { type: Date, default: null },
    lockedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
    paidAt: { type: Date, default: null },
    paidBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
    payment: {
      method: { type: String, enum: ["BANK_TRANSFER", "UPI", "CASH", "OTHER"], default: "BANK_TRANSFER" },
      reference: { type: String, trim: true, default: "" },
      utr: { type: String, trim: true, default: "" },
      note: { type: String, trim: true, default: "" },
    },
    reversal: {
      reason: { type: String, trim: true, default: "" },
      reversedAt: { type: Date, default: null },
      reversedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
    },
    snapshot: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: "worker-payout-settlements" }
);

WorkerPayoutSettlementSchema.index({ workerId: 1, weekStartKey: 1 }, { unique: true });
WorkerPayoutSettlementSchema.index({ workerId: 1, status: 1, createdAt: -1 });

export default mongoose.models.WorkerPayoutSettlement ||
  mongoose.model("WorkerPayoutSettlement", WorkerPayoutSettlementSchema);
