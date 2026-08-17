import mongoose from "mongoose";
const { Schema } = mongoose;

const ShiftSchema = new Schema(
    {
        code: { type: String, enum: ["A", "C"], required: true },
        shiftType: {
            type: String,
            enum: ["SHIFT_07_19", "SHIFT_09_18", "SHIFT_10_18"],
            required: true,
        },
        startHHMM: { type: String, required: true },
        endHHMM: { type: String, required: true },
        lunchStartHHMM: { type: String, default: "13:00" },
        lunchEndHHMM: { type: String, default: "14:00" },
        multiplier: { type: Number, required: true },
        minFullDayMins: { type: Number, default: 0 },
        minHalfDayMins: { type: Number, default: 0 },
    },
    { _id: false }
);

const WageLevelSchema = new Schema(
    {
        L1: { type: Number, default: 0 },
        L2: { type: Number, default: 0 },
        L3: { type: Number, default: 0 },
        L4: { type: Number, default: 0 },
    },
    { _id: false }
);

const PayrollConfigSchema = new Schema(
    {
        key: { type: String, unique: true, required: true, default: "ACTIVE" },
        policyVersion: { type: String, default: "ATTENDANCE_POLICY_V2" },
        calculationVersion: { type: String, default: "WORKDAY_CALCULATION_V1" },

        attendancePolicy: {
            graceInEarlyMins: { type: Number, default: 60 },
            graceInLateMins: { type: Number, default: 60 },
            earlyCheckoutGraceMins: { type: Number, default: 10 },
            checkoutWindowMins: { type: Number, default: 150 },
            deductionMode: {
                type: String,
                enum: ["PROPORTIONAL_MINUTES", "SLAB", "NONE"],
                default: "PROPORTIONAL_MINUTES",
            },
            overtimeMode: {
                type: String,
                enum: ["APPROVAL_REQUIRED", "AUTO", "NONE"],
                default: "APPROVAL_REQUIRED",
            },
            requireAssignment: { type: Boolean, default: true },
            allowEmergencyCheckout: { type: Boolean, default: false },
        },

        // Kept for old dashboard/API compatibility. New code should read attendancePolicy.graceInLateMins.
        graceMinsLate: { type: Number, default: 60 },
        dailyComplianceBonusAmount: { type: Number, default: 50 },

        shifts: {
            A: {
                type: ShiftSchema,
                required: true,
                default: {
                    code: "A",
                    shiftType: "SHIFT_07_19",
                    startHHMM: "07:00",
                    endHHMM: "19:00",
                    lunchStartHHMM: "13:00",
                    lunchEndHHMM: "14:00",
                    multiplier: 1.5,
                    minFullDayMins: 660,
                    minHalfDayMins: 330,
                },
            },
            C: {
                type: ShiftSchema,
                required: true,
                default: {
                    code: "C",
                    shiftType: "SHIFT_09_18",
                    startHHMM: "09:00",
                    endHHMM: "18:00",
                    lunchStartHHMM: "13:00",
                    lunchEndHHMM: "14:00",
                    multiplier: 1,
                    minFullDayMins: 480,
                    minHalfDayMins: 240,
                },
            },
        },

        wageMatrix: {
            HELPER: { type: WageLevelSchema, required: true, default: () => ({}) },
            SEMISKILLED: { type: WageLevelSchema, required: true, default: () => ({}) },
            SKILLED: { type: WageLevelSchema, required: true, default: () => ({}) },
            EXPERT: { type: WageLevelSchema, required: true, default: () => ({}) },
        },

        attendanceStreakBonus: {
            HELPER: { type: Number, default: 0 },
            SEMISKILLED: { type: Number, default: 0 },
            SKILLED: { type: Number, default: 0 },
            EXPERT: { type: Number, default: 0 },
        },
        safetyBonus: {
            enabled: { type: Boolean, default: false },
            defaultAmount: { type: Number, default: 0 },
            requiresSupervisorVerification: { type: Boolean, default: true },
        },
        attendance30Bonus: {
            enabled: { type: Boolean, default: false },
            qualifyingDays: { type: Number, default: 30 },
            requiresSupervisorVerification: { type: Boolean, default: true },
            halfDayQualifies: { type: Boolean, default: false },
            cooldownDays: { type: Number, default: 30 },
            amountsBySkill: {
                HELPER: { type: Number, default: 0 },
                SEMISKILLED: { type: Number, default: 0 },
                SKILLED: { type: Number, default: 0 },
                EXPERT: { type: Number, default: 0 },
            },
        },

        updatedBy: { type: Schema.Types.ObjectId, ref: "admin-users", default: null },
    },
    { timestamps: true }
);

const PayrollConfig =
    mongoose.models.PayrollConfig || mongoose.model("PayrollConfig", PayrollConfigSchema);

export default PayrollConfig;
