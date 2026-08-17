import mongoose from "mongoose";

const { Schema } = mongoose;

const locationSnapshotSchema = new Schema(
    {
        siteId: { type: Schema.Types.ObjectId, default: null },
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
        staffId: { type: Schema.Types.ObjectId, ref: "Staff", default: null, index: true },
        name: { type: String, trim: true, default: "" },
        mobile: { type: String, trim: true, default: "" },
        role: { type: String, trim: true, default: "" },
        distanceMeters: { type: Number, default: null },
    },
    { _id: false }
);

const supervisorBriefingContextSchema = new Schema(
    {
        previousSiteVisitNotes: { type: String, trim: true, default: "" },
        materialNotes: { type: String, trim: true, default: "" },
        feasibilityNotes: { type: String, trim: true, default: "" },
        workerRequirementSummary: { type: String, trim: true, default: "" },
        clientQuestions: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const executionSupervisorAssignmentSchema = new Schema(
    {
        executionPlanId: {
            type: Schema.Types.ObjectId,
            ref: "operation-execution-plans",
            required: true,
            index: true,
        },
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },
        poolId: {
            type: Schema.Types.ObjectId,
            ref: "worker-pools",
            default: null,
            index: true,
        },
        clientId: {
            type: Schema.Types.ObjectId,
            ref: "client-users",
            default: null,
            index: true,
        },

        previousSupervisor: staffSnapshotSchema,
        assignedSupervisor: staffSnapshotSchema,

        assignmentSource: {
            type: String,
            enum: ["PREVIOUS_SUPERVISOR", "AUTO_NEAREST", "MANUAL_ADMIN", "ATTENTION_REQUIRED"],
            default: "ATTENTION_REQUIRED",
            index: true,
        },

        siteSnapshot: locationSnapshotSchema,

        schedule: {
            executionDateKey: { type: String, trim: true, default: "", index: true },
            expectedReachAt: { type: Date, default: null },
            workersExpectedAt: { type: Date, default: null },
        },

        status: {
            type: String,
            enum: [
                "ASSIGNED",
                "ACCEPTED",
                "REACHED_SITE",
                "SITE_READY",
                "WORKERS_VERIFIED",
                "MORNING_BRIEFED",
                "DAY_COMPLETED",
                "ATTENTION_REQUIRED",
                "CANCELLED",
            ],
            default: "ASSIGNED",
            index: true,
        },

        reachedSite: {
            at: { type: Date, default: null },
            lat: { type: Number, default: null },
            lng: { type: Number, default: null },
            accuracyM: { type: Number, default: null },
            photoUrl: { type: String, trim: true, default: "" },
            remark: { type: String, trim: true, default: "" },
        },

        availabilityCheck: {
            previousSupervisorAvailable: { type: Boolean, default: false },
            previousSupervisorReason: { type: String, trim: true, default: "" },
            chosenDistanceMeters: { type: Number, default: null },
            candidateCount: { type: Number, default: 0 },
            reason: { type: String, trim: true, default: "" },
        },

        briefingContext: supervisorBriefingContextSchema,

        meta: {
            source: { type: String, trim: true, default: "OPS13A_EXECUTION_SUPERVISOR_ASSIGNMENT" },
            warnings: { type: [String], default: [] },
            assignedAt: { type: Date, default: null },
            lastCalculatedAt: { type: Date, default: null },
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

executionSupervisorAssignmentSchema.index(
    { executionPlanId: 1, workOrderId: 1, isActive: 1 },
    { unique: true, partialFilterExpression: { isActive: true } }
);
executionSupervisorAssignmentSchema.index({ "assignedSupervisor.staffId": 1, status: 1, isActive: 1 });
executionSupervisorAssignmentSchema.index({ workOrderId: 1, "schedule.executionDateKey": 1, isActive: 1 });

const ExecutionSupervisorAssignment =
    mongoose.models["execution-supervisor-assignments"] ||
    mongoose.model("execution-supervisor-assignments", executionSupervisorAssignmentSchema);

export default ExecutionSupervisorAssignment;
