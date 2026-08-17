import mongoose from "mongoose";

const AdjustmentSchema = new mongoose.Schema({
    type: {
        type: String,
        enum: ["BONUS", "DEDUCTION"],
    },

    amount: Number,

    reason: String,

    createdAt: {
        type: Date,
        default: Date.now,
    },
});

const StaffPayrollMonthSchema = new mongoose.Schema(
    {
        staffId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Staff",
            required: true,
            index: true,
        },

        year: Number,
        month: Number,

        monthlySalary: Number,

        perDaySalary: Number,

        presentDays: {
            type: Number,
            default: 0,
        },

        halfDays: {
            type: Number,
            default: 0,
        },

        weekOffDays: {
            type: Number,
            default: 0,
        },

        holidays: {
            type: Number,
            default: 0,
        },

        lopDays: {
            type: Number,
            default: 0,
        },

        latePenaltyAmount: {
            type: Number,
            default: 0,
        },

        grossSalary: Number,

        adjustments: [AdjustmentSchema],

        adjustmentTotal: {
            type: Number,
            default: 0,
        },

        netPayable: Number,

        status: {
            type: String,
            enum: ["DRAFT", "FINALIZED"],
            default: "DRAFT",
        },
    },
    { timestamps: true }
);

export default mongoose.model("StaffPayrollMonth", StaffPayrollMonthSchema);