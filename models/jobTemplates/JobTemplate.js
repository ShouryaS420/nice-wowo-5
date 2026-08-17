import mongoose from "mongoose";
const { Schema } = mongoose;

const optionSchema = new Schema({ label: { type: String, required: true, trim: true }, value: { type: String, required: true, trim: true }, sortOrder: { type: Number, default: 0 } }, { _id: false });
const conditionSchema = new Schema({ fieldKey: { type: String, trim: true, required: true }, operator: { type: String, enum: ["EQUALS", "NOT_EQUALS", "IN", "NOT_IN", "GREATER_THAN", "LESS_THAN", "TRUTHY", "FALSY"], default: "EQUALS" }, value: { type: Schema.Types.Mixed, default: null } }, { _id: false });
const fieldSchema = new Schema({
  key: { type: String, trim: true, required: true }, label: { type: String, trim: true, required: true },
  type: { type: String, enum: ["TEXT", "LONG_TEXT", "NUMBER", "DECIMAL", "CURRENCY", "PERCENTAGE", "SELECT", "MULTI_SELECT", "RADIO", "CHECKBOX", "BOOLEAN", "DATE", "TIME", "DATETIME", "MEASUREMENT", "FILE", "IMAGE", "DRAWING", "LOCATION", "WORKER_ROLE", "MATERIAL", "TOOL", "FORMULA", "REPEATING_GROUP"], required: true },
  required: { type: Boolean, default: false }, placeholder: { type: String, default: "" }, helpText: { type: String, default: "" }, defaultValue: { type: Schema.Types.Mixed, default: null },
  options: { type: [optionSchema], default: [] }, unitOptions: { type: [String], default: [] }, validation: { type: Schema.Types.Mixed, default: {} },
  showWhen: { type: conditionSchema, default: null }, formula: { type: String, default: "" }, fields: { type: [Schema.Types.Mixed], default: [] }, sortOrder: { type: Number, default: 0 },
}, { _id: false });
const requirementSchema = new Schema({ key: { type: String, trim: true, required: true }, label: { type: String, trim: true, required: true }, type: { type: String, enum: ["PASS_FAIL", "YES_NO", "NUMBER", "TEXT", "IMAGE", "MEASUREMENT"], default: "PASS_FAIL" }, required: { type: Boolean, default: true }, evidenceRequiredOnFail: { type: Boolean, default: false }, metadata: { type: Schema.Types.Mixed, default: {} }, sortOrder: { type: Number, default: 0 } }, { _id: false });
const teamSchema = new Schema({ roleKey: { type: String, uppercase: true, trim: true, required: true }, roleName: { type: String, required: true }, minimumCount: { type: Number, min: 1, default: 1 }, preferredCount: { type: Number, min: 1, default: 1 }, minimumSkillLevel: { type: String, default: "" }, referenceDailyRate: { type: Number, min: 0, default: 0 } }, { _id: false });
const proofSchema = new Schema({ key: { type: String, required: true }, label: { type: String, required: true }, type: { type: String, enum: ["IMAGE", "VIDEO", "FILE", "MEASUREMENT", "SIGNATURE"], default: "IMAGE" }, required: { type: Boolean, default: false }, minimumCount: { type: Number, min: 0, default: 0 }, maximumCount: { type: Number, min: 1, default: 5 }, stage: { type: String, enum: ["START", "PROGRESS", "COMPLETION", "ANY"], default: "ANY" } }, { _id: false });

const versionSchema = new Schema({
  version: { type: Number, required: true, min: 1 }, status: { type: String, enum: ["DRAFT", "PUBLISHED", "ARCHIVED"], default: "DRAFT" },
  category: { key: String, name: String }, workType: { key: String, name: String }, supportedUnits: { type: [String], default: [] }, defaultUnit: { type: String, default: "" },
  fields: { type: [fieldSchema], default: [] }, teamRequirements: { type: [teamSchema], default: [] }, qualityChecklist: { type: [requirementSchema], default: [] }, safetyChecklist: { type: [requirementSchema], default: [] },
  materialRequirements: { type: [Schema.Types.Mixed], default: [] }, toolRequirements: { type: [Schema.Types.Mixed], default: [] }, proofRequirements: { type: [proofSchema], default: [] },
  paymentDefaults: { type: Schema.Types.Mixed, default: {} }, productivityRules: { type: Schema.Types.Mixed, default: {} }, approvalRules: { type: Schema.Types.Mixed, default: {} },
  publishedAt: { type: Date, default: null }, publishedBy: { type: Schema.Types.ObjectId, ref: "Admin", default: null }, createdAt: { type: Date, default: Date.now }, createdBy: { type: Schema.Types.ObjectId, ref: "Admin", default: null },
}, { _id: true });

const schema = new Schema({
  templateCode: { type: String, uppercase: true, trim: true, unique: true, index: true, required: true }, name: { type: String, trim: true, required: true }, description: { type: String, trim: true, default: "" },
  status: { type: String, enum: ["ACTIVE", "INACTIVE"], default: "ACTIVE", index: true }, currentPublishedVersion: { type: Number, default: 0 }, versions: { type: [versionSchema], default: [] },
  createdBy: { type: Schema.Types.ObjectId, ref: "Admin", default: null }, updatedBy: { type: Schema.Types.ObjectId, ref: "Admin", default: null },
}, { timestamps: true });
schema.index({ name: "text", description: "text", templateCode: "text" });
export default mongoose.models.JobTemplate || mongoose.model("JobTemplate", schema);
