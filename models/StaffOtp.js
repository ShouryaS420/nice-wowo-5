import mongoose from "mongoose";

const StaffOtpSchema = new mongoose.Schema(
    {
        mobile: {
            type: String,
            required: true,
            index: true,
        },

        otpHash: {
            type: String,
            required: true,
        },

        expiresAt: {
            type: Date,
            required: true,
        },

        consumedAt: Date,
    },
    { timestamps: true }
);

StaffOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("StaffOtp", StaffOtpSchema);