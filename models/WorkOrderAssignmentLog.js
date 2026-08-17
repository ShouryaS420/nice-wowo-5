import mongoose from "mongoose";

const { Schema } = mongoose;

const candidateScoreSchema = new Schema(
    {
        staffId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Staff",
            default: null,
        },

        staffName: {
            type: String,
            trim: true,
            default: "",
        },

        role: {
            type: String,
            trim: true,
            default: "",
        },

        assignmentType: {
            type: String,
            enum: ["PRIMARY", "SECONDARY", ""],
            default: "",
        },

        priorityRank: {
            type: Number,
            default: 1,
        },

        activeTaskCount: {
            type: Number,
            default: 0,
        },

        todayTaskCount: {
            type: Number,
            default: 0,
        },

        maxActiveTasks: {
            type: Number,
            default: 0,
        },

        maxDailyVerificationTasks: {
            type: Number,
            default: 0,
        },

        score: {
            type: Number,
            default: 0,
        },

        selected: {
            type: Boolean,
            default: false,
        },

        rejected: {
            type: Boolean,
            default: false,
        },

        rejectionReason: {
            type: String,
            trim: true,
            default: "",
        },
    },
    { _id: false }
);

const workOrderAssignmentLogSchema = new Schema(
    {
        workOrderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        verificationTaskId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "WorkOrderVerificationTask",
            default: null,
            index: true,
        },

        clientId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "client-users",
            default: null,
            index: true,
        },

        siteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "client-sites",
            default: null,
            index: true,
        },

        detectedZoneId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "OperatingZone",
            default: null,
            index: true,
        },

        selectedSupervisorId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Staff",
            default: null,
            index: true,
        },

        eventType: {
            type: String,
            enum: [
                "WORK_ORDER_ASSIGNMENT_STARTED",
                "ZONE_DETECTED",
                "SUPERVISOR_SELECTED",
                "VERIFICATION_TASK_CREATED",
                "ASSIGNMENT_COMPLETED",
                "ASSIGNMENT_FAILED",
            ],
            required: true,
            index: true,
        },

        assignmentStatus: {
            type: String,
            enum: ["STARTED", "SUCCESS", "FAILED"],
            default: "STARTED",
            index: true,
        },

        triggerSource: {
            type: String,
            enum: [
                "WORK_ORDER_PLACED",
                "TOKEN_PAYMENT_VERIFIED",
                "MANUAL_RETRY",
                "SYSTEM_RETRY",
                "ADMIN_MANUAL_ASSIGNMENT",
            ],
            default: "WORK_ORDER_PLACED",
            index: true,
        },

        attempt: {
            type: Number,
            default: 1,
        },

        zoneSnapshot: {
            name: { type: String, trim: true, default: "" },
            code: { type: String, trim: true, default: "" },
            city: { type: String, trim: true, default: "Pune" },
            areaTags: { type: [String], default: [] },
        },

        selectedSupervisorSnapshot: {
            name: { type: String, trim: true, default: "" },
            mobile: { type: String, trim: true, default: "" },
            role: { type: String, trim: true, default: "" },
            assignmentType: { type: String, trim: true, default: "" },
            priorityRank: { type: Number, default: 1 },
            score: { type: Number, default: 0 },
        },

        candidates: {
            type: [candidateScoreSchema],
            default: [],
        },

        failureReason: {
            type: String,
            trim: true,
            default: "",
        },

        engineVersion: {
            type: String,
            trim: true,
            default: "ASSIGNMENT_ENGINE_V1",
        },

        metadata: {
            type: Schema.Types.Mixed,
            default: {},
        },
    },
    { timestamps: true }
);

workOrderAssignmentLogSchema.index({
    workOrderId: 1,
    createdAt: -1,
});

workOrderAssignmentLogSchema.index({
    detectedZoneId: 1,
    assignmentStatus: 1,
    createdAt: -1,
});

workOrderAssignmentLogSchema.index({
    selectedSupervisorId: 1,
    assignmentStatus: 1,
    createdAt: -1,
});

export default mongoose.model(
    "WorkOrderAssignmentLog",
    workOrderAssignmentLogSchema
);