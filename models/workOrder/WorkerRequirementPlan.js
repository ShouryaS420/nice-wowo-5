import mongoose from "mongoose";

const { Schema } = mongoose;

const workerRequirementRoleSchema = new Schema(
    {
        trade: { type: String, required: true, trim: true },

        skillLevel: {
            type: String,
            enum: ["SKILLED", "SEMI_SKILLED", "HELPER", "SUPERVISOR"],
            default: "SKILLED",
        },

        workersRequired: { type: Number, required: true, min: 1 },
        expectedDays: { type: Number, default: 1, min: 1 },

        notes: { type: String, trim: true, default: "" },

        allocationStatus: {
            type: String,
            enum: ["PENDING", "PARTIAL", "ALLOCATED"],
            default: "PENDING",
            index: true,
        },

        workersAllocated: { type: Number, default: 0 },
    },
    { _id: true }
);

const workerPlanSummarySchema = new Schema(
    {
        totalRoles: { type: Number, default: 0 },
        totalWorkers: { type: Number, default: 0 },
        maxExpectedDays: { type: Number, default: 0 },
        isComplete: { type: Boolean, default: false },
    },
    { _id: false }
);

const workerRequirementPlanSchema = new Schema(
    {
        supervisorTaskId: {
            type: Schema.Types.ObjectId,
            ref: "supervisor-tasks",
            required: true,
        },

        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
        },

        supervisorId: {
            type: Schema.Types.ObjectId,
            ref: "staff-users",
            required: true,
            index: true,
        },

        roles: [workerRequirementRoleSchema],

        summary: workerPlanSummarySchema,

        submittedAt: { type: Date, default: null },

        status: {
            type: String,
            enum: ["DRAFT", "SUBMITTED", "ALLOCATION_PENDING", "ALLOCATED"],
            default: "DRAFT",
            index: true,
        },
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