import mongoose from "mongoose";

const { Schema } = mongoose;

const roleRequirementSchema = new Schema(
    {
        roleKey: { type: String, required: true, trim: true },
        roleName: { type: String, required: true, trim: true },

        tradeKey: { type: String, required: true, trim: true, index: true },

        ratioType: {
            type: String,
            enum: ["FIXED", "PER_QUANTITY", "PER_PACKAGE"],
            default: "PER_QUANTITY",
        },

        workersPerUnit: { type: Number, default: 1 },
        unitSize: { type: Number, default: 500 },

        minWorkers: { type: Number, default: 1 },
        maxWorkers: { type: Number, default: 50 },

        priority: {
            type: String,
            enum: ["MANDATORY", "OPTIONAL"],
            default: "MANDATORY",
        },
    },
    { _id: false }
);

const workerRequirementTemplateSchema = new Schema(
    {
        packageType: {
            type: String,
            required: true,
            unique: true,
            index: true,
        },

        tradeKey: {
            type: String,
            required: true,
            index: true,
        },

        title: {
            type: String,
            required: true,
            trim: true,
        },

        roles: {
            type: [roleRequirementSchema],
            default: [],
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    { timestamps: true }
);

const WorkerRequirementTemplate =
    mongoose.models["worker-requirement-templates"] ||
    mongoose.model(
        "worker-requirement-templates",
        workerRequirementTemplateSchema
    );

export default WorkerRequirementTemplate;