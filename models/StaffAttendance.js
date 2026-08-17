import mongoose from "mongoose";

const GeoPointSchema = new mongoose.Schema(
    {
        lat: Number,
        lng: Number,
        accuracyM: Number,
        distanceM: Number,
        radiusM: Number,
        withinRange: Boolean,
        source: { type: String, default: "MOBILE" },
    },
    { _id: false }
);

const StaffAttendanceSchema = new mongoose.Schema(
    {
        staffId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Staff",
            required: true,
            index: true,
        },

        dateKey: {
            type: String,
            required: true,
            index: true,
        },

        siteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AttendanceLocation",
            required: true,
        },

        activeSiteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AttendanceLocation",
            default: null,
        },

        latestSwitchId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "StaffSiteSwitch",
            default: null,
        },

        shiftId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "StaffShift",
            required: true,
        },

        checkInAt: { type: Date, default: null },
        checkInSelfieUrl: {
            type: String,
            default: null,
        },

        checkInSelfieCapturedAt: {
            type: Date,
            default: null,
        },

        checkoutType: {
            type: String,
            enum: ["NORMAL", "OUTSIDE_RADIUS"],
            default: "NORMAL",
        },

        checkOutSelfieUrl: {
            type: String,
            default: null,
        },

        checkOutSelfieCapturedAt: {
            type: Date,
            default: null,
        },

        checkOutAt: { type: Date, default: null },

        checkInGeo: { type: GeoPointSchema, default: null },
        checkOutGeo: { type: GeoPointSchema, default: null },

        workedMinutes: { type: Number, default: 0 },
        lateMinutes: { type: Number, default: 0 },
        earlyOutMinutes: { type: Number, default: 0 },

        attendanceStatus: {
            type: String,
            enum: ["PRESENT", "LATE_PRESENT", "HALF_DAY", "ABSENT", "WEEK_OFF"],
            default: "ABSENT",
        },

        flags: {
            type: [String],
            default: [],
        },
    },
    { timestamps: true }
);

StaffAttendanceSchema.index({ staffId: 1, dateKey: 1 }, { unique: true });

export default mongoose.model("StaffAttendance", StaffAttendanceSchema);