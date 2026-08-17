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

const assignedOpsMemberSchema = new Schema(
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
        capacityMode: {
            type: String,
            enum: ["UNKNOWN", "NORMAL", "FULL_SEAT", "OVERFLOW", "SPLIT_REQUIRED"],
            default: "UNKNOWN",
        },
        driverStaffId: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
        driverName: { type: String, trim: true, default: "" },
        driverMobile: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const readinessWorkerSchema = new Schema(
    {
        workerJobId: { type: Schema.Types.ObjectId, ref: "worker-jobs", required: true },
        workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true },
        participationId: { type: Schema.Types.ObjectId, ref: "worker-pool-participations", default: null },

        workerSnapshot: {
            fullName: { type: String, trim: true, default: "" },
            mobile: { type: String, trim: true, default: "" },
            role: { type: String, trim: true, default: "" },
            skillCategory: { type: String, trim: true, default: "" },
        },

        roleKey: { type: String, trim: true, default: "" },
        roleName: { type: String, trim: true, default: "" },
        tradeKey: { type: String, trim: true, default: "" },
        crewRole: { type: String, trim: true, default: "WORKER" },

        roomId: { type: Schema.Types.ObjectId, ref: "station-rooms", default: null },
        roomCode: { type: String, trim: true, default: "" },
        bedId: { type: Schema.Types.ObjectId, ref: "station-beds", default: null },
        bedCode: { type: String, trim: true, default: "" },
        storageUnitId: { type: Schema.Types.ObjectId, ref: "station-storage-units", default: null },
        storageCode: { type: String, trim: true, default: "" },

        status: {
            type: String,
            enum: [
                "PENDING",
                "READY_AT_STATION",
                "LATE",
                "MISSING",
                "VERIFIED_AT_STATION",
                "BOARDING_PENDING",
                "BOARDED_VEHICLE",
                "IN_TRANSIT",
                "DROPPED_AT_SITE",
                "SITE_VERIFIED_BY_SUPERVISOR",
                "DRIVER_RETURNED_STATION",
                "LEFT_STATION",
                "CANCELLED",
            ],
            default: "PENDING",
            index: true,
        },

        note: { type: String, trim: true, default: "" },
        readyAt: { type: Date, default: null },
        lateAt: { type: Date, default: null },
        missingAt: { type: Date, default: null },
        verifiedAt: { type: Date, default: null },
        boardingVerifiedAt: { type: Date, default: null },
        leftStationAt: { type: Date, default: null },
        droppedAt: { type: Date, default: null },
        siteVerifiedAt: { type: Date, default: null },
        lastUpdatedBy: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
    },
    { _id: false }
);

const labourReadinessTaskSchema = new Schema(
    {
        executionPlanId: { type: Schema.Types.ObjectId, ref: "operation-execution-plans", default: null, index: true },
        routePlanId: { type: Schema.Types.ObjectId, ref: "transport-route-plans", default: null, index: true },
        routeCode: { type: String, trim: true, uppercase: true, default: "", index: true },
        routeStopNo: { type: Number, default: null, index: true },
        batchKey: { type: String, trim: true, uppercase: true, default: "MORNING", index: true },
        stationGroupId: { type: Schema.Types.ObjectId, ref: "execution-station-groups", required: true, index: true },
        dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", required: true, index: true },

        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", required: true, index: true },
        poolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null, index: true },
        stationId: { type: Schema.Types.ObjectId, ref: "warkr-stations", default: null, index: true },
        stationKey: { type: String, trim: true, uppercase: true, default: "UNASSIGNED", index: true },
        stationName: { type: String, trim: true, default: "Unassigned station" },

        assignedStationManager: assignedOpsMemberSchema,
        assignedLabourIncharge: assignedOpsMemberSchema,
        assignedVehicle: vehicleSnapshotSchema,

        stationSnapshot: locationSnapshotSchema,
        siteSnapshot: locationSnapshotSchema,

        dispatchMode: {
            type: String,
            enum: ["WALKING", "TRANSPORT", "ATTENTION_REQUIRED"],
            default: "ATTENTION_REQUIRED",
            index: true,
        },
        transportRequired: { type: Boolean, default: false },

        schedule: {
            shiftStartAt: { type: Date, default: null },
            shiftEndAt: { type: Date, default: null },
            targetReadyAt: { type: Date, default: null },
            targetLeaveAt: { type: Date, default: null },
            targetPickupAt: { type: Date, default: null },
            targetArrivalAt: { type: Date, default: null },
        },

        workers: { type: [readinessWorkerSchema], default: [] },

        summary: {
            totalWorkers: { type: Number, default: 0 },
            pendingCount: { type: Number, default: 0 },
            readyCount: { type: Number, default: 0 },
            verifiedCount: { type: Number, default: 0 },
            lateCount: { type: Number, default: 0 },
            missingCount: { type: Number, default: 0 },
            leftStationCount: { type: Number, default: 0 },
            boardedCount: { type: Number, default: 0 },
            inTransitCount: { type: Number, default: 0 },
            droppedCount: { type: Number, default: 0 },
        },

        status: {
            type: String,
            enum: [
                "PENDING",
                "IN_PROGRESS",
                "PARTIAL_READY",
                "READY_TO_LEAVE",
                "MISSING_WORKERS",
                "DISPATCH_STARTED",
                "BOARDING_STARTED",
                "IN_TRANSIT",
                "DROPPED_AT_SITE",
                "SITE_VERIFIED_BY_SUPERVISOR",
                "DRIVER_RETURNED_STATION",
                "ATTENTION_REQUIRED",
                "CANCELLED",
            ],
            default: "PENDING",
            index: true,
        },

        startedAt: { type: Date, default: null },
        readyMarkedAt: { type: Date, default: null },
        dispatchStartedAt: { type: Date, default: null },

        meta: {
            source: { type: String, trim: true, default: "OPS5_LABOUR_READINESS" },
            warnings: { type: [String], default: [] },
            lastCalculatedAt: { type: Date, default: null },
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

labourReadinessTaskSchema.index(
    { workOrderId: 1, poolId: 1, stationGroupId: 1, dispatchPlanId: 1, isActive: 1 },
    { unique: true, partialFilterExpression: { isActive: true } }
);
labourReadinessTaskSchema.index({ stationId: 1, status: 1, isActive: 1 });
labourReadinessTaskSchema.index({ "assignedLabourIncharge.staffId": 1, status: 1, isActive: 1 });
labourReadinessTaskSchema.index({ routePlanId: 1, routeStopNo: 1, isActive: 1 });
labourReadinessTaskSchema.index({ stationKey: 1, batchKey: 1, dispatchMode: 1, status: 1, isActive: 1 });

const LabourReadinessTask =
    mongoose.models["labour-readiness-tasks"] ||
    mongoose.model("labour-readiness-tasks", labourReadinessTaskSchema);

export default LabourReadinessTask;
