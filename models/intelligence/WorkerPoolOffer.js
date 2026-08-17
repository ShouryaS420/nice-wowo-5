import mongoose from "mongoose";

const { Schema } = mongoose;

const scoreSnapshotSchema = new Schema(
    {
        finalScore: {
            type: Number,
            default: 0,
            index: true,
        },

        skillScore: {
            type: Number,
            default: 0,
        },

        externalExperienceScore: {
            type: Number,
            default: 0,
        },

        warkrTrustScore: {
            type: Number,
            default: 0,
        },

        availabilityScore: {
            type: Number,
            default: 0,
        },

        distanceScore: {
            type: Number,
            default: 0,
        },

        attendanceScore: {
            type: Number,
            default: 0,
        },

        safetyScore: {
            type: Number,
            default: 0,
        },

        reliabilityScore: {
            type: Number,
            default: 0,
        },

        qualityScore: {
            type: Number,
            default: 0,
        },

        idlePriorityScore: {
            type: Number,
            default: 0,
        },

        workerLevelScore: {
            type: Number,
            default: 0,
        },

        noShowPenalty: {
            type: Number,
            default: 0,
        },

        complaintPenalty: {
            type: Number,
            default: 0,
        },

        overworkPenalty: {
            type: Number,
            default: 0,
        },
    },
    { _id: false }
);

const workerPoolOfferSchema = new Schema(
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

        requirementPlanId: {
            type: Schema.Types.ObjectId,
            ref: "worker-requirement-plans",
            default: null,
            index: true,
        },

        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            index: true,
        },

        roleId: {
            type: Schema.Types.ObjectId,
            default: null,
            index: true,
        },

        tradeKey: {
            type: String,
            trim: true,
            required: true,
            index: true,
        },

        roleKey: {
            type: String,
            trim: true,
            required: true,
            index: true,
        },

        roleName: {
            type: String,
            trim: true,
            default: "",
        },

        waveNo: {
            type: Number,
            default: 1,
            min: 1,
            index: true,
        },

        offerLayer: {
            type: String,
            enum: [
                "BEST_MATCH",
                "IDLE_RELIABLE",
                "NEARBY_VERIFIED",
                "EXPANDED_STATION",
                "MIXED_UTILIZATION",
                "NEW_WORKER_TRIAL",
            ],
            required: true,
            index: true,
        },

        rank: {
            type: Number,
            default: 0,
            index: true,
        },

        rankScore: {
            type: Number,
            default: 0,
            index: true,
        },

        scoreSnapshot: {
            type: scoreSnapshotSchema,
            default: () => ({}),
        },

        matchReasons: {
            type: [String],
            default: [],
        },

        distanceSnapshot: {
            distanceKm: {
                type: Number,
                default: null,
            },

            fromType: {
                type: String,
                enum: ["UNKNOWN", "HOME", "CURRENT_LOCATION", "STATION", "LAST_SITE"],
                default: "UNKNOWN",
            },

            cityKey: {
                type: String,
                trim: true,
                uppercase: true,
                default: "",
            },

            stationKey: {
                type: String,
                trim: true,
                uppercase: true,
                default: "",
            },
        },

        workerSnapshot: {
            name: {
                type: String,
                trim: true,
                default: "",
            },

            mobile: {
                type: String,
                trim: true,
                default: "",
            },

            skillBand: {
                type: String,
                enum: ["UNKNOWN", "HELPER", "SEMI_SKILLED", "SKILLED", "SENIOR", "MASTER"],
                default: "UNKNOWN",
            },

            skillConfidence: {
                type: String,
                enum: ["UNKNOWN", "LOW", "MEDIUM", "HIGH"],
                default: "UNKNOWN",
            },

            warkrTrustLevel: {
                type: String,
                enum: ["UNKNOWN", "TRIAL", "VERIFIED", "TRUSTED", "ELITE", "RESTRICTED", "BLOCKED"],
                default: "UNKNOWN",
            },

            claimedExperienceYears: {
                type: Number,
                default: 0,
            },
        },

        status: {
            type: String,
            enum: [
                "OFFERED",
                "VIEWED",
                "ACCEPTED",
                "DECLINED",
                "EXPIRED",
                "CANCELLED",
            ],
            default: "OFFERED",
            index: true,
        },

        offeredAt: {
            type: Date,
            default: Date.now,
            index: true,
        },

        viewedAt: {
            type: Date,
            default: null,
        },

        acceptedAt: {
            type: Date,
            default: null,
        },

        acceptanceSnapshot: {
            type: Schema.Types.Mixed,
            default: null,
        },

        declinedAt: { type: Date, default: null },
        declineReasonCode: { type: String, trim: true, uppercase: true, default: "" },
        declineReason: { type: String, trim: true, default: "" },
        replacementWaveTriggeredAt: { type: Date, default: null },

        actionLock: {
            token: { type: String, trim: true, default: "" },
            action: {
                type: String,
                enum: ["", "ACCEPT", "DECLINE"],
                default: "",
            },
            startedAt: { type: Date, default: null },
            expiresAt: { type: Date, default: null },
        },

        lastActionResult: {
            action: { type: String, trim: true, uppercase: true, default: "" },
            status: { type: String, trim: true, uppercase: true, default: "" },
            code: { type: String, trim: true, uppercase: true, default: "" },
            completedAt: { type: Date, default: null },
        },

        expiredAt: {
            type: Date,
            default: null,
        },

        cancelledAt: {
            type: Date,
            default: null,
        },

        expiresAt: {
            type: Date,
            default: null,
            index: true,
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    { timestamps: true }
);

workerPoolOfferSchema.index(
    {
        poolId: 1,
        workerId: 1,
        roleKey: 1,
    },
    { unique: true }
);

// Hard production guard: one active offer per worker per pool.
// A worker must not receive both BAR_BENDER and HELPER offers for the same work pool.
workerPoolOfferSchema.index(
    {
        poolId: 1,
        workerId: 1,
    },
    {
        unique: true,
        name: "uniq_active_offer_per_worker_per_pool",
        partialFilterExpression: {
            isActive: true,
        },
    }
);

workerPoolOfferSchema.index({
    workerId: 1,
    status: 1,
    expiresAt: 1,
});

workerPoolOfferSchema.index({
    poolId: 1,
    roleKey: 1,
    status: 1,
});

workerPoolOfferSchema.index({
    offerLayer: 1,
    waveNo: 1,
    rankScore: -1,
});

workerPoolOfferSchema.index({
    workOrderId: 1,
    tradeKey: 1,
    roleKey: 1,
});

const WorkerPoolOffer =
    mongoose.models["worker-pool-offers"] ||
    mongoose.model("worker-pool-offers", workerPoolOfferSchema);

export default WorkerPoolOffer;