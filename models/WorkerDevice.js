import mongoose from "mongoose";

const workerDeviceSchema = new mongoose.Schema(
    {
        workerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "VendorUsers",
            required: true,
            index: true,
        },

        token: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            index: true,
        },

        platform: {
            type: String,
            enum: ["android", "ios"],
            default: "android",
            required: true,
        },

        deviceId: {
            type: String,
            trim: true,
            default: null,
        },

        preferredLanguage: {
            type: String,
            enum: ["en", "hi", "mr"],
            default: "en",
            index: true,
        },

        appVersion: {
            type: String,
            trim: true,
            default: null,
        },

        manufacturer: {
            type: String,
            trim: true,
            default: null,
        },

        model: {
            type: String,
            trim: true,
            default: null,
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },

        lastRegisteredAt: {
            type: Date,
            default: Date.now,
        },

        lastSeenAt: {
            type: Date,
            default: Date.now,
        },

        lastPushAcceptedAt: {
            type: Date,
            default: null,
        },

        lastPushMessageId: {
            type: String,
            default: null,
            trim: true,
        },

        lastPushErrorAt: {
            type: Date,
            default: null,
        },

        lastPushErrorCode: {
            type: String,
            default: null,
            trim: true,
        },

        disabledAt: {
            type: Date,
            default: null,
        },

        disabledReason: {
            type: String,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

workerDeviceSchema.index({
    workerId: 1,
    isActive: 1,
});

export default mongoose.model(
    "WorkerDevice",
    workerDeviceSchema
);