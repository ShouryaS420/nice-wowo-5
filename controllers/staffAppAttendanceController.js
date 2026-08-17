import AttendanceLocation from "../models/AttendanceLocation.js";
import Staff from "../models/Staff.js";
import StaffShift from "../models/StaffShift.js";
import StaffAttendance from "../models/StaffAttendance.js";

const DEFAULT_RADIUS_M = 150;
const MAX_ALLOWED_ACCURACY_M = 60;

function toRad(v) {
    return (v * Math.PI) / 180;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function getISTDateKey(d = new Date()) {
    return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function getISTMinutesNow() {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).formatToParts(now);

    const hh = Number(parts.find((p) => p.type === "hour")?.value || 0);
    const mm = Number(parts.find((p) => p.type === "minute")?.value || 0);
    return hh * 60 + mm;
}

function resolveLocationCoordinates(loc) {
    const lat = Number(loc?.lat ?? loc?.location?.lat);
    const lng = Number(loc?.lng ?? loc?.location?.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return null;
    }

    return { lat, lng };
}

function normalizeSelectedLocation(loc, userLat, userLng) {
    const coords = resolveLocationCoordinates(loc);
    if (!coords) return null;

    const radiusM = Number(loc?.radiusM || DEFAULT_RADIUS_M);
    const distanceM = haversineMeters(userLat, userLng, coords.lat, coords.lng);

    return {
        _id: loc._id,
        name: loc?.name || loc?.locationName || "Location",
        type: loc?.type || "SITE",
        lat: coords.lat,
        lng: coords.lng,
        radiusM,
        distanceM: Math.round(distanceM),
        withinRange: distanceM <= radiusM,
        address: loc?.address || "",
    };
}

const IST_OFFSET_MIN = 330;

function getISTNowParts() {
    const now = new Date();
    const istMs = now.getTime() + IST_OFFSET_MIN * 60 * 1000;
    const ist = new Date(istMs);

    const minutes =
        ist.getUTCHours() * 60 +
        ist.getUTCMinutes();

    return {
        now,
        minutes,
    };
}

function toTimeLabel(totalMin) {
    if (!Number.isFinite(totalMin)) return "--";

    const mins = ((Number(totalMin) % 1440) + 1440) % 1440;
    const h24 = Math.floor(mins / 60);
    const m = mins % 60;

    const suffix = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 || 12;

    return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function getShiftWindowConfig(shift) {
    const startMin = Number(shift?.shiftStartMin ?? 540); // 9:00 AM fallback
    const endMin = Number(shift?.shiftEndMin ?? 1080); // 6:00 PM fallback

    const checkInStartMin = Number(
        shift?.checkInStartMin ??
        shift?.checkInWindowStartMin ??
        startMin - Number(shift?.earlyCheckInGraceMin ?? 60)
    );

    const checkInEndMin = Number(
        shift?.checkInEndMin ??
        shift?.checkInWindowEndMin ??
        startMin + Number(shift?.lateCheckInGraceMin ?? 180)
    );

    const checkOutStartMin = Number(
        shift?.checkOutStartMin ??
        shift?.checkOutWindowStartMin ??
        startMin + Number(shift?.minimumWorkBeforeCheckoutMin ?? 30)
    );

    const checkOutEndMin = Number(
        shift?.checkOutEndMin ??
        shift?.checkOutWindowEndMin ??
        endMin + Number(shift?.lateCheckOutGraceMin ?? 240)
    );

    return {
        startMin,
        endMin,
        checkInStartMin,
        checkInEndMin,
        checkOutStartMin,
        checkOutEndMin,
    };
}

function isMinuteInsideWindow(currentMin, startMin, endMin) {
    const now = Number(currentMin);
    const start = Number(startMin);
    const end = Number(endMin);

    if (!Number.isFinite(now) || !Number.isFinite(start) || !Number.isFinite(end)) {
        return false;
    }

    // Normal same-day window
    if (start <= end) {
        return now >= start && now <= end;
    }

    // Overnight window
    return now >= start || now <= end;
}

function buildAttendanceWindowStatus(shift) {
    const { minutes } = getISTNowParts();
    const config = getShiftWindowConfig(shift);

    const canCheckIn = isMinuteInsideWindow(
        minutes,
        config.checkInStartMin,
        config.checkInEndMin
    );

    const canCheckOut = isMinuteInsideWindow(
        minutes,
        config.checkOutStartMin,
        config.checkOutEndMin
    );

    return {
        currentMinute: minutes,
        currentTimeLabel: toTimeLabel(minutes),

        shiftStartMin: config.startMin,
        shiftEndMin: config.endMin,
        shiftStartLabel: toTimeLabel(config.startMin),
        shiftEndLabel: toTimeLabel(config.endMin),

        checkInStartMin: config.checkInStartMin,
        checkInEndMin: config.checkInEndMin,
        checkInStartLabel: toTimeLabel(config.checkInStartMin),
        checkInEndLabel: toTimeLabel(config.checkInEndMin),
        canCheckIn,

        checkOutStartMin: config.checkOutStartMin,
        checkOutEndMin: config.checkOutEndMin,
        checkOutStartLabel: toTimeLabel(config.checkOutStartMin),
        checkOutEndLabel: toTimeLabel(config.checkOutEndMin),
        canCheckOut,
    };
}

export const getStaffMe = async (req, res) => {
    try {
        const staff = await Staff.findById(req.staff.staffId).populate("defaultShiftId");

        if (!staff) {
            return res.status(404).json({ message: "Staff not found" });
        }

        return res.json({
            success: true,
            staff,
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const getNearestSite = async (req, res) => {
    try {
        const lat = Number(req.query.lat);
        const lng = Number(req.query.lng);

        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            return res.status(400).json({ message: "Valid lat/lng required" });
        }

        const limitRaw = Number(req.query.limit || 30);
        const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 30;

        const reqMax = Number(req.query.maxDistanceM || 20000);
        const maxDistanceM = Number.isFinite(reqMax) ? Math.min(Math.max(reqMax, 250), 20000) : 20000;

        const pointGeoQuery = {
            isActive: true,
            type: { $in: ["SITE", "PLOT", "OFFICE"] },
            geo: { $exists: true },
        };

        const locations = await AttendanceLocation.aggregate([
            {
                $geoNear: {
                    near: { type: "Point", coordinates: [lng, lat] },
                    distanceField: "distanceM",
                    spherical: true,
                    maxDistance: maxDistanceM,
                    query: pointGeoQuery,
                },
            },
            { $limit: limit },
            {
                $project: {
                    _id: 1,
                    type: 1,
                    name: 1,
                    address: 1,
                    plotNo: 1,
                    parentCommunityId: 1,
                    lat: 1,
                    lng: 1,
                    radiusM: 1,
                    distanceM: 1,
                },
            },
        ]);



        const pointsDecorated = locations.map((r) => {
            const distanceM = Number.isFinite(r.distanceM) ? Math.round(r.distanceM) : null;
            const radiusM = Number(r.radiusM || 150);
            const withinRange = distanceM != null ? distanceM <= radiusM : null;

            return {
                ...r,
                distanceM,
                radiusM,
                withinRange,
                plotNo: r.plotNo || "",
                parentCommunityId: r.parentCommunityId || null,
            };
        });

        const communityGeoQuery = {
            isActive: true,
            type: "COMMUNITY",
            geo: { $exists: true },
        };

        const communityRows = await AttendanceLocation.aggregate([
            {
                $geoNear: {
                    near: { type: "Point", coordinates: [lng, lat] },
                    distanceField: "distanceM",
                    spherical: true,
                    maxDistance: maxDistanceM,
                    query: communityGeoQuery,
                },
            },
            { $limit: Math.min(limit, 50) },
            {
                $project: {
                    _id: 1,
                    type: 1,
                    name: 1,
                    address: 1,
                    lat: 1,
                    lng: 1,
                    radiusM: 1,
                    distanceM: 1,
                    polygon: 1,
                    polygons: 1,
                    markers: 1,
                },
            },
        ]);

        const communitiesDirect = communityRows.map((c) => ({
            _id: c._id,
            type: "COMMUNITY",
            name: c.name,
            address: c.address || "",
            lat: c.lat,
            lng: c.lng,
            radiusM: Number(c.radiusM || 150),
            distanceM: Number.isFinite(c.distanceM) ? Math.round(c.distanceM) : null,
            polygon: Array.isArray(c.polygon) ? c.polygon : [],
            polygons: Array.isArray(c.polygons) ? c.polygons : [],
            markers: Array.isArray(c.markers) ? c.markers : [],
            plots: [],
        }));

        const plotsWithCommunity = pointsDecorated.filter((x) => x.type === "PLOT" && x.parentCommunityId);

        const communityIdsFromPlots = [
            ...new Set(plotsWithCommunity.map((p) => String(p.parentCommunityId)).filter(Boolean)),
        ];

        const communitiesFromPlotsRaw = communityIdsFromPlots.length
            ? await AttendanceLocation.find({
                _id: { $in: communityIdsFromPlots },
                isActive: true,
                type: "COMMUNITY",
            })
                .select("_id type name address lat lng radiusM polygon polygons markers")
                .lean()
            : [];

        const communitiesFromPlots = communitiesFromPlotsRaw
            .map((c) => {
                const plots = plotsWithCommunity
                    .filter((p) => String(p.parentCommunityId) === String(c._id))
                    .sort((a, b) => (a.distanceM ?? 9e15) - (b.distanceM ?? 9e15));

                if (!plots.length) return null;

                const nearest = plots[0];
                return {
                    _id: c._id,
                    type: "COMMUNITY",
                    name: c.name,
                    address: c.address || "",
                    lat: c.lat,
                    lng: c.lng,
                    radiusM: Number(c.radiusM || 150),
                    polygon: Array.isArray(c.polygon) ? c.polygon : [],
                    polygons: Array.isArray(c.polygons) ? c.polygons : [],
                    markers: Array.isArray(c.markers) ? c.markers : [],
                    distanceM: nearest?.distanceM ?? null,
                    plots: plots.map((p) => ({
                        _id: p._id,
                        type: p.type,
                        name: p.name,
                        plotNo: p.plotNo || "",
                        address: p.address || "",
                        lat: p.lat,
                        lng: p.lng,
                        radiusM: p.radiusM,
                        distanceM: p.distanceM,
                        withinRange: p.withinRange,
                        parentCommunityId: p.parentCommunityId,
                    })),
                };
            })
            .filter(Boolean);

        const byId = new Map();
        for (const c of communitiesDirect) byId.set(String(c._id), c);

        for (const c of communitiesFromPlots) {
            const key = String(c._id);
            const prev = byId.get(key);

            if (!prev) byId.set(key, c);
            else {
                byId.set(key, {
                    ...prev,
                    ...c,
                    distanceM: prev.distanceM ?? c.distanceM,
                    plots: c.plots || prev.plots || [],
                    polygon: (prev.polygon?.length ? prev.polygon : c.polygon) || [],
                    polygons: (prev.polygons?.length ? prev.polygons : c.polygons) || [],
                    markers: (prev.markers?.length ? prev.markers : c.markers) || [],
                });
            }
        }

        const mergedCommunities = Array.from(byId.values()).sort(
            (a, b) => (a.distanceM ?? 9e15) - (b.distanceM ?? 9e15)
        );

        const standalone = pointsDecorated.filter((x) => {
            if (x.type === "OFFICE" || x.type === "SITE") return true;
            if (x.type === "PLOT" && !x.parentCommunityId) return true;
            return false;
        });

        standalone.sort((a, b) => (a.distanceM ?? 9e15) - (b.distanceM ?? 9e15));

        return res.json({
            ok: true,
            gps: { lat, lng },
            limit,
            maxDistanceM,
            communities: mergedCommunities,
            locations: standalone,
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const getTodayStaffAttendance = async (req, res) => {
    try {
        const dateKey = getISTDateKey();

        const attendance = await StaffAttendance.findOne({
            staffId: req.staff.staffId,
            dateKey,
        })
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
            attendance: attendance || null,
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

export const getStaffTodayDashboard = async (req, res) => {
    try {
        const dateKey = getISTDateKey();

        const staff = await Staff.findById(req.staff.staffId)
            .populate("defaultShiftId")
            .lean();

        if (!staff) {
            return res.status(404).json({
                success: false,
                message: "Staff not found",
            });
        }

        const attendance = await StaffAttendance.findOne({
            staffId: staff._id,
            dateKey,
        })
            .populate("siteId")
            .populate("activeSiteId")
            .populate("shiftId")
            .lean();

        const checkedIn = !!attendance?.checkInAt;
        const checkedOut = !!attendance?.checkOutAt;

        const activeSite =
            attendance?.activeSiteId ||
            attendance?.siteId ||
            null;

        const attendanceRows = [];

        attendanceRows.push({
            id: String(staff._id),
            type: "STAFF_ATTENDANCE",
            name: staff.name,
            role: staff.role,
            subtitle: activeSite?.name || "Staff attendance",
            time: attendance?.checkInAt || null,
            status: checkedOut
                ? "Completed"
                : checkedIn
                    ? "Checked In"
                    : "Not Started",
        });

        const attendanceWindow = buildAttendanceWindowStatus(staff.defaultShiftId);

        return res.json({
            success: true,
            dateKey,
            staff: {
                id: staff._id,
                name: staff.name,
                mobile: staff.mobile,
                role: staff.role,
                employeeCode: staff.employeeCode || null,
                assignedSites: staff.assignedSites || [],
            },
            attendance: {
                id: attendance?._id || null,
                checkedIn,
                checkedOut,
                checkInAt: attendance?.checkInAt || null,
                checkOutAt: attendance?.checkOutAt || null,
                workedMinutes: attendance?.workedMinutes || 0,
                attendanceStatus: attendance?.attendanceStatus || "NOT_STARTED",
                activeSite,
                site: attendance?.siteId || null,
            },
            attendanceWindow,
            summary: {
                pendingVerification: 0,
                approvedToday: checkedIn ? 1 : 0,
                safetyPending: 0,
                materialAlerts: 0,
            },
            attendanceRows,
        });
    } catch (err) {
        console.error("getStaffTodayDashboard error:", err);
        return res.status(500).json({
            success: false,
            message: err.message,
        });
    }
};

export const checkInStaff = async (req, res) => {
    try {
        const { lat, lng, accuracyM, siteId, selfieUrl } = req.body || {};

        const userLat = Number(lat);
        const userLng = Number(lng);
        const userAccuracyM = Number(accuracyM || 0);

        if (!req.staff?.staffId) {
            return res.status(401).json({ message: "Invalid token" });
        }

        if (!selfieUrl || String(selfieUrl).trim() === "") {
            return res.status(400).json({ message: "Selfie is required for check-in." });
        }

        if (!Number.isFinite(userLat) || !Number.isFinite(userLng)) {
            return res.status(400).json({ message: "Valid lat/lng required" });
        }

        if (!siteId) {
            return res.status(400).json({ message: "siteId is required" });
        }

        if (!Number.isFinite(userAccuracyM) || userAccuracyM <= 0) {
            return res.status(400).json({ message: "Valid GPS accuracy is required" });
        }

        if (userAccuracyM > MAX_ALLOWED_ACCURACY_M) {
            return res.status(400).json({
                code: "LOW_GPS_ACCURACY",
                message: `GPS accuracy is weak (${Math.round(
                    userAccuracyM
                )}m). Please move to open area and try again.`,
            });
        }

        const staff = await Staff.findById(req.staff.staffId);
        if (!staff) {
            return res.status(404).json({ message: "Staff not found" });
        }

        if (!staff.defaultShiftId) {
            return res
                .status(400)
                .json({ message: "Default shift not configured for this staff." });
        }

        const shift = await StaffShift.findById(staff.defaultShiftId);
        if (!shift) {
            return res
                .status(400)
                .json({ message: "Selected default shift is missing or invalid." });
        }

        const windowStatus = buildAttendanceWindowStatus(shift);

        if (!windowStatus.canCheckIn) {
            return res.status(403).json({
                success: false,
                code: "CHECK_IN_WINDOW_CLOSED",
                message: `Check-in is allowed only between ${windowStatus.checkInStartLabel} and ${windowStatus.checkInEndLabel}. Current time is ${windowStatus.currentTimeLabel}.`,
                attendanceWindow: windowStatus,
            });
        }

        const dateKey = getISTDateKey();

        const existing = await StaffAttendance.findOne({
            staffId: staff._id,
            dateKey,
        });

        if (existing?.checkInAt) {
            return res.status(400).json({ message: "Already checked in today." });
        }

        const selectedLocationDoc = await AttendanceLocation.findById(siteId).lean();

        if (!selectedLocationDoc) {
            return res.status(404).json({ message: "Selected attendance location not found." });
        }

        if (selectedLocationDoc.isActive === false) {
            return res.status(400).json({ message: "Selected attendance location is inactive." });
        }

        const selectedLocation = normalizeSelectedLocation(
            selectedLocationDoc,
            userLat,
            userLng
        );

        if (!selectedLocation) {
            return res
                .status(400)
                .json({ message: "Selected attendance location has invalid coordinates." });
        }

        const nowMin = getISTMinutesNow();
        const openFrom =
            Number(shift.shiftStartMin || 0) - Number(shift.checkInEarlyWindowMin || 0);
        const openUntil =
            Number(shift.shiftStartMin || 0) + Number(shift.checkInLateGraceMin || 0);

        if (nowMin < openFrom || nowMin > openUntil) {
            return res.status(400).json({
                code: "SHIFT_WINDOW_CLOSED",
                message: "Check-in is allowed only within the configured shift check-in window.",
            });
        }

        if (!selectedLocation.withinRange) {
            return res.status(400).json({
                code: "OUTSIDE_RADIUS",
                message: `You are outside the allowed radius. Current distance is ${selectedLocation.distanceM}m and allowed radius is ${selectedLocation.radiusM}m.`,
                location: selectedLocation,
            });
        }

        const attendance = await StaffAttendance.create({
            staffId: staff._id,
            dateKey,
            siteId: selectedLocation._id,
            activeSiteId: selectedLocation._id,
            shiftId: shift._id,
            checkInAt: new Date(),
            checkInGeo: {
                lat: userLat,
                lng: userLng,
                accuracyM: userAccuracyM,
                distanceM: selectedLocation.distanceM,
                radiusM: selectedLocation.radiusM,
                withinRange: true,
                source: "MOBILE",
            },
            checkInSelfieUrl: selfieUrl,
            checkInSelfieCapturedAt: new Date(),
            flags: [],
        });

        const populated = await StaffAttendance.findById(attendance._id)
            .populate("siteId")
            .populate("shiftId");

        return res.json({
            success: true,
            attendance: populated,
            location: selectedLocation,
        });
    } catch (err) {
        console.error("checkInStaff error:", err);
        return res.status(500).json({ message: err.message });
    }
};

export const checkOutStaff = async (req, res) => {
    try {
        const { lat, lng, accuracyM, selfieUrl } = req.body || {};

        const userLat = Number(lat);
        const userLng = Number(lng);
        const userAccuracyM = Number(accuracyM || 0);

        if (!req.staff?.staffId) {
            return res.status(401).json({ message: "Invalid token" });
        }

        if (!selfieUrl || String(selfieUrl).trim() === "") {
            return res.status(400).json({
                message: "Selfie is required for check-out.",
            });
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
                message: `GPS accuracy is weak (${Math.round(
                    userAccuracyM
                )}m). Please move to open area and try again.`,
            });
        }

        const dateKey = getISTDateKey();

        const attendance = await StaffAttendance.findOne({
            staffId: req.staff.staffId,
            dateKey,
        }).populate("shiftId");

        if (!attendance || !attendance.checkInAt) {
            return res.status(400).json({ message: "Check-in required first." });
        }

        if (attendance.checkOutAt) {
            return res.status(400).json({ message: "Already checked out today." });
        }

        const nowMin = getISTMinutesNow();

        const shiftEndMin = Number(attendance.shiftId?.shiftEndMin || 0);
        const checkOutLateWindowMin = Number(
            attendance.shiftId?.checkOutLateWindowMin || 45
        );

        if (nowMin < shiftEndMin) {
            return res.status(400).json({
                code: "CHECKOUT_TOO_EARLY",
                message: "Check-out is not allowed before shift end time.",
            });
        }

        const checkOutAllowedUntil = shiftEndMin + checkOutLateWindowMin;

        if (nowMin > checkOutAllowedUntil) {
            return res.status(400).json({
                code: "CHECKOUT_WINDOW_CLOSED",
                message: "Check-out window has closed for this shift.",
            });
        }

        const site = await AttendanceLocation.findById(
            attendance.activeSiteId || attendance.siteId
        );

        const windowStatus = buildAttendanceWindowStatus(attendance.shiftId);

        if (!windowStatus.canCheckOut) {
            return res.status(403).json({
                success: false,
                code: "CHECK_OUT_WINDOW_CLOSED",
                message:
                    "Your allowed check-out grace period is over. Please contact your site admin or project manager for manual attendance approval.",
                attendanceWindow: windowStatus,
            });
        }

        if (!site) {
            return res.status(404).json({
                message: "Active attendance location not found.",
            });
        }

        const coords = resolveLocationCoordinates(site);

        if (!coords) {
            return res.status(400).json({
                message: "Attendance location coordinates are invalid.",
            });
        }

        const radiusM = Number(site.radiusM || DEFAULT_RADIUS_M);
        const distanceM = haversineMeters(
            userLat,
            userLng,
            coords.lat,
            coords.lng
        );

        const withinRadius = distanceM <= radiusM;

        attendance.checkOutAt = new Date();
        attendance.checkOutGeo = {
            lat: userLat,
            lng: userLng,
            accuracyM: userAccuracyM,
            distanceM: Math.round(distanceM),
            radiusM,
            withinRange: withinRadius,
            source: "MOBILE",
        };

        attendance.checkoutType = withinRadius ? "NORMAL" : "OUTSIDE_RADIUS";
        attendance.checkOutSelfieUrl = selfieUrl;
        attendance.checkOutSelfieCapturedAt = new Date();

        const workedMinutes = Math.max(
            0,
            Math.round(
                (new Date(attendance.checkOutAt).getTime() -
                    new Date(attendance.checkInAt).getTime()) / 60000
            )
        );

        attendance.workedMinutes = workedMinutes;

        if (workedMinutes >= Number(attendance.shiftId?.minFullDayMinutes || 480)) {
            attendance.attendanceStatus = "PRESENT";
        } else if (
            workedMinutes >= Number(attendance.shiftId?.minHalfDayMinutes || 240)
        ) {
            attendance.attendanceStatus = "HALF_DAY";
        } else {
            attendance.attendanceStatus = "ABSENT";
        }

        await attendance.save();

        const populated = await StaffAttendance.findById(attendance._id)
            .populate("siteId")
            .populate("activeSiteId")
            .populate("shiftId");

        return res.json({
            success: true,
            attendance: populated,
        });
    } catch (err) {
        console.error("checkOutStaff error:", err);
        return res.status(500).json({ message: err.message });
    }
};
