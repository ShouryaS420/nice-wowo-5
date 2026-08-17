import mongoose from "mongoose";

const { Schema } = mongoose;

const capacityZoneSchema = new Schema(
    {
        zoneKey: {
            type: String,
            unique: true,
            index: true,
        },

        zoneName: String,

        totalWorkers: Number,

        availableWorkers: Number,

        assignedWorkers: Number,

        utilizationPercent: Number,

        futureBookedWorkers: Number,

        overloadPercent: Number,
    },
    {
        timestamps: true,
    }
);

const CapacityZone =
    mongoose.models["capacity-zones"] ||
    mongoose.model(
        "capacity-zones",
        capacityZoneSchema
    );

export default CapacityZone;