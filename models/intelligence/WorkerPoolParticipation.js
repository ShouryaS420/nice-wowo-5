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

        productivityScore: {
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

const workerPoolParticipationSchema = new Schema(
    {
        poolId: {
            type: Schema.Types.ObjectId,
            ref: "worker-pools",
            required: true,
            index: true,
        },

        offerId: {
            type: Schema.Types.ObjectId,
            ref: "worker-pool-offers",
            default: null,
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

        attendanceLocationId: {
            type: Schema.Types.ObjectId,
            ref: "AttendanceLocation",
            default: null,
            index: true,
        },

        attendanceLocationSnapshot: {
            type: Schema.Types.Mixed,
            default: null,
        },

        paymentSnapshot: {
            type: Schema.Types.Mixed,
            default: null,
        },

        shiftSnapshot: {
            type: Schema.Types.Mixed,
            default: null,
        },

        acceptanceSnapshotVersion: {
            type: Number,
            default: 1,
            min: 1,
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
            required: true,
            trim: true,
            index: true,
        },

        roleKey: {
            type: String,
            required: true,
            trim: true,
            index: true,
        },

        roleName: {
            type: String,
            trim: true,
            default: "",
        },

        skillLevel: {
            type: String,
            enum: [
                "UNKNOWN",
                "HELPER",
                "SEMI_SKILLED",
                "SKILLED",
                "SENIOR",
                "MASTER",
                "SUPERVISOR",
            ],
            default: "UNKNOWN",
            index: true,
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

            crewRole: {
                type: String,
                enum: ["LEAD", "WORKER", "HELPER", "TRAINEE", "SUPPORT"],
                default: "WORKER",
            },

            utilizationReason: {
                type: String,
                enum: [
                    "",
                    "IDLE_CAPACITY_FILL",
                    "NEW_WORKER_TRIAL",
                    "LOW_LEVEL_HELPER",
                    "MIXED_CREW_BALANCE",
                    "EMERGENCY_BACKUP",
                ],
                default: "",
            },

            mentorWorkerId: {
                type: Schema.Types.ObjectId,
                ref: "vendor-users",
                default: null,
            },
        },

        selectionLayer: {
            type: String,
            enum: [
                "",
                "BEST_MATCH",
                "IDLE_RELIABLE",
                "NEARBY_VERIFIED",
                "EXPANDED_STATION",
                "MIXED_UTILIZATION",
                "NEW_WORKER_TRIAL",
                "MANUAL_OVERRIDE",
                "EMERGENCY_REPLACEMENT",
            ],
            default: "",
            index: true,
        },

        selectionReason: {
            type: String,
            trim: true,
            default: "",
        },

        waveNo: {
            type: Number,
            default: 0,
            min: 0,
            index: true,
        },

        rank: {
            type: Number,
            default: 0,
            index: true,
        },

        matchScore: {
            type: Number,
            default: 0,
            index: true,
        },

        scoreSnapshot: {
            type: scoreSnapshotSchema,
            default: () => ({}),
        },

        scoreBreakdown: {
            skill: {
                type: Number,
                default: 0,
            },

            distance: {
                type: Number,
                default: 0,
            },

            attendance: {
                type: Number,
                default: 0,
            },

            reliability: {
                type: Number,
                default: 0,
            },

            productivity: {
                type: Number,
                default: 0,
            },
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
            enum: [
                "",
                "IDLE_CAPACITY_FILL",
                "NEW_WORKER_TRIAL",
                "LOW_LEVEL_HELPER",
                "MIXED_CREW_BALANCE",
                "EMERGENCY_BACKUP",
            ],
            default: "",
            index: true,
        },

        status: {
            type: String,
            enum: [
                // New smart pool statuses
                "SELECTED",
                "STANDBY",
                "BACKUP",
                "CONFIRMED",
                "LOCKED",
                "REPLACED",
                "NOT_SELECTED",
                "NO_SHOW",
                "CHECKED_IN",
                "WORKING",
                "COMPLETED",
                "CANCELLED",

                // Old compatibility statuses
                "JOINED",
                "SHORTLISTED",
                "ALLOCATED",
                "REJECTED",
                "WITHDRAWN",
            ],
            default: "SELECTED",
            index: true,
        },

        joinedAt: {
            type: Date,
            default: Date.now,
        },

        selectedAt: {
            type: Date,
            default: null,
        },

        standbyAt: {
            type: Date,
            default: null,
        },

        backupAt: {
            type: Date,
            default: null,
        },

        confirmedAt: {
            type: Date,
            default: null,
        },

        lockedAt: {
            type: Date,
            default: null,
        },

        replacedAt: {
            type: Date,
            default: null,
        },

        notSelectedAt: {
            type: Date,
            default: null,
        },

        noShowAt: {
            type: Date,
            default: null,
        },

        checkedInAt: {
            type: Date,
            default: null,
        },

        workStartedAt: {
            type: Date,
            default: null,
        },

        completedAt: {
            type: Date,
            default: null,
        },

        cancelledAt: {
            type: Date,
            default: null,
        },

        withdrawnAt: {
            type: Date,
            default: null,
        },

        rejectedAt: {
            type: Date,
            default: null,
        },

        shortlistedAt: {
            type: Date,
            default: null,
        },

        allocatedAt: {
            type: Date,
            default: null,
        },

        shortlistedBy: {
            type: String,
            enum: ["SYSTEM", "ADMIN", "SUPERVISOR"],
            default: "SYSTEM",
        },

        shortlistRank: {
            type: Number,
            default: 0,
            index: true,
        },

        replacement: {
            replacedByWorkerId: {
                type: Schema.Types.ObjectId,
                ref: "vendor-users",
                default: null,
            },

            replacedParticipationId: {
                type: Schema.Types.ObjectId,
                ref: "worker-pool-participations",
                default: null,
            },

            replacementReason: {
                type: String,
                trim: true,
                default: "",
            },

            scoreDifference: {
                type: Number,
                default: 0,
            },
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    { timestamps: true }
);

workerPoolParticipationSchema.index(
    {
        poolId: 1,
        workerId: 1,
        roleKey: 1,
    },
    { unique: true }
);

workerPoolParticipationSchema.index({
    workOrderId: 1,
    tradeKey: 1,
    roleKey: 1,
    status: 1,
});

workerPoolParticipationSchema.index({
    workerId: 1,
    status: 1,
    "workWindow.startAt": 1,
});

workerPoolParticipationSchema.index({
    poolId: 1,
    roleKey: 1,
    status: 1,
    matchScore: -1,
});

workerPoolParticipationSchema.index({
    selectionLayer: 1,
    utilizationReason: 1,
    status: 1,
});

workerPoolParticipationSchema.index({
    isTrialWorker: 1,
    isNewExperiencedWorker: 1,
    isLowLevelUtilizationWorker: 1,
});

const WorkerPoolParticipation =
    mongoose.models["worker-pool-participations"] ||
    mongoose.model(
        "worker-pool-participations",
        workerPoolParticipationSchema
    );

export default WorkerPoolParticipation;