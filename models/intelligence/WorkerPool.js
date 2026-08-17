import mongoose from "mongoose";

const { Schema } = mongoose;

const poolRoleSchema = new Schema(
    {
        requirementRoleId: {
            type: Schema.Types.ObjectId,
            default: null,
            index: true,
        },

        packageId: {
            type: Schema.Types.ObjectId,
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
            required: true,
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
            default: "SKILLED",
            index: true,
        },

        riskLevel: {
            type: String,
            enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
            default: "MEDIUM",
            index: true,
        },

        allowTrialWorkers: {
            type: Boolean,
            default: true,
        },

        allowLowLevelHelpers: {
            type: Boolean,
            default: true,
        },

        requiredWorkers: {
            type: Number,
            default: 1,
            min: 0,
        },

        offeredWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        viewedWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        acceptedWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        joinedWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        selectedWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        standbyWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        confirmedWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        lockedWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        replacedWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        noShowWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        completedWorkers: {
            type: Number,
            default: 0,
            min: 0,
        },

        availableSpots: {
            type: Number,
            default: 0,
            min: 0,
        },

        standbyLimit: {
            type: Number,
            default: 0,
            min: 0,
        },

        waveNo: {
            type: Number,
            default: 0,
            min: 0,
        },

        status: {
            type: String,
            enum: [
                "OPEN",
                "PARTIAL",
                "FULL",
                "FULL_WITH_STANDBY",
                "FILLED",
                "LOCKED",
                "CANCELLED",
            ],
            default: "OPEN",
            index: true,
        },
    },
    { _id: true }
);

const workerPoolSchema = new Schema(
    {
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

        categoryId: {
            type: Schema.Types.ObjectId,
            ref: "work-categories",
            default: null,
            index: true,
        },

        workTypeId: {
            type: Schema.Types.ObjectId,
            ref: "work-types",
            default: null,
            index: true,
        },

        categorySnapshot: {
            type: Schema.Types.Mixed,
            default: null,
        },

        workTypeSnapshot: {
            type: Schema.Types.Mixed,
            default: null,
        },

        requirementPlanId: {
            type: Schema.Types.ObjectId,
            ref: "worker-requirement-plans",
            default: null,
            index: true,
        },

        executionSlotLockId: {
            type: Schema.Types.ObjectId,
            default: null,
            index: true,
        },

        categoryKey: {
            type: String,
            trim: true,
            default: "",
            index: true,
        },

        workTypeKey: {
            type: String,
            trim: true,
            default: "",
            index: true,
        },

        workTitle: {
            type: String,
            trim: true,
            default: "Work Order",
        },

        executionDateKey: {
            type: String,
            trim: true,
            default: "",
            index: true,
        },

        cityKey: {
            type: String,
            trim: true,
            uppercase: true,
            default: "PUNE",
            index: true,
        },

        stationKey: {
            type: String,
            trim: true,
            uppercase: true,
            default: "",
            index: true,
        },

        attendanceLocationId: {
            type: Schema.Types.ObjectId,
            ref: "AttendanceLocation",
            default: null,
            index: true,
        },

        attendanceLocationSnapshot: {
            name: { type: String, trim: true, default: "" },
            address: { type: String, trim: true, default: "" },
            latitude: { type: Number, default: null },
            longitude: { type: Number, default: null },
            radiusM: { type: Number, default: 150 },
        },

        siteSnapshot: {
            area: {
                type: String,
                trim: true,
                default: "",
            },

            city: {
                type: String,
                trim: true,
                default: "",
            },

            address: {
                type: String,
                trim: true,
                default: "",
            },

            latitude: {
                type: Number,
                default: null,
            },

            longitude: {
                type: Number,
                default: null,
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
                index: true,
            },
        },

        offerStrategy: {
            mode: {
                type: String,
                enum: ["SMART_CONTROLLED", "OPEN_POOL", "MANUAL"],
                default: "SMART_CONTROLLED",
                index: true,
            },

            offerMultiplier: {
                type: Number,
                default: 1.4,
                min: 1,
                max: 5,
            },

            offerBuffer: {
                type: Number,
                default: 2,
                min: 0,
            },

            offerExpiryMinutes: {
                type: Number,
                default: 15,
                min: 1,
            },

            maxWaveNo: {
                type: Number,
                default: 5,
                min: 1,
            },

            allowStandby: {
                type: Boolean,
                default: true,
            },

            standbyMultiplier: {
                type: Number,
                default: 0.3,
                min: 0,
                max: 2,
            },

            autoReplacementEnabled: {
                type: Boolean,
                default: true,
            },

            replacementScoreGap: {
                type: Number,
                default: 18,
                min: 0,
                max: 100,
            },

            maxReplacementsPerRole: {
                type: Number,
                default: 2,
                min: 0,
                max: 20,
            },

            mixedUtilizationEnabled: {
                type: Boolean,
                default: true,
            },

            newWorkerTrialEnabled: {
                type: Boolean,
                default: true,
            },
        },

        waveState: {
            currentWaveNo: {
                type: Number,
                default: 0,
                min: 0,
                index: true,
            },

            currentLayer: {
                type: String,
                enum: [
                    "",
                    "BEST_MATCH",
                    "IDLE_RELIABLE",
                    "NEARBY_VERIFIED",
                    "EXPANDED_STATION",
                    "MIXED_UTILIZATION",
                    "NEW_WORKER_TRIAL",
                ],
                default: "",
                index: true,
            },

            lastWaveRunAt: {
                type: Date,
                default: null,
            },

            nextWaveEligibleAt: {
                type: Date,
                default: null,
            },

            isWaveRunning: {
                type: Boolean,
                default: false,
                index: true,
            },
        },

        roles: {
            type: [poolRoleSchema],
            default: [],
        },

        summary: {
            totalRoles: {
                type: Number,
                default: 0,
            },

            totalRequiredWorkers: {
                type: Number,
                default: 0,
            },

            totalOfferedWorkers: {
                type: Number,
                default: 0,
            },

            totalViewedWorkers: {
                type: Number,
                default: 0,
            },

            totalAcceptedWorkers: {
                type: Number,
                default: 0,
            },

            totalJoinedWorkers: {
                type: Number,
                default: 0,
            },

            totalSelectedWorkers: {
                type: Number,
                default: 0,
            },

            totalStandbyWorkers: {
                type: Number,
                default: 0,
            },

            totalConfirmedWorkers: {
                type: Number,
                default: 0,
            },

            totalLockedWorkers: {
                type: Number,
                default: 0,
            },

            totalReplacedWorkers: {
                type: Number,
                default: 0,
            },

            totalNoShowWorkers: {
                type: Number,
                default: 0,
            },

            totalCompletedWorkers: {
                type: Number,
                default: 0,
            },
        },

        status: {
            type: String,
            enum: [
                "DRAFT",
                "OPEN",
                "PARTIAL",
                "FULL",
                "FILLED",
                "FULL_WITH_STANDBY",
                "LOCK_READY",
                "LOCKED",
                "IN_PROGRESS",
                "COMPLETED",
                "CANCELLED",
            ],
            default: "OPEN",
            index: true,
        },

        createdReason: {
            type: String,
            enum: [
                "SLOT_LOCKED",
                "PAYMENT_SUCCESS",
                "ADMIN_REBUILD",
                "SYSTEM_REBUILD",
                "MANUAL",
                "EXECUTION_JOB_PUBLISHED",
            ],
            default: "SLOT_LOCKED",
            index: true,
        },

        openedAt: {
            type: Date,
            default: Date.now,
        },

        filledAt: {
            type: Date,
            default: null,
        },

        lockReadyAt: {
            type: Date,
            default: null,
        },

        lockedAt: {
            type: Date,
            default: null,
        },

        autoCrewLock: {
            isRunning: {
                type: Boolean,
                default: false,
                index: true,
            },

            startedAt: {
                type: Date,
                default: null,
            },

            completedAt: {
                type: Date,
                default: null,
            },

            lastErrorAt: {
                type: Date,
                default: null,
            },

            lastError: {
                type: String,
                trim: true,
                default: "",
            },

            runCount: {
                type: Number,
                default: 0,
            },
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

workerPoolSchema.index(
    { executionJobId: 1 },
    { unique: true, sparse: true, name: "uniq_execution_job_pool" }
);

workerPoolSchema.index({
    cityKey: 1,
    stationKey: 1,
    executionDateKey: 1,
    status: 1,
});

workerPoolSchema.index({
    workTypeKey: 1,
    "roles.tradeKey": 1,
    status: 1,
});

workerPoolSchema.index({
    "workWindow.startAt": 1,
    status: 1,
});

workerPoolSchema.index({
    "waveState.currentWaveNo": 1,
    "waveState.currentLayer": 1,
});

workerPoolSchema.index({
    status: 1,
    lockedAt: 1,
    lockReadyAt: 1,
    "autoCrewLock.isRunning": 1,
});

const WorkerPool =
    mongoose.models["worker-pools"] ||
    mongoose.model("worker-pools", workerPoolSchema);

export default WorkerPool;