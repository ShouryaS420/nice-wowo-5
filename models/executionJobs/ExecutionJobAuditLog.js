import mongoose from "mongoose";

const { Schema } = mongoose;

const auditSchema = new Schema(
  {
    executionJobId: { type: Schema.Types.ObjectId, ref: "execution-jobs", required: true, index: true },
    action: { type: String, trim: true, uppercase: true, required: true, index: true },
    actorType: { type: String, enum: ["ADMIN", "STAFF", "WORKER", "SYSTEM", "SUPERVISOR"], required: true },
    actorId: { type: Schema.Types.ObjectId, default: null, index: true },
    actorName: { type: String, trim: true, default: "" },
    actorRole: { type: String, trim: true, default: "" },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    reason: { type: String, trim: true, default: "" },
    metadata: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: "execution-job-audit-logs" }
);

auditSchema.index({ executionJobId: 1, createdAt: -1 });

export default mongoose.models["execution-job-audit-logs"] ||
  mongoose.model("execution-job-audit-logs", auditSchema);
