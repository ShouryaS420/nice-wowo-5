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

const vehicleSnapshotSchema = new Schema(
    {
        // OPS-13 compatibility: old station-level vehicles used only vehicleId/capacity.
        // OPS-14 fleet master: vehicleId can now point to transport-vehicles and capacity fields
        // tell the route optimizer whether the assignment is NORMAL / FULL_SEAT / OVERFLOW.
        vehicleId: { type: Schema.Types.ObjectId, ref: "transport-vehicles", default: null },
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

const executionDispatchPlanSchema = new Schema(
    {
        executionPlanId: {
            type: Schema.Types.ObjectId,
            ref: "operation-execution-plans",
            default: null,
            index: true,
        },
        stationGroupId: {
            type: Schema.Types.ObjectId,
            ref: "execution-station-groups",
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
        stationId: {
            type: Schema.Types.ObjectId,
            ref: "warkr-stations",
            default: null,
            index: true,
        },
        stationKey: { type: String, trim: true, uppercase: true, default: "UNASSIGNED", index: true },
        stationName: { type: String, trim: true, default: "Unassigned station" },

        stationSnapshot: locationSnapshotSchema,
        siteSnapshot: locationSnapshotSchema,

        workerCount: { type: Number, default: 0 },

        dispatchMode: {
            type: String,
            enum: ["WALKING", "TRANSPORT", "ATTENTION_REQUIRED"],
            default: "ATTENTION_REQUIRED",
            index: true,
        },
        transportRequired: { type: Boolean, default: false, index: true },

        distance: {
            straightLineMeters: { type: Number, default: null },
            estimatedRouteMeters: { type: Number, default: null },
            method: { type: String, trim: true, default: "HAVERSINE_PHASE_1" },
        },

        travelEstimate: {
            estimatedMinutes: { type: Number, default: null },
            walkingMinutes: { type: Number, default: null },
            transportMinutes: { type: Number, default: null },
            bufferMinutes: { type: Number, default: 15 },
            boardingBufferMinutes: { type: Number, default: 10 },
        },

        schedule: {
            shiftStartAt: { type: Date, default: null },
            shiftEndAt: { type: Date, default: null },
            targetArrivalAt: { type: Date, default: null },
            targetReadyAt: { type: Date, default: null },
            targetLeaveAt: { type: Date, default: null },
            targetPickupAt: { type: Date, default: null },
            targetDropAt: { type: Date, default: null },
        },

        assignedVehicle: vehicleSnapshotSchema,

        // OPS-14 route batching fields. A dispatch plan remains site-level demand,
        // but it can now be attached to a multi-stop transport route plan.
        routePlanId: { type: Schema.Types.ObjectId, ref: "transport-route-plans", default: null, index: true },
        routeCode: { type: String, trim: true, uppercase: true, default: "", index: true },
        routeStopNo: { type: Number, default: null, index: true },
        batchKey: { type: String, trim: true, uppercase: true, default: "MORNING", index: true },
        routeAssignment: {
            status: {
                type: String,
                enum: ["UNASSIGNED", "ROUTE_PLANNED", "ROUTE_LOCKED", "ROUTE_CANCELLED"],
                default: "UNASSIGNED",
                index: true,
            },
            assignedAt: { type: Date, default: null },
            assignedBy: { type: String, trim: true, default: "" },
        },

        status: {
            type: String,
            enum: [
                "DRAFT",
                "WALKING_READY",
                "TRANSPORT_REQUIRED",
                "TRANSPORT_READY",
                "ATTENTION_REQUIRED",
                "CANCELLED",
            ],
            default: "DRAFT",
            index: true,
        },

        meta: {
            source: { type: String, trim: true, default: "OPS4_DISPATCH_PLAN" },
            decisionReason: { type: String, trim: true, default: "" },
            warnings: { type: [String], default: [] },
            lastCalculatedAt: { type: Date, default: null },
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

executionDispatchPlanSchema.index(
    { workOrderId: 1, poolId: 1, stationGroupId: 1, isActive: 1 },
    { unique: true, partialFilterExpression: { isActive: true } }
);
executionDispatchPlanSchema.index({ dispatchMode: 1, status: 1 });
executionDispatchPlanSchema.index({ routePlanId: 1, routeStopNo: 1, isActive: 1 });
executionDispatchPlanSchema.index({ stationKey: 1, batchKey: 1, dispatchMode: 1, status: 1, isActive: 1 });

const ExecutionDispatchPlan =
    mongoose.models["execution-dispatch-plans"] ||
    mongoose.model("execution-dispatch-plans", executionDispatchPlanSchema);

export default ExecutionDispatchPlan;
