import mongoose from "mongoose";

const { Schema } = mongoose;

const supervisorAvailabilityRuleSchema = new Schema(
    {
        supervisorId: {
            type: Schema.Types.ObjectId,
            ref: "staff-users",
            required: true,
            unique: true,
            index: true,
        },

        isActive: {
            type: Boolean,
            default: true,
            index: true,
        },

        workingDays: {
            type: [Number],
            default: [1, 2, 3, 4, 5, 6],
        },

        workingHours: {
            start: { type: String, default: "09:00" },
            end: { type: String, default: "18:00" },
        },

        slotDurationMinutes: {
            type: Number,
            default: 120,
        },

        bufferMinutes: {
            type: Number,
            default: 30,
        },

        maxTasksPerDay: {
            type: Number,
            default: 4,
        },

        maxTasksPerSlot: {
            type: Number,
            default: 1,
        },

        maxTravelRadiusKm: {
            type: Number,
            default: 20,
        },

        serviceCategoryIds: [
            {
                type: Schema.Types.ObjectId,
                ref: "work-categories",
            },
        ],

        blockedDates: [
            {
                date: { type: String, required: true },
                reason: { type: String, trim: true, default: "" },
            },
        ],

        leaveRanges: [
            {
                from: { type: String, required: true },
                to: { type: String, required: true },
                reason: { type: String, trim: true, default: "" },
            },
        ],

        baseLocation: {
            latitude: { type: Number, default: null },
            longitude: { type: Number, default: null },
            address: { type: String, trim: true, default: "" },
        },

        priority: {
            type: Number,
            default: 0,
        },
    },
    { timestamps: true }
);

export default mongoose.model(
    "supervisor-availability-rules",
    supervisorAvailabilityRuleSchema
);