import mongoose from "mongoose";

const { Schema } = mongoose;

const packageProgressSchema = new Schema(
    {
        packageId: {
            type: Schema.Types.ObjectId,
            required: true,
        },

        packageTitle: String,

        totalWorkers: {
            type: Number,
            default: 0,
        },

        assignedWorkers: {
            type: Number,
            default: 0,
        },

        activeWorkers: {
            type: Number,
            default: 0,
        },

        completedWorkers: {
            type: Number,
            default: 0,
        },

        progressPercent: {
            type: Number,
            default: 0,
        },
    },
    { _id: false }
);

const workOrderProgressSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            unique: true,
            required: true,
            index: true,
        },

        supervisorTaskId: {
            type: Schema.Types.ObjectId,
            ref: "supervisor-tasks",
        },

        totalPackages: Number,

        completedPackages: Number,

        totalWorkersRequired: Number,

        totalWorkersAssigned: Number,

        totalWorkersCompleted: Number,

        progressPercent: {
            type: Number,
            default: 0,
            index: true,
        },

        status: {
            type: String,
            enum: [
                "NOT_STARTED",
                "IN_PROGRESS",
                "COMPLETED",
            ],
            default: "NOT_STARTED",
        },

        packages: [packageProgressSchema],

        lastCalculatedAt: Date,
    },
    {
        timestamps: true,
    }
);

export default mongoose.models["work-order-progress"] ||
    mongoose.model(
        "work-order-progress",
        workOrderProgressSchema
    );