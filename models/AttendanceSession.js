import mongoose from "mongoose";

const PointSchema = new mongoose.Schema(
    {
        lat: Number,
        lng: Number,
        accuracyM: Number,

        locationId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation" },
        distanceM: Number,
        radiusM: Number,
        withinRange: Boolean,

        source: { type: String, default: "MOBILE" },
    },
    { _id: false }
);


const WorkerJobLinkSchema = new mongoose.Schema(
    {
        workerJobId: { type: mongoose.Schema.Types.ObjectId, ref: "worker-jobs", default: null },
        workOrderId: { type: mongoose.Schema.Types.ObjectId, ref: "work-orders", default: null },
        poolId: { type: mongoose.Schema.Types.ObjectId, ref: "worker-pools", default: null },
        participationId: { type: mongoose.Schema.Types.ObjectId, ref: "worker-pool-participations", default: null },
        roleKey: { type: String, default: "" },
        roleName: { type: String, default: "" },
        tradeKey: { type: String, default: "" },
    },
    { _id: false }
);

const ExecutionJobLinkSchema = new mongoose.Schema(
    {
        executionJobId: { type: mongoose.Schema.Types.ObjectId, ref: "execution-jobs", default: null },
        assignmentId: { type: mongoose.Schema.Types.ObjectId, ref: "execution-job-assignments", default: null },
        siteId: { type: mongoose.Schema.Types.ObjectId, ref: "client-sites", default: null },
        paymentType: { type: String, enum: ["TARGET_BASED", "HAJARI_BASED", ""], default: "" },
        checkInSource: { type: String, enum: ["HOME", "JOB_SCREEN", ""], default: "" },
        checkOutSource: { type: String, enum: ["HOME", "JOB_SCREEN", ""], default: "" },
        geoLocation: {
            latitude: { type: Number, default: null },
            longitude: { type: Number, default: null },
            radiusMeters: { type: Number, default: null },
            formattedAddress: { type: String, default: "" },
        },
        workerRoleKey: { type: String, default: "" },
        workerRoleName: { type: String, default: "" },
    },
    { _id: false }
);

const SwitchLogSchema = new mongoose.Schema(
    {
        at: { type: Date, required: true },

        fromLocationId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation", default: null },
        toLocationId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation", required: true },

        selfieUrl: { type: String, default: "" },

        point: { type: PointSchema, default: null },
    },
    { _id: false }
);

const AttendanceSessionSchema = new mongoose.Schema(
    {
        vendorId: { type: mongoose.Schema.Types.ObjectId, ref: "vendor-users", required: true, },
        dateKey: { type: String, required: true, }, // YYYY-MM-DD (IST)

        sessionNo: { type: Number, required: true },

        checkInAt: { type: Date },
        checkOutAt: { type: Date },

        checkIn: { type: PointSchema, default: null },
        checkOut: { type: PointSchema, default: null },

        // Selected / active location for this open session (PLOT or SITE)
        activeLocationId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation", default: null },
        // If active location is a plot, store the parent gated-community id (for Rule B checkout)
        activeCommunityId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation", default: null },

        // Selfies
        checkInSelfieUrl: { type: String, default: "" },
        checkOutSelfieUrl: { type: String, default: "" },

        // Link normal attendance session with assigned WorkerJob when check-in starts from My Work.
        workerJob: { type: WorkerJobLinkSchema, default: null },

        // Independent Execution Job link. Home and Job screens share this same session.
        executionJob: { type: ExecutionJobLinkSchema, default: null },

        // Phase 1: immutable attendance context selected when check-in starts.
        attendanceContext: {
            type: String,
            enum: ["NORMAL", "JOB"],
            default: "NORMAL",
            index: true,
        },
        attendanceContextSnapshot: {
            policyVersion: { type: String, default: "ATTENDANCE_POLICY_V1" },
            source: { type: String, enum: ["HOME", "JOB_SCREEN", "MOBILE", "WORKER_JOB", "SYSTEM", ""], default: "" },
            executionJobId: { type: mongoose.Schema.Types.ObjectId, ref: "execution-jobs", default: null },
            assignmentId: { type: mongoose.Schema.Types.ObjectId, ref: "execution-job-assignments", default: null },
            workerPoolId: { type: mongoose.Schema.Types.ObjectId, ref: "worker-pools", default: null },
            attendanceLocationId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation", default: null },
            resolvedAt: { type: Date, default: null },
        },

        // Switch audit trail
        switchLogs: { type: [SwitchLogSchema], default: [] },

        durationMins: { type: Number, default: 0 },

        shift: {
            policyVersion: { type: String, default: "ATTENDANCE_POLICY_V1" },
            type: {
                type: String,
                enum: ["SHIFT_07_19", "SHIFT_09_18", "SHIFT_10_18", null],
                default: null,
            },
            legacyPayrollCode: { type: String, enum: ["A", "C", null], default: null },
            startHHMM: { type: String, default: null },      // "07:00"
            endHHMM: { type: String, default: null },        // "19:00"
            lunchStartHHMM: { type: String, default: null }, // "13:00"
            lunchEndHHMM: { type: String, default: null },   // "14:00"

            // snapshot grace policy used at that time
            graceInEarlyMins: { type: Number, default: null },
            graceInLateMins: { type: Number, default: null },
            earlyCheckoutGraceMins: { type: Number, default: null },
            graceOutLateMins: { type: Number, default: null },
            deductionMode: { type: String, default: "PROPORTIONAL_MINUTES" },
            overtimeMode: { type: String, default: "APPROVAL_REQUIRED" },
        },

        checkoutType: {
            type: String,
            enum: ["NORMAL", "EMERGENCY"],
            default: "NORMAL",
        },

        emergency: {
            requested: { type: Boolean, default: false },
            reason: { type: String, default: "" },
            requestedAt: { type: Date, default: null },
        },

        approval: {
            status: {
                type: String,
                enum: ["NONE", "PENDING", "APPROVED", "REJECTED"],
                default: "NONE",
            },
            by: { type: mongoose.Schema.Types.ObjectId, ref: "vendor-users", default: null }, // supervisor/admin user id
            at: { type: Date, default: null },
            note: { type: String, default: "" },
        },

        workMins: { type: Number, default: 0 },        // final computed work minutes (minus lunch if applied)
        breakMins: { type: Number, default: 0 },       // optional if you want
        dayStatus: {
            type: String,
            enum: ["PENDING", "FULL", "HALF", "ABSENT"],
            default: "PENDING",
        },

        flags: { type: [String], default: [] },

        // Phase 1: wage/rule source is snapshotted at attendance start.
        paymentPolicySnapshot: {
            calculationVersion: { type: String, default: "WORKDAY_CALCULATION_V1" },
            rateSource: { type: String, default: "" },
            paymentType: { type: String, enum: ["TARGET_BASED", "HAJARI_BASED", "NORMAL_DAILY", ""], default: "" },
            tradeKey: { type: String, default: "" },
            roleKey: { type: String, default: "" },
            skillLevel: { type: String, default: "" },
            fullDayRate: { type: Number, default: 0 },
            halfDayRate: { type: Number, default: 0 },
            overtimeRatePerHour: { type: Number, default: 0 },
            targetAmount: { type: Number, default: 0 },
            lockedAt: { type: Date, default: null },
        },

        settlement: {
            status: {
                type: String,
                enum: ["NOT_CALCULATED", "PROVISIONAL", "PENDING_VERIFICATION", "APPROVED", "PAYABLE", "PAID", "REJECTED", "ADJUSTED"],
                default: "NOT_CALCULATED",
            },
            calculationVersion: { type: String, default: "WORKDAY_CALCULATION_V1" },
            calculatedAt: { type: Date, default: null },
            grossAmount: { type: Number, default: 0 },
            deductionTotal: { type: Number, default: 0 },
            bonusTotal: { type: Number, default: 0 },
            overtimeAmount: { type: Number, default: 0 },
            netAmount: { type: Number, default: 0 },
            lateCheckInMins: { type: Number, default: 0 },
            earlyCheckOutMins: { type: Number, default: 0 },
            workDayId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkerWorkDay", default: null },
            adjustments: { type: [mongoose.Schema.Types.Mixed], default: [] },
        },

        // add inside schema definition
        journey: {
            status: { type: String, enum: ["NONE", "TRAVELLING"], default: "NONE" },

            fromLocationId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation", default: null },
            toLocationId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceLocation", default: null },

            startedAt: { type: Date, default: null },
            etaMins: { type: Number, default: null },

            startPoint: {
                lat: { type: Number, default: null },
                lng: { type: Number, default: null },
                accuracyM: { type: Number, default: null },
                source: { type: String, default: "MOBILE" },
            },
        },

        siteExitPermission: {
            approved: { type: Boolean, default: false },
            incidentId: { type: mongoose.Schema.Types.ObjectId, ref: "WorkerSiteExitIncident", default: null },
            requestedAt: { type: Date, default: null },
            approvedAt: { type: Date, default: null },
            approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Staff", default: null },
            validUntil: { type: Date, default: null },
            reason: { type: String, default: "" },
        },

        status: {
            type: String,
            enum: ["OPEN", "CLOSED", "AUTO_CLOSED"],
            default: "OPEN",
            index: true,
        },
    },
    { timestamps: true }
);

AttendanceSessionSchema.index({ "approval.status": 1, dateKey: 1 });
AttendanceSessionSchema.index({ "workerJob.workerJobId": 1, dateKey: 1 });
AttendanceSessionSchema.index({ "executionJob.executionJobId": 1, vendorId: 1, dateKey: 1 });
AttendanceSessionSchema.index({ checkInAt: -1 });

export default mongoose.model("AttendanceSession", AttendanceSessionSchema);
