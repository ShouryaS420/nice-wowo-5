import mongoose from "mongoose";
const { Schema } = mongoose;

const NotificationLogSchema = new Schema(
    {
        vendorId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            index: true,
        },

        type: {
            type: String,
            required: true,
            index: true,
        },

        dateKey: {
            type: String,
            required: true,
            index: true,
        },

        lastSentAt: {
            type: Date,
            default: Date.now,
        },

        count: {
            type: Number,
            default: 1,
        },
        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
);

NotificationLogSchema.index({ vendorId: 1, type: 1, dateKey: 1 }, { unique: true });

export default mongoose.model("NotificationLog", NotificationLogSchema);