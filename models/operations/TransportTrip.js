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

const opsMemberSnapshotSchema = new Schema(
    {
        staffId: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
        name: { type: String, trim: true, default: "" },
        mobile: { type: String, trim: true, default: "" },
        role: { type: String, trim: true, default: "" },
        isPrimary: { type: Boolean, default: false },
    },
    { _id: false }
);

const vehicleSnapshotSchema = new Schema(
    {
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

const routeStopSchema = new Schema(
    {
        stopNo: { type: Number, default: 1, min: 1, index: true },
        dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", default: null, index: true },
        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", default: null, index: true },
        siteSnapshot: locationSnapshotSchema,
        workerCount: { type: Number, default: 0 },
        estimatedDropAt: { type: Date, default: null },
        actualReachedAt: { type: Date, default: null },
        actualDroppedAt: { type: Date, default: null },
        supervisorVerifiedAt: { type: Date, default: null },
        status: {
            type: String,
            enum: ["PENDING", "NEXT_STOP", "REACHED", "DROPPED", "SKIPPED", "CANCELLED"],
            default: "PENDING",
            index: true,
        },
    },
    { _id: false }
);

const transportTripWorkerSchema = new Schema(
    {
        workerJobId: { type: Schema.Types.ObjectId, ref: "worker-jobs", required: true, index: true },
        workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
        workerSnapshot: {
            fullName: { type: String, trim: true, default: "" },
            mobile: { type: String, trim: true, default: "" },
            role: { type: String, trim: true, default: "" },
            skillCategory: { type: String, trim: true, default: "" },
        },
        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", default: null, index: true },
        dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", default: null, index: true },
        routePlanId: { type: Schema.Types.ObjectId, ref: "transport-route-plans", default: null, index: true },
        stopNo: { type: Number, default: 1, min: 1, index: true },
        roleKey: { type: String, trim: true, default: "" },
        roleName: { type: String, trim: true, default: "" },
        tradeKey: { type: String, trim: true, default: "" },
        roomCode: { type: String, trim: true, default: "" },
        bedCode: { type: String, trim: true, default: "" },
        status: {
            type: String,
            enum: [
                "PENDING_BOARDING",
                "BOARDED_VEHICLE",
                "IN_TRANSIT",
                "DROPPED_AT_SITE",
                "CANCELLED",
                "MISSING",
            ],
            default: "PENDING_BOARDING",
            index: true,
        },
        boardedAt: { type: Date, default: null },
        droppedAt: { type: Date, default: null },
        siteVerifiedAt: { type: Date, default: null },
        siteVerifiedBy: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
        boardingScanEventId: { type: Schema.Types.ObjectId, ref: "worker-scan-events", default: null },
        dropScanEventId: { type: Schema.Types.ObjectId, ref: "worker-scan-events", default: null },
        siteScanEventId: { type: Schema.Types.ObjectId, ref: "worker-scan-events", default: null },
        lastScanEventId: { type: Schema.Types.ObjectId, ref: "worker-scan-events", default: null },
        note: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const transportTripSchema = new Schema(
    {
        executionPlanId: { type: Schema.Types.ObjectId, ref: "operation-execution-plans", default: null, index: true },
        routePlanId: { type: Schema.Types.ObjectId, ref: "transport-route-plans", default: null, index: true },
        routeCode: { type: String, trim: true, uppercase: true, default: "", index: true },
        routeType: { type: String, enum: ["SINGLE_SITE", "MULTI_SITE"], default: "SINGLE_SITE", index: true },
        isRouteTrip: { type: Boolean, default: false, index: true },
        stationGroupId: { type: Schema.Types.ObjectId, ref: "execution-station-groups", required: true, index: true },
        dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", required: true, index: true },
        readinessTaskId: { type: Schema.Types.ObjectId, ref: "labour-readiness-tasks", required: true, index: true },
        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", required: true, index: true },
        poolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null, index: true },
        stationId: { type: Schema.Types.ObjectId, ref: "warkr-stations", default: null, index: true },
        stationKey: { type: String, trim: true, uppercase: true, default: "UNASSIGNED", index: true },
        stationName: { type: String, trim: true, default: "Unassigned station" },

        stationSnapshot: locationSnapshotSchema,
        siteSnapshot: locationSnapshotSchema,
        assignedStationManager: opsMemberSnapshotSchema,
        assignedLabourIncharge: opsMemberSnapshotSchema,
        assignedDriver: opsMemberSnapshotSchema,
        assignedVehicle: vehicleSnapshotSchema,

        schedule: {
            shiftStartAt: { type: Date, default: null },
            shiftEndAt: { type: Date, default: null },
            targetReadyAt: { type: Date, default: null },
            targetPickupAt: { type: Date, default: null },
            targetDropAt: { type: Date, default: null },
            targetArrivalAt: { type: Date, default: null },
        },

        workers: { type: [transportTripWorkerSchema], default: [] },
        stops: { type: [routeStopSchema], default: [] },

        summary: {
            totalWorkers: { type: Number, default: 0 },
            pendingBoardingCount: { type: Number, default: 0 },
            boardedCount: { type: Number, default: 0 },
            inTransitCount: { type: Number, default: 0 },
            droppedCount: { type: Number, default: 0 },
            missingCount: { type: Number, default: 0 },
        },

        status: {
            type: String,
            enum: [
                "PENDING_VEHICLE",
                "BOARDING_PENDING",
                "DRIVER_REACHED_STATION",
                "PARTIAL_BOARDED",
                "READY_TO_START",
                "IN_TRANSIT",
                "PARTIAL_DROPPED",
                "DROPPED_AT_SITE",
                "DRIVER_RETURNED_STATION",
                "ATTENTION_REQUIRED",
                "CANCELLED",
            ],
            default: "BOARDING_PENDING",
            index: true,
        },

        driverReachedStationAt: { type: Date, default: null },
        pickupStartedAt: { type: Date, default: null },
        tripStartedAt: { type: Date, default: null },
        droppedAt: { type: Date, default: null },
        driverReturnedAt: { type: Date, default: null },

        meta: {
            source: { type: String, trim: true, default: "OPS8_TRANSPORT_DISPATCH" },
            warnings: { type: [String], default: [] },
            lastCalculatedAt: { type: Date, default: null },
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

transportTripSchema.index(
    { workOrderId: 1, poolId: 1, stationGroupId: 1, dispatchPlanId: 1, readinessTaskId: 1, isActive: 1 },
    { unique: true, partialFilterExpression: { isActive: true } }
);
transportTripSchema.index({ stationId: 1, status: 1, isActive: 1 });
transportTripSchema.index({ "assignedDriver.staffId": 1, status: 1, isActive: 1 });
transportTripSchema.index({ routePlanId: 1, routeType: 1, status: 1, isActive: 1 });
transportTripSchema.index({ routePlanId: 1, isRouteTrip: 1, isActive: 1 });
transportTripSchema.index({ routeCode: 1, isRouteTrip: 1, isActive: 1 });
transportTripSchema.index({ "workers.stopNo": 1, "workers.dispatchPlanId": 1, isActive: 1 });

const TransportTrip =
    mongoose.models["transport-trips"] ||
    mongoose.model("transport-trips", transportTripSchema);

export default TransportTrip;
