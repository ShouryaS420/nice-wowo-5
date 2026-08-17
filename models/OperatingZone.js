import mongoose from "mongoose";

const { Schema } = mongoose;

const operatingZoneSchema = new Schema(
    {
        city: {
            type: String,
            trim: true,
            required: true,
            default: "Pune",
            index: true,
        },

        name: {
            type: String,
            trim: true,
            required: true,
        },

        code: {
            type: String,
            trim: true,
            uppercase: true,
            required: true,
            unique: true,
            index: true,
        },

        description: {
            type: String,
            trim: true,
            default: "",
        },

        areaTags: {
            type: [String],
            default: [],
        },

        polygon: {
            type: {
                type: String,
                enum: ["Polygon"],
                default: "Polygon",
                required: true,
            },
            coordinates: {
                type: [[[Number]]], // [[[lng, lat], [lng, lat]]]
                required: true,
            },
        },

        center: {
            latitude: { type: Number, default: null },
            longitude: { type: Number, default: null },
        },

        areaSqKm: {
            type: Number,
            default: 0,
        },

        priority: {
            type: Number,
            default: 1,
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },

        meta: {
            createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
            updatedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
        },
    },
    { timestamps: true }
);

operatingZoneSchema.index({ polygon: "2dsphere" });
operatingZoneSchema.index({ city: 1, isActive: 1 });
operatingZoneSchema.index({ code: 1, isActive: 1 });

export default mongoose.model("operating-zones", operatingZoneSchema);