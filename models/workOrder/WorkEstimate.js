import mongoose from "mongoose";

const { Schema } = mongoose;

const selectedOptionSchema = new Schema(
    {
        groupKey: { type: String, trim: true, default: "" },
        groupTitle: { type: String, trim: true, default: "" },
        optionLabel: { type: String, trim: true, default: "" },
        optionValue: { type: String, trim: true, default: "" },
        rateMultiplier: { type: Number, default: 1 },
        extraRate: { type: Number, default: 0 },
    },
    { _id: false }
);

const measurementSchema = new Schema(
    {
        key: { type: String, trim: true, default: "" },
        label: { type: String, trim: true, default: "" },
        value: { type: Schema.Types.Mixed, default: "" },
        unit: { type: String, trim: true, default: "" },
    },
    { _id: false }
);

const pricingBreakupSchema = new Schema(
    {
        unit: { type: String, trim: true, default: "sqft" },
        quantity: { type: Number, default: 0 },
        baseRate: { type: Number, default: 0 },

        baseAmount: { type: Number, default: 0 },
        optionExtraAmount: { type: Number, default: 0 },

        urgencyType: {
            type: String,
            enum: ["NORMAL", "URGENT", "EMERGENCY"],
            default: "NORMAL",
        },
        urgencyPercent: { type: Number, default: 0 },
        urgencyAmount: { type: Number, default: 0 },

        surgePercent: { type: Number, default: 0 },
        surgeAmount: { type: Number, default: 0 },

        subtotalBeforeFees: { type: Number, default: 0 },
        platformFee: { type: Number, default: 10 },

        gstPercent: { type: Number, default: 18 },
        gstAmount: { type: Number, default: 0 },

        totalPayable: { type: Number, default: 0 },
        minChargeApplied: { type: Boolean, default: false },
    },
    { _id: false }
);

const workEstimateSchema = new Schema(
    {
        clientId: {
            type: Schema.Types.ObjectId,
            ref: "client-users",
            required: true,
            index: true,
        },

        categoryId: {
            type: Schema.Types.ObjectId,
            ref: "work-categories",
            required: true,
            index: true,
        },

        workTypeId: {
            type: Schema.Types.ObjectId,
            ref: "work-types",
            required: true,
            index: true,
        },

        rateCardId: {
            type: Schema.Types.ObjectId,
            ref: "work-rate-cards",
            default: null,
            index: true,
        },

        serviceMode: {
            type: String,
            enum: ["LABOUR_ONLY", "MATERIAL_AND_LABOUR"],
            default: "LABOUR_ONLY",
            index: true,
        },

        urgencyType: {
            type: String,
            enum: ["NORMAL", "URGENT", "EMERGENCY"],
            default: "NORMAL",
        },

        categorySnapshot: {
            name: { type: String, trim: true, default: "" },
            slug: { type: String, trim: true, default: "" },
        },

        workTypeSnapshot: {
            title: { type: String, trim: true, default: "" },
            slug: { type: String, trim: true, default: "" },
            unit: { type: String, trim: true, default: "" },
        },

        measurements: [measurementSchema],
        selectedOptions: [selectedOptionSchema],

        pricing: pricingBreakupSchema,

        executionPlan: {
            type: Schema.Types.Mixed,
            default: null,
        },

        validUntil: {
            type: Date,
            required: true,
            index: true,
        },

        status: {
            type: String,
            enum: ["DRAFT", "ACTIVE", "EXPIRED", "CONVERTED", "CANCELLED"],
            default: "ACTIVE",
            index: true,
        },
    },
    { timestamps: true }
);

workEstimateSchema.index({ clientId: 1, status: 1, createdAt: -1 });

export default mongoose.model("work-estimates", workEstimateSchema);