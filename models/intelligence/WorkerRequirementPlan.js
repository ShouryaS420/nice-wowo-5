import mongoose from "mongoose";

const { Schema } = mongoose;

const requiredRoleSchema = new Schema(
    {
        packageId: {
            type: Schema.Types.ObjectId,
            ref: "work-packages",
            required: true,
            index: true,
        },

        packageType: { type: String, trim: true, default: "" },
        packageTitle: { type: String, trim: true, default: "" },

        tradeKey: { type: String, trim: true, required: true, index: true },

        roleKey: { type: String, trim: true, required: true },
        roleName: { type: String, trim: true, required: true },

        requiredWorkers: { type: Number, default: 1 },
        filledWorkers: { type: Number, default: 0 },

        priority: {
            type: String,
            enum: ["MANDATORY", "OPTIONAL"],
            default: "MANDATORY",
        },

        status: {
            type: String,
            enum: ["PENDING", "PARTIAL", "FILLED"],
            default: "PENDING",
            index: true,
        },
    },
    { _id: false }
);

const workerRequirementPlanSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            unique: true,
            index: true,
        },

        roles: {
            type: [requiredRoleSchema],
            default: [],
        },

        summary: {
            totalPackages: { type: Number, default: 0 },
            totalRoles: { type: Number, default: 0 },
            totalWorkersRequired: { type: Number, default: 0 },
            totalWorkersFilled: { type: Number, default: 0 },
            mandatoryWorkersRequired: { type: Number, default: 0 },
            optionalWorkersRequired: { type: Number, default: 0 },
        },

        status: {
            type: String,
            enum: ["DRAFT", "PENDING", "PARTIAL", "READY", "LOCKED", "CANCELLED"],
            default: "PENDING",
            index: true,
        },

        generatedAt: { type: Date, default: Date.now },
        lockedAt: { type: Date, default: null },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

const WorkerRequirementPlan =
    mongoose.models["worker-requirement-plans"] ||
    mongoose.model(
        "worker-requirement-plans",
        workerRequirementPlanSchema
    );

export default WorkerRequirementPlan;