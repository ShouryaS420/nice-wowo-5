import mongoose from "mongoose";

const { Schema } = mongoose;

const workerCapacitySnapshotSchema = new Schema(
    {
        vendorUserId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            index: true,
        },

        stationKey: {
            type: String,
            trim: true,
            uppercase: true,
            default: "",
            index: true,
        },

        stationId: {
            type: Schema.Types.ObjectId,
            ref: "warkr-stations",
            default: null,
            index: true,
        },

        roomId: {
            type: Schema.Types.ObjectId,
            ref: "station-rooms",
            default: null,
        },

        bedId: {
            type: Schema.Types.ObjectId,
            ref: "station-beds",
            default: null,
        },

        bedAssigned: {
            type: Boolean,
            default: false,
            index: true,
        },

        tradeKey: {
            type: String,
            required: true,
            index: true,
        },

        roleKey: {
            type: String,
            required: true,
            index: true,
        },

        currentStatus: {
            type: String,
            enum: [
                "AVAILABLE",
                "ASSIGNED",
                "ON_SITE",
                "OFFLINE",
                "LEAVE",
            ],
            default: "AVAILABLE",
        },

        capacityScore: {
            type: Number,
            default: 100,
        },

        activeWorkOrders: {
            type: Number,
            default: 0,
        },

        nextAvailableDate: {
            type: Date,
            default: Date.now,
        },

        utilizationPercent: {
            type: Number,
            default: 0,
        },

        lastAttendanceDate: Date,

        isEligibleForAllocation: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    {
        timestamps: true,
    }
);

const WorkerCapacitySnapshot =
    mongoose.models["worker-capacity-snapshots"] ||
    mongoose.model(
        "worker-capacity-snapshots",
        workerCapacitySnapshotSchema
    );

export default WorkerCapacitySnapshot;