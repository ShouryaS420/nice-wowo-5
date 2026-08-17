import mongoose from "mongoose";

const { Schema } = mongoose;

const executionHealthScoreSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            unique: true,
            index: true,
        },

        progressScore: {
            type: Number,
            default: 0,
        },

        workforceScore: {
            type: Number,
            default: 0,
        },

        productivityScore: {
            type: Number,
            default: 0,
        },

        packageScore: {
            type: Number,
            default: 0,
        },

        riskPenaltyScore: {
            type: Number,
            default: 0,
        },

        qualityScore: {
            type: Number,
            default: 0,
        },

        healthScore: {
            type: Number,
            default: 0,
            index: true,
        },

        healthStatus: {
            type: String,
            enum: [
                "HEALTHY",
                "WATCH",
                "RISK",
                "CRITICAL",
            ],
            default: "WATCH",
            index: true,
        },

        activeRiskCount: {
            type: Number,
            default: 0,
        },

        lastCalculatedAt: {
            type: Date,
            default: Date.now,
        },
    },
    {
        timestamps: true,
    }
);

export default mongoose.models["execution-health-scores"] ||
    mongoose.model(
        "execution-health-scores",
        executionHealthScoreSchema
    );