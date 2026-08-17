import mongoose from "mongoose";

const { Schema } = mongoose;

const pricingOptionRuleSchema = new Schema(
    {
        categoryId: {
            type: Schema.Types.ObjectId,
            ref: "work-categories",
            default: null,
            index: true,
        },

        workTypeId: {
            type: Schema.Types.ObjectId,
            ref: "work-types",
            default: null,
            index: true,
        },

        categoryKey: {
            type: String,
            required: true,
            trim: true,
            index: true,
        },

        categoryName: {
            type: String,
            trim: true,
            default: "",
        },

        workTypeKey: {
            type: String,
            trim: true,
            default: "",
            index: true,
        },

        workTypeName: {
            type: String,
            trim: true,
            default: "",
        },

        optionGroupKey: {
            type: String,
            required: true,
            trim: true,
            index: true,
        },

        optionGroupTitle: {
            type: String,
            trim: true,
            default: "",
        },

        optionValue: {
            type: String,
            required: true,
            trim: true,
            index: true,
        },

        optionLabel: {
            type: String,
            trim: true,
            default: "",
        },

        pricingType: {
            type: String,
            enum: [
                "RATE_PER_UNIT",
                "PACKAGE_RATE",
                "EXTRA_PERCENT",
                "FIXED_AMOUNT",
                "BATHROOM_TILING_COMBO",
            ],
            required: true,
            index: true,
        },

        unit: {
            type: String,
            enum: ["sqft", "rft", "point", "nos", "day", "job", "package"],
            default: "sqft",
        },

        amount: {
            type: Number,
            default: 0,
        },

        extraPercent: {
            type: Number,
            default: 0,
        },

        wallRate: {
            type: Number,
            default: 0,
        },

        floorFixedRate: {
            type: Number,
            default: 0,
        },

        floorIncludedArea: {
            type: Number,
            default: 0,
        },

        floorExtraRate: {
            type: Number,
            default: 0,
        },

        minCharge: {
            type: Number,
            default: 0,
        },

        priority: {
            type: Number,
            default: 100,
            index: true,
        },

        source: {
            type: String,
            enum: ["WORK_FLOW_CONFIG", "DASHBOARD"],
            default: "WORK_FLOW_CONFIG",
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    { timestamps: true }
);

pricingOptionRuleSchema.index(
    {
        categoryKey: 1,
        workTypeKey: 1,
        optionGroupKey: 1,
        optionValue: 1,
        pricingType: 1,
    },
    { unique: true }
);

export default mongoose.model("pricing-option-rules", pricingOptionRuleSchema);