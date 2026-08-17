import mongoose from "mongoose";

const { Schema } = mongoose;

const workerAllocationSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        poolId: {
            type: Schema.Types.ObjectId,
            ref: "worker-pools",
            required: true,
            index: true,
        },

        participationId: {
            type: Schema.Types.ObjectId,
            ref: "worker-pool-participations",
            required: true,
            unique: true,
            index: true,
        },

        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            index: true,
        },

        roleKey: {
            type: String,
            required: true,
            index: true,
        },

        roleName: {
            type: String,
            trim: true,
            default: "",
        },

        tradeKey: {
            type: String,
            trim: true,
            default: "",
            index: true,
        },

        allocationStatus: {
            type: String,
            enum: [
                "ALLOCATED",
                "CONFIRMED",
                "LOCKED",
                "REJECTED",
                "REPLACED",
                "NO_SHOW",
                "COMPLETED",
                "CANCELLED",
            ],
            default: "ALLOCATED",
            index: true,
        },

        crewRole: {
            type: String,
            enum: ["LEAD", "WORKER", "HELPER", "TRAINEE", "SUPPORT"],
            default: "WORKER",
            index: true,
        },

        isTrialWorker: {
            type: Boolean,
            default: false,
            index: true,
        },

        isNewExperiencedWorker: {
            type: Boolean,
            default: false,
            index: true,
        },

        isLowLevelUtilizationWorker: {
            type: Boolean,
            default: false,
            index: true,
        },

        mentorWorkerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            default: null,
            index: true,
        },

        utilizationReason: {
            type: String,
            trim: true,
            default: "",
        },

        packageId: {
            type: Schema.Types.ObjectId,
            ref: "work-packages",
            default: null,
            index: true,
        },

        packageType: {
            type: String,
            trim: true,
            default: "",
        },

        packageTitle: {
            type: String,
            trim: true,
            default: "",
        },

        scoreSnapshot: {
            type: Object,
            default: {},
        },

        workWindow: {
            startAt: {
                type: Date,
                default: null,
                index: true,
            },

            endAt: {
                type: Date,
                default: null,
            },

            reportAt: {
                type: Date,
                default: null,
            },

            crewLockAt: {
                type: Date,
                default: null,
            },
        },

        allocatedAt: {
            type: Date,
            default: Date.now,
        },

        confirmedAt: {
            type: Date,
            default: null,
        },

        lockedAt: {
            type: Date,
            default: null,
        },

        cancelledAt: {
            type: Date,
            default: null,
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    { timestamps: true }
);

workerAllocationSchema.index({
    poolId: 1,
    roleKey: 1,
    allocationStatus: 1,
});

workerAllocationSchema.index({
    workerId: 1,
    allocationStatus: 1,
    "workWindow.startAt": 1,
});

export default mongoose.models["worker-allocations"] ||
    mongoose.model("worker-allocations", workerAllocationSchema);