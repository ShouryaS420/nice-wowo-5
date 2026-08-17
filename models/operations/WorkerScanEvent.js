import mongoose from "mongoose";

const { Schema } = mongoose;

const locationSchema = new Schema(
    {
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        accuracyM: { type: Number, default: null },
        capturedAt: { type: Date, default: null },
    },
    { _id: false }
);

const workerScanEventSchema = new Schema(
    {
        workerJobId: { type: Schema.Types.ObjectId, ref: "worker-jobs", required: true, index: true },
        workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
        workOrderId: { type: Schema.Types.ObjectId, ref: "work-orders", default: null, index: true },
        poolId: { type: Schema.Types.ObjectId, ref: "worker-pools", default: null, index: true },
        tokenId: { type: Schema.Types.ObjectId, ref: "worker-scan-tokens", default: null, index: true },

        stage: {
            type: String,
            enum: ["STATION_VERIFY", "BOARDING_VERIFY", "DROP_VERIFY", "SUPERVISOR_SITE_VERIFY"],
            required: true,
            index: true,
        },

        scanner: {
            staffId: { type: Schema.Types.ObjectId, ref: "staff", default: null, index: true },
            role: { type: String, trim: true, default: "" },
            name: { type: String, trim: true, default: "" },
        },

        scannerLocation: locationSchema,
        workerLocation: locationSchema,
        targetLocation: {
            type: { type: String, default: "UNKNOWN" },
            refId: { type: Schema.Types.ObjectId, default: null },
            name: { type: String, trim: true, default: "" },
            address: { type: String, trim: true, default: "" },
            latitude: { type: Number, default: null },
            longitude: { type: Number, default: null },
            radiusM: { type: Number, default: 100 },
        },

        distances: {
            scannerToWorkerM: { type: Number, default: null },
            scannerToTargetM: { type: Number, default: null },
            workerToTargetM: { type: Number, default: null },
        },

        status: { type: String, enum: ["ACCEPTED", "REJECTED"], required: true, index: true },
        reason: { type: String, trim: true, default: "" },
        metadata: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
);

workerScanEventSchema.index({ workerJobId: 1, stage: 1, status: 1, createdAt: -1 });
workerScanEventSchema.index({ "scanner.staffId": 1, createdAt: -1 });

const WorkerScanEvent =
    mongoose.models["worker-scan-events"] ||
    mongoose.model("worker-scan-events", workerScanEventSchema);

export default WorkerScanEvent;
