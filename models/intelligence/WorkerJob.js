import mongoose from "mongoose";

const { Schema } = mongoose;


const workerJobOpsMovementSchema = new Schema(
    {
        dispatchMode: {
            type: String,
            enum: ["", "WALKING", "TRANSPORT", "ATTENTION_REQUIRED"],
            default: "",
            index: true,
        },
        currentStage: {
            type: String,
            enum: [
                "",
                "READY_PENDING",
                "VERIFIED_AT_STATION",
                "BOARDING_PENDING",
                "BOARDED_VEHICLE",
                "BOARDING_COMPLETED",
                "LEFT_STATION",
                "IN_TRANSIT",
                "DROPPED_AT_SITE",
                "SITE_VERIFIED_BY_SUPERVISOR",
            ],
            default: "READY_PENDING",
            index: true,
        },
        stationId: { type: Schema.Types.ObjectId, ref: "warkr-stations", default: null, index: true },
        stationGroupId: { type: Schema.Types.ObjectId, ref: "execution-station-groups", default: null, index: true },
        dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", default: null, index: true },
        routePlanId: { type: Schema.Types.ObjectId, ref: "transport-route-plans", default: null, index: true },
        routeCode: { type: String, trim: true, default: "", index: true },
        routeStopNo: { type: Number, default: null, index: true },
        batchKey: { type: String, trim: true, default: "", index: true },
        assignedVehicle: { type: Schema.Types.Mixed, default: null },
        assignedDriver: { type: Schema.Types.Mixed, default: null },
        stationSnapshot: { type: Schema.Types.Mixed, default: null },
        routeSchedule: { type: Schema.Types.Mixed, default: null },
        readinessTaskId: { type: Schema.Types.ObjectId, ref: "labour-readiness-tasks", default: null, index: true },
        transportTripId: { type: Schema.Types.ObjectId, ref: "transport-trips", default: null, index: true },
        stationVerifiedAt: { type: Date, default: null },
        boardingVerifiedAt: { type: Date, default: null },
        labourLeftStationAt: { type: Date, default: null },
        inTransitAt: { type: Date, default: null },
        droppedAtSiteAt: { type: Date, default: null },
        supervisorSiteVerifiedAt: { type: Date, default: null },
        siteCheckInUnlockedAt: { type: Date, default: null },
        siteVerifiedBy: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
        lastScanStage: { type: String, trim: true, default: "" },
        lastScanEventId: { type: Schema.Types.ObjectId, ref: "worker-scan-events", default: null },
        morningReportId: { type: Schema.Types.ObjectId, ref: "supervisor-daily-reports", default: null },
        eveningReportId: { type: Schema.Types.ObjectId, ref: "supervisor-daily-reports", default: null },
        updatedAt: { type: Date, default: null },
    },
    { _id: false }
);

const workerJobUiSchema = new Schema(
    {
        canMarkReached: { type: Boolean, default: false },
        canCheckIn: { type: Boolean, default: false },
        nextStep: { type: Schema.Types.Mixed, default: null },
    },
    { _id: false }
);


const workerJobSchema = new Schema(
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

        allocationId: {
            type: Schema.Types.ObjectId,
            ref: "worker-allocations",
            required: true,
            unique: true,
            index: true,
        },

        participationId: {
            type: Schema.Types.ObjectId,
            ref: "worker-pool-participations",
            default: null,
            index: true,
        },

        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            index: true,
        },

        roleKey: {
            type: String,
            required: true,
            index: true,
        },

        roleName: {
            type: String,
            trim: true,
            default: "",
        },

        tradeKey: {
            type: String,
            default: "",
            index: true,
        },

        title: {
            type: String,
            default: "",
        },

        status: {
            type: String,
            enum: [
                "ASSIGNED",
                "ACCEPTED",
                "REACHED_SITE",
                "CHECKED_IN",
                "CHECKED_OUT",
                "DAY_COMPLETED",
                "WORK_STARTED",
                "WORK_COMPLETED",
                "REJECTED",
                "CANCELLED",
            ],
            default: "ASSIGNED",
            index: true,
        },

        crewRole: {
            type: String,
            enum: ["LEAD", "WORKER", "HELPER", "TRAINEE", "SUPPORT"],
            default: "WORKER",
            index: true,
        },

        packageId: {
            type: Schema.Types.ObjectId,
            ref: "work-packages",
            default: null,
            index: true,
        },

        packageType: {
            type: String,
            trim: true,
            default: "",
        },

        packageTitle: {
            type: String,
            trim: true,
            default: "",
        },

        siteSnapshot: {
            area: {
                type: String,
                trim: true,
                default: "",
            },

            city: {
                type: String,
                trim: true,
                default: "",
            },

            address: {
                type: String,
                trim: true,
                default: "",
            },

            latitude: {
                type: Number,
                default: null,
            },

            longitude: {
                type: Number,
                default: null,
            },
        },

        assignedSite: {
            name: { type: String, trim: true, default: "" },
            area: { type: String, trim: true, default: "" },
            city: { type: String, trim: true, default: "" },
            address: { type: String, trim: true, default: "" },
            latitude: { type: Number, default: null },
            longitude: { type: Number, default: null },
            radiusMeters: { type: Number, default: 100 },
        },

        assignedAttendanceLocation: {
            locationId: { type: Schema.Types.ObjectId, ref: "AttendanceLocation", default: null, index: true },
            name: { type: String, trim: true, default: "" },
            type: { type: String, trim: true, default: "SITE" },
            address: { type: String, trim: true, default: "" },
            lat: { type: Number, default: null },
            lng: { type: Number, default: null },
            radiusM: { type: Number, default: 100 },
        },



        opsMovement: {
            type: workerJobOpsMovementSchema,
            default: () => ({}),
        },

        ui: {
            type: workerJobUiSchema,
            default: () => ({}),
        },

        workWindow: {
            startAt: {
                type: Date,
                default: null,
                index: true,
            },

            endAt: {
                type: Date,
                default: null,
            },

            reportAt: {
                type: Date,
                default: null,
            },

            crewLockAt: {
                type: Date,
                default: null,
            },
        },

        siteReachedLocation: {
            latitude: Number,
            longitude: Number,
            accuracy: Number,
        },

        workStartedLocation: {
            latitude: Number,
            longitude: Number,
            accuracy: Number,
        },

        workCompletedLocation: {
            latitude: Number,
            longitude: Number,
            accuracy: Number,
        },

        assignedAt: {
            type: Date,
            default: Date.now,
        },

        acceptedAt: {
            type: Date,
            default: null,
        },

        reachedAt: {
            type: Date,
            default: null,
        },

        siteReachedAt: {
            type: Date,
            default: null,
        },

        checkInAt: {
            type: Date,
            default: null,
        },

        checkOutAt: {
            type: Date,
            default: null,
        },

        attendanceSessionId: {
            type: Schema.Types.ObjectId,
            ref: "AttendanceSession",
            default: null,
            index: true,
        },

        checkInSelfieUrl: { type: String, default: "" },
        checkOutSelfieUrl: { type: String, default: "" },

        startedAt: {
            type: Date,
            default: null,
        },

        completedAt: {
            type: Date,
            default: null,
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    {
        timestamps: true,
    }
);

workerJobSchema.index({
    workerId: 1,
    status: 1,
    "workWindow.startAt": 1,
});

workerJobSchema.index({
    workOrderId: 1,
    poolId: 1,
    status: 1,
});

workerJobSchema.index({
    "opsMovement.currentStage": 1,
    "opsMovement.dispatchMode": 1,
    isActive: 1,
});

workerJobSchema.index({
    "opsMovement.routePlanId": 1,
    "opsMovement.routeStopNo": 1,
    isActive: 1,
});

export default mongoose.models["worker-jobs"] ||
    mongoose.model("worker-jobs", workerJobSchema);