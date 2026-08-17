// backend/models/WorkerWorkDay.js
import mongoose from "mongoose";
const { Schema } = mongoose;

const WorkerWorkDaySchema = new Schema(
  {
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },

    dateKey: { type: String, required: true, index: true }, // YYYY-MM-DD

    // ✅ Legacy shift codes kept for compatibility ("A" | "C")
    // Service maps SHIFT_07_19 -> "A" and SHIFT_09_18/legacy SHIFT_10_18 -> "C"
    expectedShift: { type: String, enum: ["A", "C"], required: true },

    actualOutcome: {
      type: String,
      enum: ["A_FULL", "A_HALF", "A_ABSENT", "C_FULL", "C_HALF", "C_ABSENT", "SUBSHIFT", "ABSENT"],
      required: true,
    },

    onTime: { type: Boolean, default: true },
    attendanceContext: { type: String, enum: ["NORMAL", "JOB"], default: "NORMAL", index: true },
    policyVersion: { type: String, default: "ATTENDANCE_POLICY_V1" },
    calculationVersion: { type: String, default: "WORKDAY_CALCULATION_V1" },

    dayWage: { type: Number, default: 0 },
    dayBonus: { type: Number, default: 0 },
    OT: { type: Number, default: 0 },
    dayTotal: { type: Number, default: 0 },

    // ✅ Added (so your payment debugging + UI can be solid)
    shiftType: { type: String, enum: ["SHIFT_07_19", "SHIFT_09_18", "SHIFT_10_18", ""], default: "" },
    minutesWorked: { type: Number, default: 0 },

    checkInAt: { type: Date },
    checkOutAt: { type: Date },
    sourceSessionId: { type: Schema.Types.ObjectId, ref: "AttendanceSession" },

    locationId: { type: Schema.Types.ObjectId, ref: "AttendanceLocation" },
    executionJobId: { type: Schema.Types.ObjectId, ref: "execution-jobs", default: null, index: true },
    executionJobAssignmentId: { type: Schema.Types.ObjectId, ref: "execution-job-assignments", default: null },
    paymentType: { type: String, enum: ["TARGET_BASED", "HAJARI_BASED", ""], default: "" },
    attendanceCalculation: {
      requiredWorkMins: { type: Number, default: 0 },
      workedMins: { type: Number, default: 0 },
      lateCheckInMins: { type: Number, default: 0 },
      earlyCheckOutMins: { type: Number, default: 0 },
      grossAmount: { type: Number, default: 0 },
      overtimeAmount: { type: Number, default: 0 },
      rateSource: { type: String, default: "" },
      deductionTotal: { type: Number, default: 0 },
      bonusTotal: { type: Number, default: 0 },
      netAmount: { type: Number, default: 0 },
      status: {
        type: String,
        enum: ["NOT_CALCULATED", "PROVISIONAL", "PENDING_VERIFICATION", "APPROVED", "PAYABLE", "PAID", "REJECTED", "ADJUSTED"],
        default: "NOT_CALCULATED",
      },
      adjustments: {
        type: [{
          type: { type: String, default: "" },
          minutes: { type: Number, default: 0 },
          amount: { type: Number, default: 0 },
          reasonCode: { type: String, default: "" },
          status: { type: String, default: "CALCULATED" },
        }],
        default: [],
      },
      calculatedAt: { type: Date, default: null },
      calculationVersion: { type: String, default: "ATTENDANCE_SETTLEMENT_V1" },
    },

    verification: {
      status: { type: String, enum: ["NOT_REQUIRED", "PENDING", "APPROVED", "REJECTED", "NEEDS_REVIEW"], default: "PENDING" },
      supervisorId: { type: Schema.Types.ObjectId, ref: "vendor-users", default: null },
      verifiedAt: { type: Date, default: null },
      note: { type: String, default: "" },
    },

    earningTreatment: {
      type: String,
      enum: ["DAILY_HAJARI", "TARGET_PARTICIPATION_ONLY", "STANDARD_ATTENDANCE"],
      default: "STANDARD_ATTENDANCE",
    },

    // Phase 15: auditable, idempotent daily hajari earning snapshot.
    hajariEarning: {
      ratePerFullDay: { type: Number, default: 0 },
      dayMultiplier: { type: Number, default: 0 },
      baseAmount: { type: Number, default: 0 },
      overtimeAmount: { type: Number, default: 0 },
      bonusAmount: { type: Number, default: 0 },
      totalAmount: { type: Number, default: 0 },
      status: {
        type: String,
        enum: ["NOT_APPLICABLE", "CALCULATED", "IN_SETTLEMENT", "LOCKED", "PAID", "REVERSED"],
        default: "NOT_APPLICABLE",
      },
      calculationVersion: { type: String, default: "HAJARI_V1" },
      calculatedAt: { type: Date, default: null },
      settlementWeekStartKey: { type: String, default: "" },
      settlementRefreshedAt: { type: Date, default: null },
    },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

WorkerWorkDaySchema.index({ workerId: 1, dateKey: 1 }, { unique: true });

export default mongoose.model("WorkerWorkDay", WorkerWorkDaySchema);