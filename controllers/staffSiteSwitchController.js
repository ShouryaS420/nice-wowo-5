import AttendanceLocation from "../models/AttendanceLocation.js";
import StaffAttendance from "../models/StaffAttendance.js";
import StaffSiteSwitch from "../models/StaffSiteSwitch.js";

const MAX_ALLOWED_ACCURACY_M = 60;
const DEFAULT_RADIUS_M = 150;

function toRad(v) {
    return (v * Math.PI) / 180;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function getISTDateKey(d = new Date()) {
    return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function resolveLocationCoordinates(loc) {
    const lat = Number(loc?.lat ?? loc?.location?.lat);
    const lng = Number(loc?.lng ?? loc?.location?.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
}

export const startSiteSwitch = async (req, res) => {
    try {
        const { toSiteId } = req.body || {};
        if (!req.staff?.staffId) {
            return res.status(401).json({ message: "Invalid token" });
        }

        if (!toSiteId) {
            return res.status(400).json({ message: "toSiteId is required" });
        }

        const dateKey = getISTDateKey();

        const attendance = await StaffAttendance.findOne({
            staffId: req.staff.staffId,
            dateKey,
        });

        if (!attendance || !attendance.checkInAt || attendance.checkOutAt) {
            return res.status(400).json({ message: "Active attendance session not found." });
        }

        const currentActiveSiteId = attendance.activeSiteId || attendance.siteId;

        if (String(currentActiveSiteId) === String(toSiteId)) {
            return res.status(400).json({ message: "You are already active at this location." });
        }

        const existingOpenSwitch = await StaffSiteSwitch.findOne({
            attendanceId: attendance._id,
            status: "IN_TRANSIT",
        });

        if (existingOpenSwitch) {
            return res.status(400).json({ message: "A site switch is already in progress." });
        }

        const toSite = await AttendanceLocation.findById(toSiteId).lean();
        if (!toSite || toSite.isActive === false) {
            return res.status(404).json({ message: "Target location not found." });
        }

        const switchRow = await StaffSiteSwitch.create({
            staffId: req.staff.staffId,
            attendanceId: attendance._id,
            fromSiteId: currentActiveSiteId,
            toSiteId,
            status: "IN_TRANSIT",
        });

        attendance.latestSwitchId = switchRow._id;
        await attendance.save();

        const populated = await StaffSiteSwitch.findById(switchRow._id)
            .populate("fromSiteId")
            .populate("toSiteId");

        return res.json({ success: true, switch: populated });
    } catch (err) {
        console.error("startSiteSwitch error:", err);
        return res.status(500).json({ message: err.message });
    }
};

export const getActiveSiteSwitch = async (req, res) => {
    try {
        const dateKey = getISTDateKey();

        const attendance = await StaffAttendance.findOne({
            staffId: req.staff.staffId,
            dateKey,
        });

        if (!attendance) {
            return res.json({ success: true, switch: null });
        }

        const switchRow = await StaffSiteSwitch.findOne({
            attendanceId: attendance._id,
            status: "IN_TRANSIT",
        })
            .populate("fromSiteId")
            .populate("toSiteId");

        return res.json({ success: true, switch: switchRow || null });
    } catch (err) {
        console.error("getActiveSiteSwitch error:", err);
        return res.status(500).json({ message: err.message });
    }
};

export const markSiteSwitchReached = async (req, res) => {
    try {
        const { lat, lng, accuracyM, selfieUrl } = req.body || {};

        const userLat = Number(lat);
        const userLng = Number(lng);
        const userAccuracyM = Number(accuracyM || 0);

        if (!req.staff?.staffId) {
            return res.status(401).json({ message: "Invalid token" });
        }

        if (!Number.isFinite(userLat) || !Number.isFinite(userLng)) {
            return res.status(400).json({ message: "Valid lat/lng required" });
        }

        if (!Number.isFinite(userAccuracyM) || userAccuracyM <= 0) {
            return res.status(400).json({ message: "Valid GPS accuracy is required" });
        }

        if (userAccuracyM > MAX_ALLOWED_ACCURACY_M) {
            return res.status(400).json({
                code: "LOW_GPS_ACCURACY",
                message: `GPS accuracy is weak (${Math.round(userAccuracyM)}m). Please move to open area and try again.`,
            });
        }

        if (!selfieUrl || String(selfieUrl).trim() === "") {
            return res.status(400).json({ message: "Selfie is required." });
        }

        const dateKey = getISTDateKey();

        const attendance = await StaffAttendance.findOne({
            staffId: req.staff.staffId,
            dateKey,
        });

        if (!attendance || !attendance.checkInAt || attendance.checkOutAt) {
            return res.status(400).json({ message: "Active attendance session not found." });
        }

        const switchRow = await StaffSiteSwitch.findOne({
            attendanceId: attendance._id,
            status: "IN_TRANSIT",
        });

        if (!switchRow) {
            return res.status(404).json({ message: "No active switch journey found." });
        }

        const toSite = await AttendanceLocation.findById(switchRow.toSiteId).lean();
        if (!toSite) {
            return res.status(404).json({ message: "Target location not found." });
        }

        const coords = resolveLocationCoordinates(toSite);
        if (!coords) {
            return res.status(400).json({ message: "Target location coordinates are invalid." });
        }

        const radiusM = Number(toSite.radiusM || DEFAULT_RADIUS_M);
        const distanceM = haversineMeters(userLat, userLng, coords.lat, coords.lng);
        const withinRange = distanceM <= radiusM;

        if (!withinRange) {
            return res.status(400).json({
                code: "OUTSIDE_RADIUS",
                message: `You are outside the target location radius. Current distance is ${Math.round(distanceM)}m and allowed radius is ${radiusM}m.`,
            });
        }

        switchRow.reachedAt = new Date();
        switchRow.completedAt = new Date();
        switchRow.status = "COMPLETED";
        switchRow.reachedGeo = {
            lat: userLat,
            lng: userLng,
            accuracyM: userAccuracyM,
            distanceM: Math.round(distanceM),
            radiusM,
            withinRange: true,
            source: "MOBILE",
        };
        switchRow.reachedSelfieUrl = selfieUrl;
        switchRow.reachedSelfieCapturedAt = new Date();

        await switchRow.save();

        attendance.activeSiteId = switchRow.toSiteId;
        attendance.latestSwitchId = switchRow._id;
        await attendance.save();

        const populatedSwitch = await StaffSiteSwitch.findById(switchRow._id)
            .populate("fromSiteId")
            .populate("toSiteId");

        const updatedAttendance = await StaffAttendance.findById(attendance._id)
            .populate("siteId")
            .populate("activeSiteId")
            .populate("shiftId")
            .populate({
                path: "latestSwitchId",
                populate: [
                    { path: "fromSiteId" },
                    { path: "toSiteId" },
                ],
            });

        return res.json({
            success: true,
            switch: populatedSwitch,
            attendance: updatedAttendance,
        });
    } catch (err) {
        console.error("markSiteSwitchReached error:", err);
        return res.status(500).json({ message: err.message });
    }
};

export const cancelSiteSwitch = async (req, res) => {
    try {
        if (!req.staff?.staffId) {
            return res.status(401).json({ message: "Invalid token" });
        }

        const dateKey = getISTDateKey();

        const attendance = await StaffAttendance.findOne({
            staffId: req.staff.staffId,
            dateKey,
        });

        if (!attendance) {
            return res.status(404).json({ message: "Attendance not found." });
        }

        const switchRow = await StaffSiteSwitch.findOne({
            attendanceId: attendance._id,
            status: "IN_TRANSIT",
        });

        if (!switchRow) {
            return res.status(404).json({ message: "No active switch found." });
        }

        switchRow.status = "CANCELLED";
        await switchRow.save();

        return res.json({
            success: true,
            switch: switchRow,
        });
    } catch (err) {
        console.error("cancelSiteSwitch error:", err);
        return res.status(500).json({ message: err.message });
    }
};