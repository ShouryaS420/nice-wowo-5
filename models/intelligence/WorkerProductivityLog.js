import mongoose from "mongoose";

const { Schema } = mongoose;

const workerProductivityLogSchema = new Schema(
    {
        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            index: true,
        },

        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        workerJobId: {
            type: Schema.Types.ObjectId,
            ref: "worker-jobs",
            required: true,
            index: true,
        },

        tradeKey: { type: String, trim: true, default: "", index: true },
        roleKey: { type: String, trim: true, default: "", index: true },

        dateKey: {
            type: String,
            required: true,
            index: true,
        },

        plannedQty: { type: Number, default: 0 },
        actualQty: { type: Number, default: 0 },
        unit: { type: String, trim: true, default: "" },

        plannedHours: { type: Number, default: 8 },
        actualHours: { type: Number, default: 0 },

        attendanceStatus: {
            type: String,
            enum: ["PRESENT", "HALF_DAY", "ABSENT", "LATE", "NOT_MARKED"],
            default: "NOT_MARKED",
            index: true,
        },

        qualityIssues: { type: Number, default: 0 },
        reworkRequired: { type: Boolean, default: false },

        productivityScore: { type: Number, default: 0, index: true },
        attendanceScore: { type: Number, default: 0 },
        qualityScore: { type: Number, default: 0 },
        overallScore: { type: Number, default: 0, index: true },

        remarks: { type: String, trim: true, default: "" },
    },
    { timestamps: true }
);

workerProductivityLogSchema.index(
    { workerJobId: 1, dateKey: 1 },
    { unique: true }
);

const WorkerProductivityLog =
    mongoose.models["worker-productivity-logs"] ||
    mongoose.model("worker-productivity-logs", workerProductivityLogSchema);

export default WorkerProductivityLog;