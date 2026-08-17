import mongoose from "mongoose";

const { Schema } = mongoose;

const locationSchema = new Schema(
    {
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        accuracy: { type: Number, default: null },
        capturedAt: { type: Date, default: null },
    },
    { _id: false }
);

const supervisorVerificationSchema = new Schema(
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
            ref: "vendor-users",
            required: true,
            index: true,
        },

        reached: {
            isReached: { type: Boolean, default: false },
            reachedAt: { type: Date, default: null },

            supervisorLocation: locationSchema,
            siteLocation: locationSchema,

            distanceMeters: { type: Number, default: null },
            allowedRadiusMeters: { type: Number, default: 150 },

            verificationStatus: {
                type: String,
                enum: ["PENDING", "PASSED", "FAILED"],
                default: "PENDING",
            },

            failureReason: { type: String, trim: true, default: "" },
        },

        status: {
            type: String,
            enum: [
                "STARTED",
                "REACHED_VERIFIED",
                "PHOTO_PENDING",
                "MATERIAL_PENDING",
                "DECISION_PENDING",
                "WORKER_PLAN_PENDING",
                "COMPLETED",
            ],
            default: "STARTED",
            index: true,
        },
    },
    { timestamps: true }
);

export default mongoose.model(
    "supervisor-verifications",
    supervisorVerificationSchema
);