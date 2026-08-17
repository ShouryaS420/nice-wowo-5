import mongoose from "mongoose";

const { Schema } = mongoose;

const verificationPhotoSchema = new Schema(
    {
        supervisorTaskId: {
            type: Schema.Types.ObjectId,
            ref: "supervisor-tasks",
            required: true,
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

        photoType: {
            type: String,
            enum: [
                "SITE_FRONT",
                "WORK_AREA",
                "ACCESS_PATH",
                "SAFETY",
                "MATERIAL_PROOF",
                "OTHER",
            ],
            default: "OTHER",
            index: true,
        },

        typeLabel: {
            type: String,
            trim: true,
            default: "",
        },

        materialItemId: {
            type: String,
            trim: true,
            default: "",
            index: true,
        },

        materialItemTitle: {
            type: String,
            trim: true,
            default: "",
        },

        file: {
            url: { type: String, required: true },
            path: { type: String, trim: true, default: "" },
            filename: { type: String, trim: true, default: "" },
            mimetype: { type: String, trim: true, default: "" },
            size: { type: Number, default: 0 },
        },

        location: {
            latitude: { type: Number, default: null },
            longitude: { type: Number, default: null },
            accuracy: { type: Number, default: null },
        },

        capturedAt: {
            type: Date,
            default: Date.now,
            index: true,
        },

        uploadedAt: {
            type: Date,
            default: Date.now,
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },
    },
    { timestamps: true }
);

verificationPhotoSchema.index({
    supervisorTaskId: 1,
    photoType: 1,
    createdAt: -1,
});

export default mongoose.model("verification-photos", verificationPhotoSchema);