import mongoose from "mongoose";
import AttendanceSession from "../models/AttendanceSession.js";
import AttendanceLocation from "../models/AttendanceLocation.js";
import VendorUsers from "../models/VendorUsers.js";
import { toDateKey } from "../utils/geo.js";

function toPublicUrl(req, value) {
    if (!value) return null;

    const raw = String(value);

    if (raw.startsWith("http://") || raw.startsWith("https://")) {
        return raw;
    }

    const base = `${req.protocol}://${req.get("host")}`;

    if (raw.startsWith("/")) {
        return `${base}${raw}`;
    }

    return `${base}/${raw}`;
}

function getWorkerName(worker) {
    return (
        worker?.fullName ||
        worker?.profile?.fullName ||
        worker?.username ||
        "Worker"
    );
}

function getWorkerSkillText(worker) {
    if (worker?.department) return worker.department;

    if (Array.isArray(worker?.skills) && worker.skills.length) {
        return worker.skills.join(", ");
    }

    if (worker?.skillCategory) return worker.skillCategory;

    return "Worker";
}

function getAttendanceStatus(session) {
    if (!session) return "NOT_MARKED";

    if (session.status === "OPEN") return "CHECKED_IN";

    if (session.status === "CLOSED") {
        if (session.checkoutType === "EMERGENCY") return "EMERGENCY";
        return "COMPLETED";
    }

    return session.status || "PENDING";
}

function getVerificationStatus(session) {
    if (session?.checkoutType === "EMERGENCY") {
        return session?.approval?.status || "PENDING";
    }

    return (
        session?.approval?.status ||
        session?.verificationStatus ||
        session?.supervisorVerificationStatus ||
        "PENDING"
    );
}

function getSafetyStatus(session) {
    return (
        session?.safetyStatus ||
        session?.safetyVerificationStatus ||
        "PENDING"
    );
}

function mapSessionListItem(req, session) {
    const worker = session.vendorId || {};
    const activeLocation = session.activeLocationId || session.checkIn?.locationId || {};
    const activeCommunity = session.activeCommunityId || null;

    const attendanceStatus = getAttendanceStatus(session);
    const verificationStatus = getVerificationStatus(session);

    return {
        id: String(session._id),

        workerId: worker?._id ? String(worker._id) : null,
        name: getWorkerName(worker),
        mobile: worker?.mobile || "",
        department: worker?.department || "",
        skillText: getWorkerSkillText(worker),
        skillCategory: worker?.skillCategory || "",
        skillLevel: worker?.skillLevel || null,

        workerApprovalStatus: worker?.approvalStatus || "NEW",
        kycStatus: worker?.kyc?.status || "NOT_STARTED",
        bankStatus: worker?.bank?.status || "NOT_ADDED",

        dateKey: session.dateKey,
        sessionNo: session.sessionNo || 1,

        siteId: activeLocation?._id ? String(activeLocation._id) : null,
        siteName:
            activeLocation?.name ||
            activeLocation?.siteName ||
            "Site",
        siteType: activeLocation?.type || "",
        plotNo: activeLocation?.plotNo || "",

        communityId: activeCommunity?._id ? String(activeCommunity._id) : null,
        communityName: activeCommunity?.name || "",

        checkInAt: session.checkInAt || null,
        checkOutAt: session.checkOutAt || null,
        workedMinutes: session.durationMins || 0,

        attendanceStatus,
        verificationStatus,
        safetyStatus: getSafetyStatus(session),

        checkoutType: session.checkoutType || "NORMAL",
        dayStatus: session.dayStatus || "PENDING",

        emergency: session.emergency || null,
        approval: session.approval || null,

        checkInSelfieUrl: toPublicUrl(req, session.checkInSelfieUrl),
        checkOutSelfieUrl: toPublicUrl(req, session.checkOutSelfieUrl),

        checkInGeo: session.checkIn || null,
        checkOutGeo: session.checkOut || null,

        flags: Array.isArray(session.flags) ? session.flags : [],

        canVerify:
            verificationStatus === "PENDING" ||
            verificationStatus === "NEW" ||
            !verificationStatus,
    };
}

function buildQueryByStatus(status) {
    const value = String(status || "ALL").toUpperCase();

    if (value === "LIVE" || value === "CHECKED_IN") {
        return { status: "OPEN" };
    }

    if (value === "COMPLETED") {
        return {
            status: "CLOSED",
            checkoutType: { $ne: "EMERGENCY" },
        };
    }

    if (value === "EMERGENCY") {
        return {
            status: "CLOSED",
            checkoutType: "EMERGENCY",
        };
    }

    if (value === "PENDING") {
        return {
            $or: [
                { "approval.status": "PENDING" },
                { approval: { $exists: false } },
                { verificationStatus: "PENDING" },
                { supervisorVerificationStatus: "PENDING" },
            ],
        };
    }

    return {};
}

export const listTodayWorkerAttendanceForStaff = async (req, res) => {
    try {
        const dateKey = String(req.query?.dateKey || toDateKey(new Date()));
        const status = String(req.query?.status || "ALL").toUpperCase();
        const search = String(req.query?.search || "").trim();

        const query = {
            dateKey,
            ...buildQueryByStatus(status),
        };

        /**
         * Optional site filtering:
         * If staff auth middleware attaches assigned location/site IDs later,
         * add them here.
         *
         * Example:
         * if (Array.isArray(req.staff?.assignedLocationIds) && req.staff.assignedLocationIds.length) {
         *   query.activeLocationId = { $in: req.staff.assignedLocationIds };
         * }
         */

        let sessions = await AttendanceSession.find(query)
            .populate(
                "vendorId",
                "username fullName mobile role department profile skills skillCategory skillLevel approvalStatus kyc bank payroll"
            )
            .populate(
                "activeLocationId",
                "name type address plotNo parentCommunityId lat lng radiusM"
            )
            .populate(
                "activeCommunityId",
                "name type address lat lng radiusM"
            )
            .sort({
                checkInAt: -1,
                createdAt: -1,
            })
            .lean();

        let rows = sessions.map((session) => mapSessionListItem(req, session));

        if (search) {
            const needle = search.toLowerCase();

            rows = rows.filter((row) => {
                return (
                    row.name?.toLowerCase().includes(needle) ||
                    row.mobile?.toLowerCase().includes(needle) ||
                    row.department?.toLowerCase().includes(needle) ||
                    row.skillText?.toLowerCase().includes(needle) ||
                    row.siteName?.toLowerCase().includes(needle) ||
                    row.communityName?.toLowerCase().includes(needle)
                );
            });
        }

        const summary = {
            total: rows.length,
            live: rows.filter((x) => x.attendanceStatus === "CHECKED_IN").length,
            completed: rows.filter((x) => x.attendanceStatus === "COMPLETED").length,
            emergency: rows.filter((x) => x.attendanceStatus === "EMERGENCY").length,
            pendingVerification: rows.filter((x) => x.verificationStatus === "PENDING").length,
        };

        return res.json({
            success: true,
            dateKey,
            summary,
            rows,
        });
    } catch (err) {
        console.error("listTodayWorkerAttendanceForStaff error:", err);

        return res.status(500).json({
            success: false,
            message: err.message,
        });
    }
};

export const getWorkerAttendanceDetailForStaff = async (req, res) => {
    try {
        const { attendanceId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(attendanceId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid attendance id",
            });
        }

        const session = await AttendanceSession.findById(attendanceId)
            .populate(
                "vendorId",
                "username fullName mobile role department profile skills skillsV2 skillsDomains skillCategory skillLevel approvalStatus kyc bank payroll attendancePolicy"
            )
            .populate(
                "activeLocationId",
                "name type address plotNo parentCommunityId lat lng radiusM polygon polygons markers"
            )
            .populate(
                "activeCommunityId",
                "name type address lat lng radiusM polygon polygons markers"
            )
            .lean();

        if (!session) {
            return res.status(404).json({
                success: false,
                message: "Attendance session not found",
            });
        }

        return res.json({
            success: true,
            attendance: {
                ...mapSessionListItem(req, session),

                shift: session.shift || null,
                journey: session.journey || null,
                switchLogs: Array.isArray(session.switchLogs)
                    ? session.switchLogs
                    : [],

                rawSession: {
                    status: session.status,
                    checkoutType: session.checkoutType,
                    dayStatus: session.dayStatus,
                    durationMins: session.durationMins,
                    flags: session.flags || [],
                    createdAt: session.createdAt,
                    updatedAt: session.updatedAt,
                },
            },
        });
    } catch (err) {
        console.error("getWorkerAttendanceDetailForStaff error:", err);

        return res.status(500).json({
            success: false,
            message: err.message,
        });
    }
};

