import mongoose from "mongoose";
const { Schema } = mongoose;

export const MASTER_TYPES = ["CATEGORY", "WORK_TYPE", "UNIT", "WORKER_ROLE", "SKILL_LEVEL", "MATERIAL", "TOOL"];

const masterSchema = new Schema({
  type: { type: String, enum: MASTER_TYPES, required: true, index: true },
  key: { type: String, trim: true, uppercase: true, required: true },
  name: { type: String, trim: true, required: true },
  description: { type: String, trim: true, default: "" },
  parentKey: { type: String, trim: true, uppercase: true, default: "", index: true },
  metadata: { type: Schema.Types.Mixed, default: {} },
  status: { type: String, enum: ["ACTIVE", "INACTIVE"], default: "ACTIVE", index: true },
  sortOrder: { type: Number, default: 0 },
  createdBy: { type: Schema.Types.ObjectId, ref: "Admin", default: null },
  updatedBy: { type: Schema.Types.ObjectId, ref: "Admin", default: null },
}, { timestamps: true });
masterSchema.index({ type: 1, key: 1 }, { unique: true });
masterSchema.index({ type: 1, parentKey: 1, status: 1, sortOrder: 1 });
export default mongoose.models.JobTemplateMaster || mongoose.model("JobTemplateMaster", masterSchema);
