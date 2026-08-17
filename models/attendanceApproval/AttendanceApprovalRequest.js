import mongoose from "mongoose";
import { ATTENDANCE_APPROVAL_STATUS } from "../../constants/attendanceApproval.js";

const { Schema } = mongoose;

const GeoSchema = new Schema(
  {
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    accuracy: { type: Number, default: null, min: 0 },
    address: { type: String, trim: true, default: "" },
    source: { type: String, trim: true, default: "WORKER_DEVICE" },
  },
  { _id: false }
);

const AttendanceApprovalRequestSchema = new Schema(
  {
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    requestedDateKey: { type: String, required: true, index: true },
    requestedAt: { type: Date, default: Date.now, required: true },
    status: {
      type: String,
      enum: Object.values(ATTENDANCE_APPROVAL_STATUS),
      default: ATTENDANCE_APPROVAL_STATUS.SUPERVISOR_REVIEW_PENDING,
      index: true,
    },
    requestedLocation: { type: GeoSchema, required: true },
    requestSchedule: {
      requestTiming: {
        type: String,
        enum: ["TODAY_SHIFT_07_19", "TODAY_SHIFT_09_18", "TOMORROW_SHIFT_09_18"],
        default: "TODAY_SHIFT_07_19",
      },
      shiftCode: {
        type: String,
        enum: ["SHIFT_07_19", "SHIFT_09_18"],
        default: "SHIFT_07_19",
      },
      targetDateKey: { type: String, trim: true, default: "" },
      isNextDay: { type: Boolean, default: false },
      checkInOpenAt: { type: Date, default: null },
      checkInCloseAt: { type: Date, default: null },
      checkoutOpenAt: { type: Date, default: null },
      checkoutCloseAt: { type: Date, default: null },
      countdownTargetAt: { type: Date, default: null },
      resolvedAt: { type: Date, default: Date.now },
      resolvedTimeZone: { type: String, default: "Asia/Kolkata" },
    },

    workerSnapshot: {
      name: { type: String, trim: true, default: "" },
      mobile: { type: String, trim: true, default: "" },
      photoUrl: { type: String, trim: true, default: "" },
      department: { type: String, trim: true, default: "" },
      skills: { type: [String], default: [] },
      preferredLanguage: { type: String, enum: ["en", "hi", "mr"], default: "en" },
      approvalStatus: { type: String, trim: true, default: "" },
    },
    attendanceScope: {
      checkInAllowed: { type: Boolean, default: true },
      checkoutAllowed: { type: Boolean, default: true },
    },
    assignedSupervisorId: { type: Schema.Types.ObjectId, ref: "Staff", default: null, index: true },
    supervisorAssignment: {
      assignmentSource: { type: String, default: "NEAREST_ACTIVE", trim: true },
      distanceMeters: { type: Number, default: null, min: 0 },
      assignedAt: { type: Date, default: null },
    },
    supervisorVerification: {
      categoryKey: { type: String, trim: true, uppercase: true, default: "" },
      categoryName: { type: String, trim: true, default: "" },
      workDescription: { type: String, trim: true, default: "", maxlength: 300 },
      locationSelectionMode: {
        type: String,
        enum: ["SUPERVISOR_GPS", "ATTENDANCE_LOCATION", ""],
        default: "",
      },
      verifiedLocation: {
        latitude: { type: Number, default: null, min: -90, max: 90 },
        longitude: { type: Number, default: null, min: -180, max: 180 },
        accuracy: { type: Number, default: null, min: 0 },
        address: { type: String, trim: true, default: "" },
        name: { type: String, trim: true, default: "" },
        type: { type: String, trim: true, default: "" },
        plotNo: { type: String, trim: true, default: "" },
        radiusM: { type: Number, default: 150, min: 1 },
        source: {
          type: String,
          enum: ["SUPERVISOR_GPS", "ATTENDANCE_LOCATION", ""],
          default: "",
        },
      },
      attendanceLocationId: { type: Schema.Types.ObjectId, ref: "AttendanceLocation", default: null },
      proofPhoto: {
        url: { type: String, trim: true, default: "" },
        capturedAt: { type: Date, default: null },
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
      },
      note: { type: String, trim: true, default: "", maxlength: 300 },
      recommendation: { type: String, enum: ["RECOMMEND_APPROVAL", "NOT_RECOMMENDED", ""], default: "RECOMMEND_APPROVAL" },
      durationType: { type: String, enum: ["TODAY_ONLY"], default: "TODAY_ONLY" },
      verifiedAt: { type: Date, default: null },
      verifiedBy: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
    },
    adminReview: {
      decision: {
        type: String,
        enum: ["", "APPROVED", "REJECTED", "CLARIFICATION_REQUESTED"],
        default: "",
      },
      attendanceLocationId: {
        type: Schema.Types.ObjectId,
        ref: "AttendanceLocation",
        default: null,
      },
      approvedDateKey: { type: String, trim: true, default: "" },
      shiftCode: { type: String, trim: true, default: "" },
      checkInOpenAt: { type: Date, default: null },
      checkInCloseAt: { type: Date, default: null },
      checkoutOpenAt: { type: Date, default: null },
      checkoutCloseAt: { type: Date, default: null },
      paymentType: {
        type: String,
        enum: ["", "HAJARI_BASED", "NO_WAGE_ATTENDANCE", "ADMIN_FIXED_AMOUNT"],
        default: "",
      },
      dailyRate: { type: Number, default: 0, min: 0 },
      fixedAmount: { type: Number, default: 0, min: 0 },
      note: { type: String, trim: true, default: "", maxlength: 500 },
      clarificationMessage: { type: String, trim: true, default: "", maxlength: 500 },
      reviewedAt: { type: Date, default: null },
      reviewedBy: { type: Schema.Types.ObjectId, default: null },
    },
    activeExecutionJobIdsAtRequest: [{ type: Schema.Types.ObjectId, ref: "execution-jobs" }],
    openAttendanceSessionIdAtRequest: { type: Schema.Types.ObjectId, ref: "AttendanceSession", default: null },
    rejectionCooldownUntil: { type: Date, default: null },
    expiresAt: { type: Date, required: true, index: true },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, collection: "attendance-approval-requests" }
);

AttendanceApprovalRequestSchema.index({ workerId: 1, requestedDateKey: 1, createdAt: -1 });
AttendanceApprovalRequestSchema.index({ assignedSupervisorId: 1, status: 1, requestedAt: -1 });
AttendanceApprovalRequestSchema.index({ expiresAt: 1, status: 1 });
AttendanceApprovalRequestSchema.index(
  { workerId: 1, requestedDateKey: 1 },
  {
    unique: true,
    name: "unique_attendance_approval_per_worker_day",
  }
);

export default mongoose.models.AttendanceApprovalRequest ||
  mongoose.model("AttendanceApprovalRequest", AttendanceApprovalRequestSchema);
