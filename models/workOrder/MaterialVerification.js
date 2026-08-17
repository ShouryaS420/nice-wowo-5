import mongoose from "mongoose";

const { Schema } = mongoose;

const materialCheckItemSchema = new Schema(
    {
        itemKey: { type: String, required: true, trim: true },
        title: { type: String, required: true, trim: true },
        sub: { type: String, trim: true, default: "" },
        requiredHint: { type: String, trim: true, default: "" },
        proofRequired: { type: Boolean, default: false },

        status: {
            type: String,
            enum: ["PENDING", "AVAILABLE", "PARTIAL", "MISSING", "NOT_REQUIRED"],
            default: "PENDING",
            index: true,
        },

        availableQty: { type: String, trim: true, default: "" },
        requiredQty: { type: String, trim: true, default: "" },
        shortageQty: { type: String, trim: true, default: "" },
        remarks: { type: String, trim: true, default: "" },

        photoIds: [
            {
                type: Schema.Types.ObjectId,
                ref: "verification-photos",
            },
        ],
    },
    { _id: false }
);

const materialSummarySchema = new Schema(
    {
        total: { type: Number, default: 0 },
        checked: { type: Number, default: 0 },
        available: { type: Number, default: 0 },
        partial: { type: Number, default: 0 },
        missing: { type: Number, default: 0 },
        notRequired: { type: Number, default: 0 },
        pending: { type: Number, default: 0 },
        hasIssue: { type: Boolean, default: false },
        isComplete: { type: Boolean, default: false },
    },
    { _id: false }
);

const materialVerificationSchema = new Schema(
    {
        supervisorTaskId: {
            type: Schema.Types.ObjectId,
            ref: "supervisor-tasks",
            required: true,
            unique: true,
            index: true,
        },

        clientId: {
            type: Schema.Types.ObjectId,
            ref: "client-users",
            default: null,
            index: true,
        },

        categoryId: {
            type: Schema.Types.ObjectId,
            ref: "work-categories",
            default: null,
        },

        workTypeId: {
            type: Schema.Types.ObjectId,
            ref: "work-types",
            default: null,
        },

        missingItems: {
            type: [materialCheckItemSchema],
            default: [],
        },

        notes: {
            type: String,
            trim: true,
            default: "",
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },

        workOrderId: {
            type: Schema.Types.ObjectId,
            ref: "work-orders",
            required: true,
            index: true,
        },

        supervisorId: {
            type: Schema.Types.ObjectId,
            ref: "staff-users",
            required: true,
            index: true,
        },

        items: [materialCheckItemSchema],

        summary: materialSummarySchema,

        submittedAt: { type: Date, default: null },

        status: {
            type: String,
            enum: ["DRAFT", "SUBMITTED"],
            default: "DRAFT",
            index: true,
        },
    },
    { timestamps: true }
);

export default mongoose.model(
    "material-verifications",
    materialVerificationSchema
);