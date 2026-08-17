import mongoose from "mongoose";

const { Schema } = mongoose;

const stationBedSchema = new Schema(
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
            trim: true,
            uppercase: true,
            index: true,
        },

        bunkNo: { type: Number, required: true },
        bedLevel: {
            type: String,
            enum: ["LOWER", "UPPER"],
            required: true,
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

stationBedSchema.index(
    { roomId: 1, bedCode: 1 },
    { unique: true }
);

const StationBed =
    mongoose.models["station-beds"] ||
    mongoose.model("station-beds", stationBedSchema);

export default StationBed;