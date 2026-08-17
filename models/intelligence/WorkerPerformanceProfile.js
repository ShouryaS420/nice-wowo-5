import mongoose from "mongoose";

const { Schema } = mongoose;

const workerPerformanceProfileSchema = new Schema(
    {
        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            unique: true,
            index: true,
        },

        completedJobs: { type: Number, default: 0 },
        cancelledJobs: { type: Number, default: 0 },
        noShowCount: { type: Number, default: 0 },

        totalWorkDays: { type: Number, default: 0 },
        totalOutputQty: { type: Number, default: 0 },
        outputUnit: { type: String, trim: true, default: "" },

        attendanceScore: { type: Number, min: 0, max: 100, default: 70 },
        productivityScore: { type: Number, min: 0, max: 100, default: 60 },
        qualityScore: { type: Number, min: 0, max: 100, default: 70 },
        reliabilityScore: { type: Number, min: 0, max: 100, default: 70 },

        overallScore: { type: Number, min: 0, max: 100, default: 67, index: true },

        lastCalculatedAt: { type: Date, default: null },
        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

workerPerformanceProfileSchema.index({ overallScore: -1, reliabilityScore: -1 });

export default mongoose.model(
    "worker-performance-profiles",
    workerPerformanceProfileSchema
);