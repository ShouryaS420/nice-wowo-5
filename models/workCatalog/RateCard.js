import mongoose from "mongoose";

const { Schema } = mongoose;

const rateCardSchema = new Schema(
    {
        categoryId: {
            type: Schema.Types.ObjectId,
            ref: "work-categories",
            required: true,
            index: true,
        },

        workTypeId: {
            type: Schema.Types.ObjectId,
            ref: "work-types",
            default: null,
            index: true,
        },

        serviceMode: {
            type: String,
            enum: ["LABOUR_ONLY", "MATERIAL_AND_LABOUR"],
            default: "LABOUR_ONLY",
            index: true,
        },

        unit: {
            type: String,
            enum: ["sqft", "rft", "point", "nos", "day", "job"],
            default: "sqft",
        },

        baseRate: { type: Number, required: true, min: 0 },
        minCharge: { type: Number, default: 0 },

        platformFee: { type: Number, default: 10 },
        gstPercent: { type: Number, default: 18 },

        urgencyRules: {
            normalPercent: { type: Number, default: 0 },
            urgentPercent: { type: Number, default: 10 },
            emergencyPercent: { type: Number, default: 20 },
        },

        surgeRules: {
            enabled: { type: Boolean, default: true },
            maxPercent: { type: Number, default: 25 },
        },

        effectiveFrom: { type: Date, default: Date.now },
        effectiveTo: { type: Date, default: null },

        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

rateCardSchema.index({
    categoryId: 1,
    workTypeId: 1,
    serviceMode: 1,
    isActive: 1,
});

export default mongoose.model("work-rate-cards", rateCardSchema);