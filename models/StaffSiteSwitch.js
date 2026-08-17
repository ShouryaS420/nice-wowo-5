import mongoose from "mongoose";

const SwitchGeoSchema = new mongoose.Schema(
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

const StaffSiteSwitchSchema = new mongoose.Schema(
    {
        staffId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Staff",
            required: true,
            index: true,
        },

        attendanceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "StaffAttendance",
            required: true,
            index: true,
        },

        fromSiteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AttendanceLocation",
            required: true,
        },

        toSiteId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "AttendanceLocation",
            required: true,
        },

        status: {
            type: String,
            enum: ["IN_TRANSIT", "REACHED", "COMPLETED", "CANCELLED"],
            default: "IN_TRANSIT",
        },

        requestedAt: {
            type: Date,
            default: Date.now,
        },

        reachedAt: {
            type: Date,
            default: null,
        },

        completedAt: {
            type: Date,
            default: null,
        },

        startGeo: {
            type: SwitchGeoSchema,
            default: null,
        },

        reachedGeo: {
            type: SwitchGeoSchema,
            default: null,
        },

        reachedSelfieUrl: {
            type: String,
            default: null,
        },

        reachedSelfieCapturedAt: {
            type: Date,
            default: null,
        },
    },
    { timestamps: true }
);

export default mongoose.model("StaffSiteSwitch", StaffSiteSwitchSchema);