import mongoose from "mongoose";

const { Schema } = mongoose;

const riskAlertSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            default: null,
            index: true,
        },

        packageId: {
            type: Schema.Types.ObjectId,
            default: null,
            index: true,
        },

        supervisorId: {
            type: Schema.Types.ObjectId,
            default: null,
            index: true,
        },

        cityKey: {
            type: String,
            default: "",
            index: true,
        },

        riskType: {
            type: String,
            required: true,
            enum: [
                "WORKER_SHORTAGE",
                "PACKAGE_DELAY",
                "LOW_PRODUCTIVITY",
                "SUPERVISOR_RISK",
                "CAPACITY_OVERLOAD",
                "DEMAND_SURGE",
                "EXECUTION_DELAY",
                "ATTENDANCE_RISK",
            ],
            index: true,
        },

        severity: {
            type: String,
            enum: [
                "LOW",
                "MEDIUM",
                "HIGH",
                "CRITICAL",
            ],
            default: "MEDIUM",
            index: true,
        },

        title: {
            type: String,
            default: "",
        },

        description: {
            type: String,
            default: "",
        },

        recommendation: {
            type: String,
            default: "",
        },

        isResolved: {
            type: Boolean,
            default: false,
            index: true,
        },

        resolvedAt: {
            type: Date,
            default: null,
        },

        detectedAt: {
            type: Date,
            default: Date.now,
        },
    },
    {
        timestamps: true,
    }
);

export default mongoose.models["risk-alerts"] ||
    mongoose.model(
        "risk-alerts",
        riskAlertSchema
    );