import mongoose from "mongoose";

const { Schema } = mongoose;

const packageProgressSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        packageId: {
            type: Schema.Types.ObjectId,
            ref: "work-packages",
            required: true,
            index: true,
        },

        packageType: {
            type: String,
            default: "",
            index: true,
        },

        packageTitle: {
            type: String,
            default: "",
        },

        tradeKey: {
            type: String,
            default: "",
            index: true,
        },

        totalWorkersRequired: {
            type: Number,
            default: 0,
        },

        totalWorkersAssigned: {
            type: Number,
            default: 0,
        },

        totalWorkersCompleted: {
            type: Number,
            default: 0,
        },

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
            index: true,
        },

        startedAt: Date,
        completedAt: Date,

        lastCalculatedAt: Date,

        isActive: {
            type: Boolean,
            default: true,
        },
    },
    {
        timestamps: true,
    }
);

packageProgressSchema.index(
    {
        workOrderId: 1,
        packageId: 1,
    },
    {
        unique: true,
    }
);

export default mongoose.models["package-progress"] ||
    mongoose.model(
        "package-progress",
        packageProgressSchema
    );