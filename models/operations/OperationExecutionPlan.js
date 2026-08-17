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

const slotSnapshotSchema = new Schema(
    {
        dateKey: { type: String, trim: true, default: "" },
        cityKey: { type: String, trim: true, default: "" },
        stationKey: { type: String, trim: true, default: "" },
        slotKey: { type: String, trim: true, default: "START_DATE" },
        startTime: { type: String, trim: true, default: "" },
        endTime: { type: String, trim: true, default: "" },
        display: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const operationExecutionPlanSchema = new Schema(
    {
        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            unique: true,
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
            ref: "clients",
            default: null,
            index: true,
        },

        payment: {
            remainingPaymentStatus: { type: String, trim: true, default: "" },
            remainingPaymentId: { type: String, trim: true, default: "" },
            remainingPaidAt: { type: Date, default: null },
        },

        selectedSlot: slotSnapshotSchema,
        siteSnapshot: locationSnapshotSchema,

        status: {
            type: String,
            enum: [
                "PAYMENT_COMPLETED",
                "WAITING_FOR_WORKER_POOL",
                "WAITING_FOR_CREW_LOCK",
                "STATION_GROUPING_PENDING",
                "STATION_GROUPS_READY",
                "DISPATCH_PLANNING_PENDING",
                "DISPATCH_PLANS_READY",
                "LABOUR_READINESS_PENDING",
                "LABOUR_READINESS_READY",
                "ATTENTION_REQUIRED",
                "CANCELLED",
            ],
            default: "PAYMENT_COMPLETED",
            index: true,
        },

        executionLockedAt: { type: Date, default: null },
        crewLockedAt: { type: Date, default: null },
        stationGroupedAt: { type: Date, default: null },
        lastAttemptAt: { type: Date, default: null },
        nextRetryAt: { type: Date, default: null },
        retryCount: { type: Number, default: 0 },

        stationGrouping: {
            groupCount: { type: Number, default: 0 },
            totalWorkers: { type: Number, default: 0 },
            missingStationAssignment: { type: Number, default: 0 },
            warnings: { type: [String], default: [] },
        },

        dispatchPlanning: {
            planCount: { type: Number, default: 0 },
            walkingCount: { type: Number, default: 0 },
            transportCount: { type: Number, default: 0 },
            attentionRequiredCount: { type: Number, default: 0 },
            warnings: { type: [String], default: [] },
            plannedAt: { type: Date, default: null },
            // OPS-14C route batching summary. Dispatch plans remain site-level demand;
            // route plans club compatible transport demand into multi-stop vehicle routes.
            routePlanCount: { type: Number, default: 0 },
            routeAttentionRequiredCount: { type: Number, default: 0 },
            routeOverflowCount: { type: Number, default: 0 },
            routeFullSeatCount: { type: Number, default: 0 },
            routeSplitCount: { type: Number, default: 0 },
            routeUniqueVehicleCount: { type: Number, default: 0 },
            routeReusedVehicleRouteCount: { type: Number, default: 0 },
            routeWarnings: { type: [String], default: [] },
            routeCapacityNotes: { type: [String], default: [] },
            routeTimelineNotes: { type: [String], default: [] },
            routePlannedAt: { type: Date, default: null },
        },



        executionSupervisor: {
            assignmentId: { type: Schema.Types.ObjectId, ref: "execution-supervisor-assignments", default: null },
            staffId: { type: Schema.Types.ObjectId, ref: "Staff", default: null, index: true },
            name: { type: String, trim: true, default: "" },
            mobile: { type: String, trim: true, default: "" },
            role: { type: String, trim: true, default: "" },
            assignmentSource: { type: String, trim: true, default: "" },
            assignedAt: { type: Date, default: null },
            status: { type: String, trim: true, default: "" },
        },

        labourReadiness: {
            taskCount: { type: Number, default: 0 },
            walkingCount: { type: Number, default: 0 },
            transportCount: { type: Number, default: 0 },
            attentionRequiredCount: { type: Number, default: 0 },
            totalWorkers: { type: Number, default: 0 },
            warnings: { type: [String], default: [] },
            plannedAt: { type: Date, default: null },
        },

        meta: {
            source: { type: String, trim: true, default: "OPS3_REMAINING_PAYMENT_TRIGGER" },
            lastError: { type: String, trim: true, default: "" },
            createdByEvent: { type: String, trim: true, default: "" },
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

operationExecutionPlanSchema.index({ status: 1, nextRetryAt: 1 });
operationExecutionPlanSchema.index({ poolId: 1, isActive: 1 });
operationExecutionPlanSchema.index({ "executionSupervisor.staffId": 1, status: 1, isActive: 1 });

const OperationExecutionPlan =
    mongoose.models["operation-execution-plans"] ||
    mongoose.model("operation-execution-plans", operationExecutionPlanSchema);

export default OperationExecutionPlan;
