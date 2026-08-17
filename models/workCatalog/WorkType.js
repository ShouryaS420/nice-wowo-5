import mongoose from "mongoose";

const { Schema } = mongoose;

const optionSchema = new Schema(
    {
        label: { type: String, required: true, trim: true },
        value: { type: String, required: true, trim: true },
        description: { type: String, trim: true, default: "" },
        rateMultiplier: { type: Number, default: 1 },
        extraRate: { type: Number, default: 0 },
        isDefault: { type: Boolean, default: false },
        displayOrder: { type: Number, default: 0 },
        isActive: { type: Boolean, default: true },
        readinessQuestionCodes: [{ type: String, trim: true, uppercase: true }],
        workerRoleEffects: [
            {
                roleKey: { type: String, trim: true, uppercase: true, required: true },
                roleName: { type: String, trim: true, required: true },
                tradeKey: { type: String, trim: true, uppercase: true, default: "" },
                operation: { type: String, enum: ["ADD", "SET", "REMOVE"], default: "ADD" },
                minimumSkillLevel: { type: String, trim: true, uppercase: true, default: "" },
                referenceDailyRate: { type: Number, default: 0, min: 0 },
                hajariRate: { type: Number, default: 0, min: 0 },
                countRule: {
                    type: { type: String, enum: ["FIXED", "PER_AREA", "PER_QUANTITY", "PER_DAY", "MULTIPLIER"], default: "FIXED" },
                    value: { type: Number, default: 1 },
                    divisor: { type: Number, default: 400 },
                    multiplier: { type: Number, default: 1 },
                    minimum: { type: Number, default: 1 },
                    maximum: { type: Number, default: 0 },
                },
            },
        ],
    },
    { _id: false }
);

const optionGroupSchema = new Schema(
    {
        key: { type: String, required: true, trim: true },
        title: { type: String, required: true, trim: true },
        helperText: { type: String, trim: true, default: "" },
        required: { type: Boolean, default: true },
        selectionType: {
            type: String,
            enum: ["single", "multiple"],
            default: "single",
        },
        options: [optionSchema],
        displayOrder: { type: Number, default: 0 },
        isActive: { type: Boolean, default: true },
    },
    { _id: false }
);

const measurementFieldOptionSchema = new Schema(
    {
        label: { type: String, trim: true, default: "" },
        value: { type: String, trim: true, default: "" },
        extraPercent: { type: Number, default: 0 },
        extraRate: { type: Number, default: 0 },
        displayOrder: { type: Number, default: 0 },
        isActive: { type: Boolean, default: true },
    },
    { _id: false }
);

const measurementFieldSchema = new Schema(
    {
        key: { type: String, required: true, trim: true },
        label: { type: String, required: true, trim: true },
        unit: { type: String, trim: true, default: "" },
        suffix: { type: String, trim: true, default: "" },

        inputType: {
            type: String,
            enum: ["number", "text", "select", "dropdown", "radio"],
            default: "number",
        },

        placeholder: { type: String, trim: true, default: "" },
        required: { type: Boolean, default: true },
        min: { type: Number, default: 0 },
        max: { type: Number, default: null },

        options: [measurementFieldOptionSchema],

        displayOrder: { type: Number, default: 0 },
    },
    { _id: false }
);

const workTypeSchema = new Schema(
    {
        categoryId: {
            type: Schema.Types.ObjectId,
            ref: "work-categories",
            required: true,
            index: true,
        },

        title: { type: String, required: true, trim: true },
        slug: { type: String, required: true, lowercase: true, trim: true },

        shortDescription: { type: String, trim: true, default: "" },
        description: { type: String, trim: true, default: "" },

        unit: {
            type: String,
            enum: ["sqft", "rft", "point", "nos", "day", "job"],
            default: "sqft",
        },

        serviceModes: {
            labourOnly: { type: Boolean, default: true },
            materialAndLabour: { type: Boolean, default: false },
        },

        measurementFields: [measurementFieldSchema],
        optionGroups: [optionGroupSchema],
        readinessQuestionCodes: [{ type: String, trim: true, uppercase: true }],

        inclusions: [{ type: String, trim: true }],
        exclusions: [{ type: String, trim: true }],
        bookingSteps: [{ type: String, trim: true }],
        faqs: [
            {
                question: { type: String, trim: true },
                answer: { type: String, trim: true },
            },
        ],

        displayOrder: { type: Number, default: 0 },
        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

workTypeSchema.index({ categoryId: 1, slug: 1 }, { unique: true });
workTypeSchema.index({ categoryId: 1, isActive: 1, displayOrder: 1 });

export default mongoose.model("work-types", workTypeSchema);