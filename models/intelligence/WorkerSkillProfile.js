import mongoose from "mongoose";

const { Schema } = mongoose;

const tradeSkillSchema = new Schema(
    {
        tradeKey: { type: String, trim: true, required: true, index: true },
        tradeName: { type: String, trim: true, default: "" },

        skillLevel: {
            type: Number,
            min: 1,
            max: 10,
            default: 5,
        },

        experienceMonths: { type: Number, default: 0 },

        isPrimary: { type: Boolean, default: false },
        isVerified: { type: Boolean, default: false },

        skillConfidence: {
            type: String,
            enum: ["UNKNOWN", "LOW", "MEDIUM", "HIGH"],
            default: "UNKNOWN",
            index: true,
        },

        source: {
            type: String,
            enum: ["ONBOARDING", "EXPERIENCE_PROFILE", "ADMIN", "SUPERVISOR", "SYSTEM"],
            default: "ONBOARDING",
        },
    },
    { _id: false }
);

const workerSkillProfileSchema = new Schema(
    {
        workerId: {
            type: Schema.Types.ObjectId,
            ref: "vendor-users",
            required: true,
            unique: true,
            index: true,
        },

        primaryTrade: {
            tradeKey: { type: String, trim: true, default: "" },
            tradeName: { type: String, trim: true, default: "" },
        },

        trades: {
            type: [tradeSkillSchema],
            default: [],
        },

        skillCategory: {
            type: String,
            enum: ["HELPER", "SEMISKILLED", "SKILLED", "MASTER"],
            default: "HELPER",
            index: true,
        },

        skillScore: {
            type: Number,
            min: 0,
            max: 100,
            default: 40,
            index: true,
        },

        skillConfidence: {
            type: String,
            enum: ["UNKNOWN", "LOW", "MEDIUM", "HIGH"],
            default: "UNKNOWN",
            index: true,
        },

        externalExperienceSnapshot: {
            claimedTrade: { type: String, trim: true, uppercase: true, default: "" },
            claimedExperienceYears: { type: Number, default: 0 },
            previousRole: { type: String, trim: true, default: "" },
            skillBand: {
                type: String,
                enum: ["UNKNOWN", "HELPER", "SEMI_SKILLED", "SKILLED", "SENIOR", "MASTER"],
                default: "UNKNOWN",
            },
            skillConfidence: {
                type: String,
                enum: ["UNKNOWN", "LOW", "MEDIUM", "HIGH"],
                default: "UNKNOWN",
            },
            experienceScreenScore: { type: Number, min: 0, max: 100, default: 0 },
            screeningStatus: {
                type: String,
                enum: ["NOT_STARTED", "DECLARED", "SCREENED", "FIELD_TRIAL", "VERIFIED", "REJECTED"],
                default: "NOT_STARTED",
            },
            syncedAt: { type: Date, default: null },
        },

        verificationStatus: {
            type: String,
            enum: ["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"],
            default: "UNVERIFIED",
            index: true,
        },

        lastSyncedFromVendorAt: { type: Date, default: null },
        isActive: { type: Boolean, default: true, index: true },
    },
    { timestamps: true }
);

workerSkillProfileSchema.index({ "primaryTrade.tradeKey": 1, skillScore: -1 });
workerSkillProfileSchema.index({ skillCategory: 1, verificationStatus: 1 });
workerSkillProfileSchema.index({
    "externalExperienceSnapshot.claimedTrade": 1,
    "externalExperienceSnapshot.experienceScreenScore": -1,
});

export default mongoose.model(
    "worker-skill-profiles",
    workerSkillProfileSchema
);