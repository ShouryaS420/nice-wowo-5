import mongoose from "mongoose";

const { Schema } = mongoose;

const locationSnapshotSchema = new Schema(
    {
        name: { type: String, trim: true, default: "" },
        address: { type: String, trim: true, default: "" },
        area: { type: String, trim: true, default: "" },
        city: { type: String, trim: true, default: "" },
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        radiusMeters: { type: Number, default: 100 },
    },
    { _id: false }
);

const staffSnapshotSchema = new Schema(
    {
        staffId: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
        name: { type: String, trim: true, default: "" },
        mobile: { type: String, trim: true, default: "" },
        role: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const reportPhotoSchema = new Schema(
    {
        url: { type: String, trim: true, default: "" },
        caption: { type: String, trim: true, default: "" },
        capturedAt: { type: Date, default: null },
        lat: { type: Number, default: null },
        lng: { type: Number, default: null },
        accuracyM: { type: Number, default: null },
    },
    { _id: false }
);

const workerSnapshotSchema = new Schema(
    {
        workerJobId: { type: Schema.Types.ObjectId, ref: "worker-jobs", required: true },
        workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", default: null },
        name: { type: String, trim: true, default: "" },
        mobile: { type: String, trim: true, default: "" },
        roleName: { type: String, trim: true, default: "" },
        tradeKey: { type: String, trim: true, default: "" },
        checkInAt: { type: Date, default: null },
        checkOutAt: { type: Date, default: null },
        status: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const supervisorDailyReportSchema = new Schema(
    {
        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", required: true, index: true },
        poolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null, index: true },
        readinessTaskId: { type: Schema.Types.ObjectId, ref: "labour-readiness-tasks", default: null, index: true },
        stationGroupId: { type: Schema.Types.ObjectId, ref: "execution-station-groups", default: null, index: true },
        dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", default: null, index: true },

        executionDateKey: { type: String, trim: true, default: "", index: true },
        shiftKey: { type: String, trim: true, default: "" },
        siteSnapshot: locationSnapshotSchema,
        supervisor: staffSnapshotSchema,

        readiness: {
            status: {
                type: String,
                enum: ["PENDING", "SITE_READY", "SITE_NOT_READY", "ISSUE_REPORTED"],
                default: "PENDING",
                index: true,
            },
            checklist: {
                materialReady: { type: Boolean, default: false },
                workAreaReady: { type: Boolean, default: false },
                accessClear: { type: Boolean, default: false },
                safetyClear: { type: Boolean, default: false },
            },
            remark: { type: String, trim: true, default: "" },
            photos: { type: [reportPhotoSchema], default: [] },
            submittedAt: { type: Date, default: null },
        },

        morning: {
            status: {
                type: String,
                enum: ["PENDING", "SUBMITTED"],
                default: "PENDING",
                index: true,
            },
            briefingRemark: { type: String, trim: true, default: "" },
            safetyRemark: { type: String, trim: true, default: "" },
            workerCount: { type: Number, default: 0 },
            checkedInCount: { type: Number, default: 0 },
            photos: { type: [reportPhotoSchema], default: [] },
            submittedAt: { type: Date, default: null },
        },

        evening: {
            status: {
                type: String,
                enum: ["PENDING", "SUBMITTED"],
                default: "PENDING",
                index: true,
            },
            workCompletedRemark: { type: String, trim: true, default: "" },
            issueRemark: { type: String, trim: true, default: "" },
            tomorrowRequirement: { type: String, trim: true, default: "" },
            workerCount: { type: Number, default: 0 },
            checkedOutCount: { type: Number, default: 0 },
            photos: { type: [reportPhotoSchema], default: [] },
            submittedAt: { type: Date, default: null },
        },

        workers: { type: [workerSnapshotSchema], default: [] },

        status: {
            type: String,
            enum: [
                "PENDING_SITE_READINESS",
                "SITE_READY",
                "SITE_NOT_READY",
                "MORNING_PENDING",
                "MORNING_SUBMITTED",
                "EVENING_PENDING",
                "DAY_COMPLETED",
                "ATTENTION_REQUIRED",
            ],
            default: "PENDING_SITE_READINESS",
            index: true,
        },

        clientTimeline: {
            siteReadyVisible: { type: Boolean, default: false },
            workStartedVisible: { type: Boolean, default: false },
            dayCompletedVisible: { type: Boolean, default: false },
        },

        meta: {
            source: { type: String, trim: true, default: "OPS10_SUPERVISOR_DAILY_REPORT" },
            warnings: { type: [String], default: [] },
            lastCalculatedAt: { type: Date, default: null },
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

supervisorDailyReportSchema.index(
    { workOrderId: 1, readinessTaskId: 1, executionDateKey: 1, isActive: 1 },
    { unique: true, partialFilterExpression: { isActive: true } }
);
supervisorDailyReportSchema.index({ "supervisor.staffId": 1, status: 1, isActive: 1 });

const SupervisorDailyReport =
    mongoose.models["supervisor-daily-reports"] ||
    mongoose.model("supervisor-daily-reports", supervisorDailyReportSchema);

export default SupervisorDailyReport;
