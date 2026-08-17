import mongoose from "mongoose";

const { Schema } = mongoose;

const tradeCapacitySchema = new Schema(
    {
        tradeKey: {
            type: String,
            required: true,
        },

        totalWorkers: {
            type: Number,
            default: 0,
        },

        availableWorkers: {
            type: Number,
            default: 0,
        },

        bookedWorkers: {
            type: Number,
            default: 0,
        },

        utilizationPercent: {
            type: Number,
            default: 0,
        },
    },
    { _id: false }
);

const slotCapacitySnapshotSchema = new Schema(
    {
        cityKey: {
            type: String,
            required: true,
            index: true,
        },

        dateKey: {
            type: String,
            required: true,
            index: true,
        },

        tradeCapacities: {
            type: [tradeCapacitySchema],
            default: [],
        },

        totalWorkers: Number,

        totalAvailableWorkers: Number,

        totalBookedWorkers: Number,

        utilizationPercent: Number,

        isSlotOpen: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    {
        timestamps: true,
    }
);

slotCapacitySnapshotSchema.index(
    {
        cityKey: 1,
        dateKey: 1,
    },
    {
        unique: true,
    }
);

export default mongoose.models["slot-capacity-snapshots"] ||
    mongoose.model(
        "slot-capacity-snapshots",
        slotCapacitySnapshotSchema
    );