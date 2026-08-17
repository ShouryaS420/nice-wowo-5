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

const driverSnapshotSchema = new Schema(
    {
        staffId: { type: Schema.Types.ObjectId, ref: "Staff", default: null, index: true },
        name: { type: String, trim: true, default: "" },
        mobile: { type: String, trim: true, default: "" },
        role: { type: String, trim: true, default: "TRANSPORT_DRIVER" },
    },
    { _id: false }
);

const vehicleSnapshotSchema = new Schema(
    {
        vehicleId: { type: Schema.Types.ObjectId, ref: "transport-vehicles", default: null, index: true },
        vehicleNumber: { type: String, trim: true, uppercase: true, default: "" },
        vehicleType: { type: String, trim: true, default: "" },
        capacity: { type: Number, default: 0 },
        usableCapacity: { type: Number, default: 0 },
        seatingCapacity: { type: Number, default: 0 },
        overflowCapacity: { type: Number, default: 0 },
        overflowAllowed: { type: Boolean, default: false },
        capacityMode: {
            type: String,
            enum: ["UNKNOWN", "NORMAL", "FULL_SEAT", "OVERFLOW", "SPLIT_REQUIRED"],
            default: "UNKNOWN",
        },
        assignedWorkerCount: { type: Number, default: 0 },
        overflowWorkers: { type: Number, default: 0 },
        driverStaffId: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
        driverName: { type: String, trim: true, default: "" },
        driverMobile: { type: String, trim: true, default: "" },
        assignmentSource: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const routeWorkerSchema = new Schema(
    {
        workerJobId: { type: Schema.Types.ObjectId, ref: "worker-jobs", default: null, index: true },
        workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", default: null, index: true },
        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", default: null, index: true },
        dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", default: null, index: true },
        stopNo: { type: Number, default: 1, index: true },
        workerSnapshot: {
            fullName: { type: String, trim: true, default: "" },
            mobile: { type: String, trim: true, default: "" },
            role: { type: String, trim: true, default: "" },
            skillCategory: { type: String, trim: true, default: "" },
        },
        status: {
            type: String,
            enum: ["PENDING_BOARDING", "BOARDED_VEHICLE", "IN_TRANSIT", "DROPPED_AT_STOP", "MISSING", "CANCELLED"],
            default: "PENDING_BOARDING",
            index: true,
        },
    },
    { _id: false }
);

const routeStopSchema = new Schema(
    {
        stopNo: { type: Number, required: true, min: 1, index: true },
        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", default: null, index: true },
        poolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null, index: true },
        stationGroupId: { type: Schema.Types.ObjectId, ref: "execution-station-groups", default: null, index: true },
        dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", default: null, index: true },
        siteSnapshot: locationSnapshotSchema,
        workerCount: { type: Number, default: 0 },
        estimatedArrivalAt: { type: Date, default: null },
        estimatedDropAt: { type: Date, default: null },
        actualReachedAt: { type: Date, default: null },
        actualDroppedAt: { type: Date, default: null },
        workers: { type: [routeWorkerSchema], default: [] },
        status: {
            type: String,
            enum: ["PENDING", "NEXT_STOP", "REACHED", "DROPPED", "SKIPPED", "CANCELLED"],
            default: "PENDING",
            index: true,
        },
    },
    { _id: false }
);

const capacityDecisionSchema = new Schema(
    {
        assignedWorkerCount: { type: Number, default: 0 },
        usableCapacity: { type: Number, default: 0 },
        seatingCapacity: { type: Number, default: 0 },
        overflowCapacity: { type: Number, default: 0 },
        capacityMode: {
            type: String,
            enum: ["UNKNOWN", "NORMAL", "FULL_SEAT", "OVERFLOW", "SPLIT_REQUIRED"],
            default: "UNKNOWN",
            index: true,
        },
        overflowWorkers: { type: Number, default: 0 },
        splitReason: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const capacitySplitSchema = new Schema(
    {
        isSplit: { type: Boolean, default: false, index: true },
        splitGroupKey: { type: String, trim: true, default: "", index: true },
        splitSequence: { type: Number, default: 1 },
        splitCount: { type: Number, default: 1 },
        reason: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const transportRoutePlanSchema = new Schema(
    {
        executionPlanIds: { type: [Schema.Types.ObjectId], ref: "operation-execution-plans", default: [], index: true },
        workOrderIds: { type: [Schema.Types.ObjectId], ref: "work-orders", default: [], index: true },
        poolIds: { type: [Schema.Types.ObjectId], ref: "worker-pools", default: [], index: true },
        dispatchPlanIds: { type: [Schema.Types.ObjectId], ref: "execution-dispatch-plans", default: [], index: true },

        stationId: { type: Schema.Types.ObjectId, ref: "warkr-stations", default: null, index: true },
        stationKey: { type: String, trim: true, uppercase: true, default: "UNASSIGNED", index: true },
        stationName: { type: String, trim: true, default: "" },
        originSnapshot: locationSnapshotSchema,

        executionDateKey: { type: String, trim: true, default: "", index: true },
        batchKey: { type: String, trim: true, uppercase: true, default: "MORNING", index: true },
        routeCode: { type: String, trim: true, uppercase: true, required: true, index: true },
        routeType: {
            type: String,
            enum: ["MORNING_DROP", "EVENING_RETURN", "ADHOC"],
            default: "MORNING_DROP",
            index: true,
        },

        assignedVehicle: vehicleSnapshotSchema,
        assignedDriver: driverSnapshotSchema,
        capacityDecision: capacityDecisionSchema,
        capacitySplit: capacitySplitSchema,

        schedule: {
            targetReadyAt: { type: Date, default: null },
            targetPickupAt: { type: Date, default: null },
            targetLeaveAt: { type: Date, default: null },
            targetFirstDropAt: { type: Date, default: null },
            targetLastDropAt: { type: Date, default: null },
            estimatedReturnAt: { type: Date, default: null },
        },

        stops: { type: [routeStopSchema], default: [] },

        summary: {
            totalStops: { type: Number, default: 0 },
            totalWorkers: { type: Number, default: 0 },
            boardedCount: { type: Number, default: 0 },
            droppedCount: { type: Number, default: 0 },
            missingCount: { type: Number, default: 0 },
        },

        status: {
            type: String,
            enum: [
                "DRAFT",
                "PLANNED",
                "READY_FOR_BOARDING",
                "BOARDING_STARTED",
                "IN_TRANSIT",
                "PARTIAL_DROPPED",
                "COMPLETED",
                "ATTENTION_REQUIRED",
                "CANCELLED",
            ],
            default: "DRAFT",
            index: true,
        },

        meta: {
            source: { type: String, trim: true, default: "OPS14_ROUTE_PLAN" },
            batchingReason: { type: String, trim: true, default: "" },
            capacityNotes: { type: [String], default: [] },
            timelineNotes: { type: [String], default: [] },
            warnings: { type: [String], default: [] },
            lastCalculatedAt: { type: Date, default: null },
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

transportRoutePlanSchema.index(
    { routeCode: 1, executionDateKey: 1, isActive: 1 },
    { unique: true, partialFilterExpression: { isActive: true } }
);
transportRoutePlanSchema.index({ stationKey: 1, executionDateKey: 1, batchKey: 1, status: 1, isActive: 1 });
transportRoutePlanSchema.index({ "assignedVehicle.vehicleId": 1, status: 1, isActive: 1 });
transportRoutePlanSchema.index({ "assignedDriver.staffId": 1, status: 1, isActive: 1 });
transportRoutePlanSchema.index({ "capacityDecision.capacityMode": 1, "capacitySplit.isSplit": 1, isActive: 1 });

const TransportRoutePlan =
    mongoose.models["transport-route-plans"] ||
    mongoose.model("transport-route-plans", transportRoutePlanSchema);

export default TransportRoutePlan;
