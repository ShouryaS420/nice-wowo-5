import mongoose from "mongoose";

const { Schema } = mongoose;

const workerAssignmentHistorySchema = new Schema(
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

        workerTaskId: {
            type: Schema.Types.ObjectId,
            ref: "worker-tasks",
            default: null,
            index: true,
        },

        tradeKey: { type: String, trim: true, default: "", index: true },
        roleKey: { type: String, trim: true, default: "" },

        status: {
            type: String,
            enum: [
                "INVITED",
                "JOINED",
                "SELECTED",
                "ASSIGNED",
                "ON_SITE",
                "COMPLETED",
                "CANCELLED",
                "NO_SHOW",
                "REJECTED",
            ],
            default: "INVITED",
            index: true,
        },

        assignedAt: { type: Date, default: null },
        startedAt: { type: Date, default: null },
        completedAt: { type: Date, default: null },

        promisedPay: { type: Number, default: 0 },
        finalPay: { type: Number, default: 0 },

        outputQty: { type: Number, default: 0 },
        outputUnit: { type: String, trim: true, default: "" },

        rating: { type: Number, min: 0, max: 5, default: 0 },
        remarks: { type: String, trim: true, default: "" },
    },
    { timestamps: true }
);

workerAssignmentHistorySchema.index({ workerId: 1, status: 1, createdAt: -1 });
workerAssignmentHistorySchema.index({ workOrderId: 1, tradeKey: 1 });

export default mongoose.model(
    "worker-assignment-history",
    workerAssignmentHistorySchema
);