import mongoose from "mongoose";

const { Schema } = mongoose;

const stationStorageUnitSchema = new Schema(
    {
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
            default: null,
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

        storageCode: {
            type: String,
            required: true,
            uppercase: true,
            index: true,
        },

        displayLabel: {
            type: String,
            trim: true,
            default: "",
        },

        assignedWorkerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            default: null,
            index: true,
        },

        status: {
            type: String,
            enum: ["AVAILABLE", "OCCUPIED", "RESERVED", "MAINTENANCE", "INACTIVE"],
            default: "AVAILABLE",
            index: true,
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

stationStorageUnitSchema.index(
    { roomId: 1, storageCode: 1 },
    { unique: true }
);

const StationStorageUnit =
    mongoose.models["station-storage-units"] ||
    mongoose.model("station-storage-units", stationStorageUnitSchema);

export default StationStorageUnit;