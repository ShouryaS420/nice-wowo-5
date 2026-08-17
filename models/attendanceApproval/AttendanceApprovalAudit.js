import mongoose from "mongoose";
const { Schema } = mongoose;

const AttendanceApprovalAuditSchema = new Schema(
  {
    requestId: { type: Schema.Types.ObjectId, ref: "AttendanceApprovalRequest", required: true, index: true },
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    action: { type: String, required: true, trim: true, index: true },
    fromStatus: { type: String, trim: true, default: "" },
    toStatus: { type: String, trim: true, default: "" },
    actorType: { type: String, enum: ["WORKER", "SUPERVISOR", "ADMIN", "SYSTEM"], default: "SYSTEM" },
    actorId: { type: Schema.Types.ObjectId, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
    occurredAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true, collection: "attendance-approval-audits" }
);

AttendanceApprovalAuditSchema.index({ requestId: 1, occurredAt: 1 });
export default mongoose.models.AttendanceApprovalAudit ||
  mongoose.model("AttendanceApprovalAudit", AttendanceApprovalAuditSchema);
