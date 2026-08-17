import mongoose from "mongoose";

const { Schema } = mongoose;

const checklistItemSchema = new Schema(
    {
        itemKey: { type: String, required: true, trim: true },
        title: { type: String, required: true, trim: true },
        sub: { type: String, trim: true, default: "" },
        requiredHint: { type: String, trim: true, default: "" },

        answerType: {
            type: String,
            enum: ["YES_NO", "YES_NO_PARTIAL", "TEXT", "NUMBER", "PHOTO_ONLY"],
            default: "YES_NO_PARTIAL",
        },

        options: {
            type: [
                {
                    label: { type: String, trim: true, required: true },
                    value: { type: String, trim: true, required: true },
                    isBlocking: { type: Boolean, default: false },
                },
            ],
            default: [
                { label: "Available", value: "AVAILABLE", isBlocking: false },
                { label: "Partial", value: "PARTIAL", isBlocking: false },
                { label: "Missing", value: "MISSING", isBlocking: true },
            ],
        },

        proofRequired: { type: Boolean, default: false },
        displayOrder: { type: Number, default: 0 },
        isActive: { type: Boolean, default: true },
    },
    { _id: false }
);

const materialChecklistTemplateSchema = new Schema(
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

        title: { type: String, trim: true, default: "Material Readiness Checklist" },
        items: [checklistItemSchema],

        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

materialChecklistTemplateSchema.index({
    categoryId: 1,
    workTypeId: 1,
    isActive: 1,
});

export default mongoose.model(
    "material-checklist-templates",
    materialChecklistTemplateSchema
);