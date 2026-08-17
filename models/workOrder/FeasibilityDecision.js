import mongoose from "mongoose";

const { Schema } = mongoose;

const feasibilityDecisionSchema = new Schema(
    {
        supervisorTaskId: {
            type: Schema.Types.ObjectId,
            ref: "supervisor-tasks",
            required: true,
            unique: true,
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

        decision: {
            type: String,
            enum: [
                "READY_TO_PROCEED",
                "CLIENT_ACTION_REQUIRED",
                "REVISION_REQUIRED",
                "TECHNICAL_REVIEW_REQUIRED",
                "ON_HOLD",
                "ESCALATED_TO_ADMIN",
            ],
            required: true,
            index: true,
        },

        reason: { type: String, trim: true, default: "" },
        clientActionNote: { type: String, trim: true, default: "" },

        originalQuantity: { type: String, trim: true, default: "" },
        verifiedQuantity: { type: String, trim: true, default: "" },

        expectedStartReadiness: { type: String, trim: true, default: "" },
        supervisorNotes: { type: String, trim: true, default: "" },

        submittedAt: { type: Date, default: Date.now },

        status: {
            type: String,
            enum: ["SUBMITTED", "REVISED"],
            default: "SUBMITTED",
            index: true,
        },
    },
    { timestamps: true }
);

export default mongoose.model(
    "feasibility-decisions",
    feasibilityDecisionSchema
);