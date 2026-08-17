import mongoose from "mongoose";

const { Schema } = mongoose;

const workerStationAssignmentSchema = new Schema(
    {
        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            index: true,
        },

        stationId: {
            type: Schema.Types.ObjectId,
            ref: "warkr-stations",
            required: true,
            index: true,
        },

        roomId: {
            type: Schema.Types.ObjectId,
            ref: "station-rooms",
            required: true,
            index: true,
        },

        bedId: {
            type: Schema.Types.ObjectId,
            ref: "station-beds",
            required: true,
            index: true,
        },

        storageUnitId: {
            type: Schema.Types.ObjectId,
            ref: "station-storage-units",
            required: true,
            index: true,
        },

        stationKey: {
            type: String,
            required: true,
            uppercase: true,
            index: true,
        },

        roomCode: {
            type: String,
            required: true,
            uppercase: true,
            index: true,
        },

        bedCode: {
            type: String,
            required: true,
            uppercase: true,
        },

        storageCode: {
            type: String,
            required: true,
            uppercase: true,
        },

        assignedAt: {
            type: Date,
            default: Date.now,
        },

        releasedAt: {
            type: Date,
            default: null,
        },

        status: {
            type: String,
            enum: ["ACTIVE", "RELEASED", "TRANSFERRED", "CANCELLED"],
            default: "ACTIVE",
            index: true,
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

workerStationAssignmentSchema.index(
    { workerId: 1, isActive: 1 },
    {
        unique: true,
        partialFilterExpression: { isActive: true },
    }
);

workerStationAssignmentSchema.index(
    { bedId: 1, isActive: 1 },
    {
        unique: true,
        partialFilterExpression: { isActive: true },
    }
);

workerStationAssignmentSchema.index(
    { storageUnitId: 1, isActive: 1 },
    {
        unique: true,
        partialFilterExpression: { isActive: true },
    }
);

const WorkerStationAssignment =
    mongoose.models["worker-station-assignments"] ||
    mongoose.model("worker-station-assignments", workerStationAssignmentSchema);

export default WorkerStationAssignment;