import mongoose from "mongoose";

const StaffShiftSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        shiftStartMin: {
            type: Number,
            required: true,
            min: 0,
            max: 1439,
        },

        shiftEndMin: {
            type: Number,
            required: true,
            min: 0,
            max: 1439,
        },

        checkInEarlyWindowMin: {
            type: Number,
            default: 120,
            min: 0,
        },

        checkInLateGraceMin: {
            type: Number,
            default: 40,
            min: 0,
        },

        checkOutLateWindowMin: {
            type: Number,
            default: 45,
            min: 0,
        },

        minFullDayMinutes: {
            type: Number,
            default: 480,
            min: 0,
        },

        minHalfDayMinutes: {
            type: Number,
            default: 240,
            min: 0,
        },

        weeklyOffDays: {
            type: [Number],
            default: [],
        },

        isNightShift: {
            type: Boolean,
            default: false,
        },

        isActive: {
            type: Boolean,
            default: true,
        },
    },
    { timestamps: true }
);

export default mongoose.model("StaffShift", StaffShiftSchema);