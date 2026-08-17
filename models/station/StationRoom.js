import mongoose from "mongoose";

const { Schema } = mongoose;

const stationRoomSchema = new Schema(
    {
        stationId: {
            type: Schema.Types.ObjectId,
            ref: "warkr-stations",
            required: true,
            index: true,
        },

        stationKey: {
            type: String,
            required: true,
            uppercase: true,
            index: true,
        },

        roomNo: {
            type: Number,
            required: true,
            index: true,
        },

        roomCode: {
            type: String,
            required: true,
            trim: true,
            uppercase: true,
            index: true,
        },

        roomName: {
            type: String,
            trim: true,
            default: "",
        },

        floorNo: { type: Number, default: 1 },

        totalBunks: { type: Number, default: 3 },
        totalBeds: { type: Number, default: 6 },
        occupiedBeds: { type: Number, default: 0 },
        availableBeds: { type: Number, default: 6 },

        layoutType: {
            type: String,
            enum: ["BUNK_3X2", "CUSTOM"],
            default: "BUNK_3X2",
        },

        status: {
            type: String,
            enum: ["ACTIVE", "INACTIVE", "MAINTENANCE"],
            default: "ACTIVE",
            index: true,
        },

        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

stationRoomSchema.index(
    { stationId: 1, roomNo: 1 },
    { unique: true }
);

const StationRoom =
    mongoose.models["station-rooms"] ||
    mongoose.model("station-rooms", stationRoomSchema);

export default StationRoom;