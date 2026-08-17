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

const groupedWorkerSchema = new Schema(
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
        workerJobStatus: { type: String, trim: true, default: "" },

        stationAssignmentId: {
            type: Schema.Types.ObjectId,
            ref: "worker-station-assignments",
            default: null,
        },
        roomId: { type: Schema.Types.ObjectId, ref: "station-rooms", default: null },
        roomCode: { type: String, trim: true, default: "" },
        bedId: { type: Schema.Types.ObjectId, ref: "station-beds", default: null },
        bedCode: { type: String, trim: true, default: "" },
        storageUnitId: {
            type: Schema.Types.ObjectId,
            ref: "station-storage-units",
            default: null,
        },
        storageCode: { type: String, trim: true, default: "" },

        stationDispatchStatus: {
            type: String,
            enum: [
                "GROUPED",
                "READY_PENDING",
                "READY_AT_STATION",
                "VERIFIED_AT_STATION",
                "MISSING",
                "LATE",
                "LEFT_STATION",
                "SITE_VERIFIED_BY_SUPERVISOR",
            ],
            default: "GROUPED",
        },
    },
    { _id: false }
);

const executionStationGroupSchema = new Schema(
    {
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

        assignedStationManager: assignedOpsMemberSchema,
        assignedLabourIncharge: assignedOpsMemberSchema,

        executionDate: { type: Date, default: null, index: true },
        shiftStartAt: { type: Date, default: null },
        shiftEndAt: { type: Date, default: null },
        targetReportAt: { type: Date, default: null },

        groupedWorkers: { type: [groupedWorkerSchema], default: [] },

        summary: {
            totalWorkers: { type: Number, default: 0 },
            assignedStationWorkers: { type: Number, default: 0 },
            missingStationAssignment: { type: Number, default: 0 },
            roleCounts: { type: Schema.Types.Mixed, default: {} },
        },

        dispatchPlan: {
            dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", default: null },
            mode: { type: String, trim: true, default: "" },
            distanceMeters: { type: Number, default: null },
            estimatedTravelMinutes: { type: Number, default: null },
            targetLeaveAt: { type: Date, default: null },
            targetPickupAt: { type: Date, default: null },
            targetArrivalAt: { type: Date, default: null },
        },

        status: {
            type: String,
            enum: [
                "GROUPED",
                "READY_FOR_DISPATCH_PLAN",
                "DISPATCH_PLAN_READY",
                "STATION_ASSIGNMENT_INCOMPLETE",
                "ATTENTION_REQUIRED",
                "CANCELLED",
            ],
            default: "GROUPED",
            index: true,
        },

        meta: {
            source: { type: String, trim: true, default: "OPS2_STATION_GROUPING" },
            lastGroupedAt: { type: Date, default: null },
            warnings: { type: [String], default: [] },
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

executionStationGroupSchema.index(
    { workOrderId: 1, poolId: 1, stationKey: 1, isActive: 1 },
    { unique: true, partialFilterExpression: { isActive: true } }
);

const ExecutionStationGroup =
    mongoose.models["execution-station-groups"] ||
    mongoose.model("execution-station-groups", executionStationGroupSchema);

export default ExecutionStationGroup;
