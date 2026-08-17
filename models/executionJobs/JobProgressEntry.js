import mongoose from "mongoose";

const { Schema } = mongoose;

const measurementSchema = new Schema({
  label: { type: String, trim: true, default: "" },
  value: { type: Number, default: 0, min: 0 },
  unit: { type: String, trim: true, uppercase: true, default: "" },
  note: { type: String, trim: true, default: "" },
}, { _id: false });

const jobProgressEntrySchema = new Schema({
  executionJobId: { type: Schema.Types.ObjectId, ref: "ExecutionJob", required: true, index: true },
  assignmentId: { type: Schema.Types.ObjectId, ref: "ExecutionJobAssignment", required: true, index: true },
  workerId: { type: Schema.Types.ObjectId, ref: "vendorUser", required: true, index: true },
  attendanceSessionId: { type: Schema.Types.ObjectId, ref: "AttendanceSession", default: null, index: true },
  workerRoleKey: { type: String, trim: true, uppercase: true, default: "" },
  workerRoleName: { type: String, trim: true, default: "" },
  dateKey: { type: String, required: true, index: true },
  quantitySubmitted: { type: Number, required: true, min: 0 },
  unit: { type: String, trim: true, uppercase: true, required: true },
  workLocationLabel: { type: String, trim: true, default: "" },
  notes: { type: String, trim: true, default: "", maxlength: 3000 },
  proofUrls: { type: [String], default: [] },
  measurements: { type: [measurementSchema], default: [] },
  blocker: {
    isBlocked: { type: Boolean, default: false },
    code: { type: String, trim: true, uppercase: true, default: "" },
    note: { type: String, trim: true, default: "" },
  },
  completionRequested: { type: Boolean, default: false },
  status: {
    type: String,
    enum: ["SUBMITTED", "PARTIALLY_APPROVED", "APPROVED", "REWORK_REQUIRED", "REJECTED"],
    default: "SUBMITTED",
    index: true,
  },
  review: {
    approvedQuantity: { type: Number, default: 0, min: 0 },
    rejectedQuantity: { type: Number, default: 0, min: 0 },
    remarks: { type: String, trim: true, default: "" },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
    reviewedAt: { type: Date, default: null },
    action: { type: String, enum: ["", "APPROVE_FULL", "APPROVE_PARTIAL", "REWORK", "REJECT"], default: "" },
    qualityStatus: { type: String, enum: ["NOT_CHECKED", "PASSED", "PASSED_WITH_REMARKS", "FAILED"], default: "NOT_CHECKED" },
    qualityChecklist: { type: [new Schema({ key: String, label: String, passed: Boolean, note: String }, { _id: false })], default: [] },
    proofUrls: { type: [String], default: [] },
  },
}, { timestamps: true, collection: "execution-job-progress" });

jobProgressEntrySchema.index({ executionJobId: 1, workerId: 1, dateKey: 1, createdAt: -1 });
jobProgressEntrySchema.index({ attendanceSessionId: 1, workerId: 1 });
jobProgressEntrySchema.index({ executionJobId: 1, status: 1, createdAt: -1 });

export default mongoose.models.JobProgressEntry || mongoose.model("JobProgressEntry", jobProgressEntrySchema);
