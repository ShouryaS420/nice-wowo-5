import mongoose from "mongoose";

const { Schema } = mongoose;

const workerPoolInviteSchema = new Schema(
    {
        poolId: {
            type: Schema.Types.ObjectId,
            ref: "worker-pools",
            required: true,
            index: true,
        },

        sourceType: {
            type: String,
            enum: ["WORK_ORDER", "EXECUTION_JOB"],
            default: "WORK_ORDER",
            index: true,
        },

        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            default: null,
            index: true,
        },

        executionJobId: {
            type: Schema.Types.ObjectId,
            ref: "execution-jobs",
            default: null,
            index: true,
        },

        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            index: true,
        },

        tradeKey: { type: String, trim: true, required: true, index: true },
        roleKey: { type: String, trim: true, required: true },
        roleName: { type: String, trim: true, default: "" },

        matchScore: { type: Number, default: 0, index: true },

        status: {
            type: String,
            enum: ["INVITED", "VIEWED", "JOINED", "SELECTED", "REJECTED", "EXPIRED", "CANCELLED"],
            default: "INVITED",
            index: true,
        },

        invitedAt: { type: Date, default: Date.now },
        viewedAt: { type: Date, default: null },
        joinedAt: { type: Date, default: null },
        selectedAt: { type: Date, default: null },
        rejectedAt: { type: Date, default: null },
        expiresAt: { type: Date, default: null },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

workerPoolInviteSchema.index(
    { poolId: 1, workerId: 1, roleKey: 1 },
    { unique: true }
);

const WorkerPoolInvite =
    mongoose.models["worker-pool-invites"] ||
    mongoose.model("worker-pool-invites", workerPoolInviteSchema);

export default WorkerPoolInvite;