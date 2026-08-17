import mongoose from "mongoose";

const { Schema } = mongoose;

const supervisorProductivityLogSchema = new Schema(
    {
        supervisorId: {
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

        dateKey: {
            type: String,
            required: true,
            index: true,
        },

        totalWorkersAssigned: { type: Number, default: 0 },
        totalWorkersReached: { type: Number, default: 0 },
        totalWorkersStarted: { type: Number, default: 0 },
        totalWorkersCompleted: { type: Number, default: 0 },

        plannedQty: { type: Number, default: 0 },
        actualQty: { type: Number, default: 0 },
        unit: { type: String, trim: true, default: "" },

        siteDisciplineScore: { type: Number, default: 0 },
        completionScore: { type: Number, default: 0 },
        productivityScore: { type: Number, default: 0 },
        overallScore: { type: Number, default: 0, index: true },

        remarks: { type: String, trim: true, default: "" },
    },
    { timestamps: true }
);

supervisorProductivityLogSchema.index(
    { supervisorId: 1, workOrderId: 1, dateKey: 1 },
    { unique: true }
);

const SupervisorProductivityLog =
    mongoose.models["supervisor-productivity-logs"] ||
    mongoose.model(
        "supervisor-productivity-logs",
        supervisorProductivityLogSchema
    );

export default SupervisorProductivityLog;