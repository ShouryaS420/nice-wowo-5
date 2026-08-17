import mongoose from "mongoose";

const { Schema } = mongoose;

const workerBaseLocationSchema = new Schema(
    {
        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            unique: true,
            index: true,
        },

        city: { type: String, trim: true, default: "Pune", index: true },
        area: { type: String, trim: true, default: "", index: true },
        address: { type: String, trim: true, default: "" },
        pincode: { type: String, trim: true, default: "" },

        geo: {
            type: {
                type: String,
                enum: ["Point"],
                default: "Point",
            },
            coordinates: {
                type: [Number],
                default: [73.8567, 18.5204],
            },
        },

        preferredWorkRadiusKm: { type: Number, default: 15 },

        serviceAreas: {
            type: [String],
            default: [],
            index: true,
        },

        isVerified: { type: Boolean, default: false },
        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

workerBaseLocationSchema.index({ geo: "2dsphere" });
workerBaseLocationSchema.index({ city: 1, area: 1, isActive: 1 });

export default mongoose.model(
    "worker-base-locations",
    workerBaseLocationSchema
);