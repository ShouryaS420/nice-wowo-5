// backend/models/VendorDeviceToken.js
import mongoose from "mongoose";
const { Schema } = mongoose;

const VendorDeviceTokenSchema = new Schema(
    {
        vendorId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },

        token: { type: String, required: true, index: true },
        tokenType: { type: String, default: "fcm" }, // fcm | apns | expo (keep flexible)
        platform: { type: String, enum: ["android", "ios", "web", "unknown"], default: "unknown" },

        appVersion: { type: String, default: "" },

        enabled: { type: Boolean, default: true },
        lastSeenAt: { type: Date, default: Date.now },

        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true }
);

// One token should not be duplicated
VendorDeviceTokenSchema.index({ vendorId: 1, token: 1 }, { unique: true });

export default mongoose.model("VendorDeviceToken", VendorDeviceTokenSchema);