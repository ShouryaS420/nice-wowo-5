import mongoose from "mongoose";

const { Schema } = mongoose;

const scanLocationSchema = new Schema(
    {
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        accuracyM: { type: Number, default: null },
        capturedAt: { type: Date, default: null },
    },
    { _id: false }
);

const targetLocationSchema = new Schema(
    {
        type: { type: String, enum: ["STATION", "SITE", "UNKNOWN"], default: "UNKNOWN" },
        refId: { type: Schema.Types.ObjectId, default: null, index: true },
        name: { type: String, trim: true, default: "" },
        address: { type: String, trim: true, default: "" },
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        radiusM: { type: Number, default: 100 },
    },
    { _id: false }
);

const workerScanTokenSchema = new Schema(
    {
        workerJobId: { type: Schema.Types.ObjectId, ref: "worker-jobs", required: true, index: true },
        workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", default: null, index: true },
        poolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null, index: true },

        stage: {
            type: String,
            enum: ["STATION_VERIFY", "BOARDING_VERIFY", "DROP_VERIFY", "SUPERVISOR_SITE_VERIFY"],
            required: true,
            index: true,
        },

        tokenHash: { type: String, required: true, unique: true, index: true },
        tokenPreview: { type: String, trim: true, default: "" },
        nonce: { type: String, trim: true, default: "" },

        status: {
            type: String,
            enum: ["ACTIVE", "USED", "EXPIRED", "REVOKED"],
            default: "ACTIVE",
            index: true,
        },

        expiresAt: { type: Date, required: true, index: true },
        usedAt: { type: Date, default: null },
        revokedAt: { type: Date, default: null },

        workerLocation: scanLocationSchema,
        targetLocation: targetLocationSchema,

        scanContext: {
            routePlanId: { type: Schema.Types.ObjectId, ref: "transport-route-plans", default: null, index: true },
            routeCode: { type: String, trim: true, uppercase: true, default: "" },
            routeStopNo: { type: Number, default: null, index: true },
            stopNo: { type: Number, default: null },
            batchKey: { type: String, trim: true, uppercase: true, default: "" },
            dispatchPlanId: { type: Schema.Types.ObjectId, ref: "execution-dispatch-plans", default: null, index: true },
            readinessTaskId: { type: Schema.Types.ObjectId, ref: "labour-readiness-tasks", default: null, index: true },
            transportTripId: { type: Schema.Types.ObjectId, ref: "transport-trips", default: null, index: true },
            routeCodeDisplay: { type: String, trim: true, default: "" },
            vehicleNumber: { type: String, trim: true, uppercase: true, default: "" },
            siteName: { type: String, trim: true, default: "" },
            stationName: { type: String, trim: true, default: "" },
        },

        issuedBy: {
            source: { type: String, enum: ["WORKER_APP"], default: "WORKER_APP" },
            deviceId: { type: String, trim: true, default: "" },
        },
    },
    { timestamps: true }
);

workerScanTokenSchema.index({ workerJobId: 1, stage: 1, status: 1, expiresAt: 1 });
workerScanTokenSchema.index({ workerId: 1, status: 1, expiresAt: 1 });
workerScanTokenSchema.index({ "scanContext.routePlanId": 1, "scanContext.routeStopNo": 1, status: 1 });

const WorkerScanToken =
    mongoose.models["worker-scan-tokens"] ||
    mongoose.model("worker-scan-tokens", workerScanTokenSchema);

export default WorkerScanToken;
