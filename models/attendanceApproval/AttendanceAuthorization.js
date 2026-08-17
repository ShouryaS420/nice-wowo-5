import mongoose from "mongoose";
import { ATTENDANCE_AUTHORIZATION_STATUS } from "../../constants/attendanceApproval.js";
const { Schema } = mongoose;

const AttendanceAuthorizationSchema = new Schema(
  {
    authorizationType: {
      type: String,
      enum: ["NON_JOB_ATTENDANCE"],
      default: "NON_JOB_ATTENDANCE",
      required: true,
      index: true,
    },
    requestId: { type: Schema.Types.ObjectId, ref: "AttendanceApprovalRequest", required: true, unique: true, index: true },
    workerId: { type: Schema.Types.ObjectId, ref: "vendor-users", required: true, index: true },
    supervisorId: { type: Schema.Types.ObjectId, ref: "Staff", default: null, index: true },
    attendanceLocationId: { type: Schema.Types.ObjectId, ref: "AttendanceLocation", default: null, index: true },
    approvedDateKey: { type: String, required: true, index: true },
    checkInOpenAt: { type: Date, default: null },
    checkInCloseAt: { type: Date, default: null },
    checkoutOpenAt: { type: Date, default: null },
    checkoutCloseAt: { type: Date, default: null },
    shiftCode: { type: String, trim: true, default: "" },
    approvedLocationSnapshot: {
      name: { type: String, trim: true, default: "" },
      address: { type: String, trim: true, default: "" },
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      radiusM: { type: Number, default: 150 },
    },
    paymentConfig: {
      type: {
        type: String,
        enum: ["HAJARI_BASED", "NO_WAGE_ATTENDANCE", "ADMIN_FIXED_AMOUNT"],
        default: "NO_WAGE_ATTENDANCE",
      },
      dailyRate: { type: Number, default: 0, min: 0 },
      fixedAmount: { type: Number, default: 0, min: 0 },
      currency: { type: String, default: "INR" },
    },
    status: {
      type: String,
      enum: Object.values(ATTENDANCE_AUTHORIZATION_STATUS),
      default: ATTENDANCE_AUTHORIZATION_STATUS.APPROVED,
      index: true,
    },
    approvedBy: { type: Schema.Types.ObjectId, default: null },
    approvedAt: { type: Date, default: null },
    adminNote: { type: String, trim: true, default: "", maxlength: 500 },
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true, collection: "attendance-authorizations" }
);

AttendanceAuthorizationSchema.index({ workerId: 1, approvedDateKey: 1, status: 1 });
AttendanceAuthorizationSchema.index(
  { workerId: 1, approvedDateKey: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ["APPROVED", "CHECKED_IN"] } },
    name: "unique_active_non_job_authorization_per_worker_day",
  }
);
export default mongoose.models.AttendanceAuthorization ||
  mongoose.model("AttendanceAuthorization", AttendanceAuthorizationSchema);
