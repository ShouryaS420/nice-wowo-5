// controllers/AttendanceVendorController.js
import mongoose from "mongoose";
import AttendanceLocation from "../models/AttendanceLocation.js";
import AttendanceSession from "../models/AttendanceSession.js";
import WorkerJob from "../models/intelligence/WorkerJob.js";
import WorkerSiteAttendance from "../models/intelligence/WorkerSiteAttendance.js";
import VendorUsers from "../models/VendorUsers.js";
import { haversineMeters, toDateKey } from "../utils/geo.js";
import { upsertWorkerWorkDayFromAttendance } from "../services/workerWorkDayService.js";
import { getISTDateKey, sendVendorNotification } from "../services/vendorNotificationService.js";
import { repairWorkerJobAttendanceLocation } from "../services/intelligence/workerJobAttendance.service.js";
import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../models/executionJobs/ExecutionJobAssignment.js";
import { evaluateExecutionJobCheckIn, resolveExecutionJobAttendanceContract } from "../services/executionJobs/executionJobAttendancePolicy.service.js";
import { resolveAuthorizedAttendanceLocation, resolveNearestAttendanceLocations } from "../services/attendanceAuthorizedLocation.service.js";
import { syncAttendanceWindowFromSession } from "../services/attendanceWindows/workerAttendanceWindow.service.js";

/**
 * Phase 3 (Emergency Checkout + Supervisor Approval)
 *
 * ✅ Keep Phase 2 windows:
 *    - New check-in at 06:00–07:59 => SHIFT_07_19 (07:00–19:00)
 *    - New check-in at 08:00–10:00 => SHIFT_09_18 (09:00–18:00)
 *    - legacy SHIFT_10_18 remains readable
 *    - NORMAL checkout window: end → end+150 mins
 *
 * ✅ Add Emergency Checkout:
 *    - worker can request early checkout any time AFTER check-in
 *    - marks checkoutType=EMERGENCY, emergency.requested=true
 *    - if policy requires approval => approval.status=PENDING
 *    - supervisor/admin approves/rejects later
 *
 * ✅ Add endpoints:
 *    - POST /vendor/attendance/checkout/emergency
 *    - GET  /vendor/attendance/emergency/pending   (for supervisor dashboard)
 *    - POST /vendor/attendance/emergency/decision  (approve/reject)
 *
 * Notes:
 * - Phase 3 does NOT change switch-site rules.
 * - For payroll/day status: we set dayStatus=HALF when emergency is approved (as you requested).
 */

// ------------------
// helpers
// ------------------
const ATTENDANCE_TIME_BYPASS =
    process.env.NODE_ENV !== "production" &&
    ["1", "true", "yes", "on"].includes(
        String(process.env.ATTENDANCE_TIME_BYPASS || "").trim().toLowerCase()
    );

const num = (v) => {
    const n = typeof v === "string" ? Number(v.trim()) : Number(v);
    return Number.isFinite(n) ? n : null;
};

const minutesFromHHMM = (hhmm) => {
    if (!hhmm) return null;
    const [h, m] = String(hhmm).split(":").map((x) => parseInt(x, 10));
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
};

const minutesNowIST = () => {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).formatToParts(new Date());

    const h = Number(parts.find((p) => p.type === "hour")?.value);
    const m = Number(parts.find((p) => p.type === "minute")?.value);

    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h * 60 + m;
};

const pad2 = (n) => String(n).padStart(2, "0");

const hhmmFromMinutes = (mins) => {
    if (mins == null) return null;
    let m = mins % (24 * 60);
    if (m < 0) m += 24 * 60;
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return `${pad2(h)}:${pad2(mm)}`;
};

const isNowWithinWindow = (nowMins, win) => {
    if (nowMins == null || !win) return false;
    return nowMins >= win.openMins && nowMins <= win.closeMins;
};

const windowText = (win) => {
    if (!win) return "";
    return `${win.openHHMM}–${win.closeHHMM}`;
};

const pushFlag = (flags, f) => {
    if (!f) return flags;
    if (!flags.includes(f)) flags.push(f);
    return flags;
};

const pointInPolygon = (lat, lng, polygon = []) => {
    if (!Array.isArray(polygon) || polygon.length < 3) return false;

    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = Number(polygon[i].lat);
        const yi = Number(polygon[i].lng);
        const xj = Number(polygon[j].lat);
        const yj = Number(polygon[j].lng);

        const intersect =
            yi > lng !== yj > lng && lat < ((xj - xi) * (lng - yi)) / (yj - yi + 0.0) + xi;

        if (intersect) inside = !inside;
    }
    return inside;
};

const withinLocationRadius = ({ lat, lng, loc }) => {
    const lLat = num(loc?.lat);
    const lLng = num(loc?.lng);
    const radiusM = num(loc?.radiusM) ?? 150;

    if (lLat == null || lLng == null) return { distanceM: null, radiusM, within: false };

    const distanceM = haversineMeters(lat, lng, lLat, lLng);
    return { distanceM, radiusM, within: distanceM <= radiusM };
};

const getAssignedJobSite = (job) => {
    const assignedSite = job?.assignedSite || {};
    const assignedLoc = job?.assignedAttendanceLocation || {};
    const siteSnapshot = job?.siteSnapshot || {};

    const latitude = num(assignedSite.latitude ?? assignedLoc.lat ?? siteSnapshot.latitude);
    const longitude = num(assignedSite.longitude ?? assignedLoc.lng ?? siteSnapshot.longitude);
    const radiusM = num(assignedSite.radiusMeters ?? assignedLoc.radiusM) ?? 100;

    return {
        latitude,
        longitude,
        radiusM,
        locationId: assignedLoc.locationId || null,
        name: assignedSite.name || assignedLoc.name || job?.title || "Assigned site",
        address: assignedSite.address || assignedLoc.address || siteSnapshot.address || "",
    };
};

async function ensureWorkerJobAttendanceLocationId(workerJobId) {
    if (!workerJobId || !mongoose.Types.ObjectId.isValid(String(workerJobId))) return null;

    let job = await WorkerJob.findById(workerJobId);
    if (!job) return null;

    const currentLocationId = job.assignedAttendanceLocation?.locationId || null;
    if (currentLocationId) {
        const existing = await AttendanceLocation.findOne({ _id: currentLocationId, isActive: true }).lean();
        if (existing?._id) return existing._id;
    }

    await repairWorkerJobAttendanceLocation(job._id);
    job = await WorkerJob.findById(workerJobId).lean();
    return job?.assignedAttendanceLocation?.locationId || null;
}

async function resolveWorkerJobForAttendance({ vendorId, workerJobId, locationId, lat, lng, expectedStatuses }) {
    if (!workerJobId) return { job: null, assigned: null, distanceM: null, err: null };

    if (!mongoose.Types.ObjectId.isValid(String(workerJobId))) {
        return { job: null, err: { status: 400, message: "Invalid workerJobId." } };
    }

    const job = await WorkerJob.findOne({
        _id: workerJobId,
        workerId: vendorId,
        isActive: true,
    });

    if (!job) {
        return { job: null, err: { status: 404, message: "Assigned worker job not found." } };
    }

    const allowedStatuses = Array.isArray(expectedStatuses)
        ? expectedStatuses.map((s) => String(s).toUpperCase())
        : expectedStatuses
            ? [String(expectedStatuses).toUpperCase()]
            : [];

    const currentStatus = String(job.status || "").toUpperCase();
    const movement = job.opsMovement || {};
    const movementStage = String(movement.currentStage || "").toUpperCase();
    const isOpsQrGatedJob = Boolean(
        movement.readinessTaskId ||
        movement.stationGroupId ||
        movement.dispatchPlanId ||
        movement.transportTripId ||
        movement.stationVerifiedAt ||
        movement.boardingVerifiedAt ||
        movement.labourLeftStationAt ||
        movement.droppedAtSiteAt ||
        movement.supervisorSiteVerifiedAt
    );
    const siteCheckInUnlocked = Boolean(
        !isOpsQrGatedJob ||
        job.ui?.canMarkReached ||
        movement.siteCheckInUnlockedAt ||
        movementStage === "SITE_VERIFIED_BY_SUPERVISOR"
    );

    if (workerJobId && !siteCheckInUnlocked && !["CHECKED_IN", "WORK_STARTED", "CHECKED_OUT", "DAY_COMPLETED", "WORK_COMPLETED"].includes(currentStatus)) {
        return {
            job: null,
            err: {
                status: 403,
                message: "Supervisor Site Pass scan is required before check-in.",
                meta: { currentStage: movementStage || "READY_PENDING", requiredStage: "SITE_VERIFIED_BY_SUPERVISOR" },
            },
        };
    }

    if (allowedStatuses.length && !allowedStatuses.includes(currentStatus)) {
        return {
            job: null,
            err: {
                status: 409,
                message:
                    allowedStatuses.includes("ASSIGNED")
                        ? "This work cannot start check-in now."
                        : "Worker job is not in the required state.",
            },
        };
    }

    if (!job.assignedAttendanceLocation?.locationId) {
        await repairWorkerJobAttendanceLocation(job._id);
        const refreshed = await WorkerJob.findById(job._id);
        if (refreshed) {
            job.assignedSite = refreshed.assignedSite;
            job.assignedAttendanceLocation = refreshed.assignedAttendanceLocation;
        }
    }

    const assigned = getAssignedJobSite(job);

    if (assigned.locationId && locationId && String(assigned.locationId) !== String(locationId)) {
        return {
            job: null,
            err: { status: 403, message: "Selected attendance site does not match this assigned work site." },
        };
    }

    if (assigned.latitude == null || assigned.longitude == null) {
        return {
            job: null,
            err: { status: 409, message: "Assigned site GPS is missing for this work. Contact supervisor." },
        };
    }

    const distanceM = haversineMeters(lat, lng, assigned.latitude, assigned.longitude);
    const roundedDistance = Number.isFinite(distanceM) ? Math.round(distanceM) : null;

    if (roundedDistance == null || roundedDistance > assigned.radiusM) {
        return {
            job: null,
            err: {
                status: 403,
                message: `You are ${roundedDistance ?? "outside"}m away from the assigned site. Reach within ${assigned.radiusM}m to continue.`,
                meta: { distanceM: roundedDistance, radiusM: assigned.radiusM },
            },
        };
    }

    return { job, assigned, distanceM: roundedDistance, err: null };
}

// ------------------
// Phase 2 shift master + windows
// ------------------
const SHIFT_MASTER = {
    SHIFT_07_19: { startHHMM: "07:00", endHHMM: "19:00" },
    SHIFT_09_18: { startHHMM: "09:00", endHHMM: "18:00" },
    SHIFT_10_18: { startHHMM: "10:00", endHHMM: "18:00" }, // legacy
};

function resolveShiftForVendor(vendor, forcedType = null) {
    const type = forcedType || vendor?.payroll?.shiftType || "SHIFT_09_18";
    const base = SHIFT_MASTER[type] || SHIFT_MASTER.SHIFT_09_18;

    const lunchStartHHMM = vendor?.payroll?.lunchStart || "13:00";
    const lunchEndHHMM = vendor?.payroll?.lunchEnd || "14:00";

    const policy = vendor?.attendancePolicy || {};
    const graceInEarlyMins = Number(policy.graceInEarlyMins ?? 60);
    const graceInLateMins = Number(policy.graceInLateMins ?? 60);
    const earlyCheckoutGraceMins = Number(policy.earlyCheckoutGraceMins ?? 10);
    const graceOutLateMins = Number(policy.graceOutLateMins ?? 150);

    return {
        type,
        startHHMM: base.startHHMM,
        endHHMM: base.endHHMM,
        lunchStartHHMM,
        lunchEndHHMM,
        policyVersion: policy.policyVersion || "ATTENDANCE_POLICY_V2",
        graceInEarlyMins,
        graceInLateMins,
        earlyCheckoutGraceMins,
        graceOutLateMins,
        deductionMode: policy.deductionMode || "PROPORTIONAL_MINUTES",
        overtimeMode: policy.overtimeMode || "APPROVAL_REQUIRED",
    };
}

function computeCheckInWindowByShift(shift) {
    const startM = minutesFromHHMM(shift.startHHMM);
    if (startM == null) return null;

    const openM = startM - Number(shift.graceInEarlyMins ?? 60);
    const closeM = startM + Number(shift.graceInLateMins ?? 60);
    return {
        openMins: openM,
        closeMins: closeM,
        openHHMM: hhmmFromMinutes(openM),
        closeHHMM: hhmmFromMinutes(closeM),
    };
}

function getAutomaticCheckInShift(vendor, nowMins) {
    const sevenShift = {
        ...resolveShiftForVendor(vendor, "SHIFT_07_19"),
        graceInEarlyMins: 60,
        graceInLateMins: 60,
        policyVersion: "ATTENDANCE_POLICY_V2",
    };
    const nineShift = {
        ...resolveShiftForVendor(vendor, "SHIFT_09_18"),
        graceInEarlyMins: 60,
        graceInLateMins: 60,
        policyVersion: "ATTENDANCE_POLICY_V2",
    };
    const sevenWindow = computeCheckInWindowByShift(sevenShift);
    const nineWindow = computeCheckInWindowByShift(nineShift);

    // Explicit non-overlapping boundary: 08:00 starts the 09:00–18:00 shift window.
    if (nowMins >= sevenWindow.openMins && nowMins < nineWindow.openMins) {
        return { shift: sevenShift, window: sevenWindow };
    }
    if (nowMins >= nineWindow.openMins && nowMins <= nineWindow.closeMins) {
        return { shift: nineShift, window: nineWindow };
    }
    return { shift: null, window: null, windows: { SHIFT_07_19: sevenWindow, SHIFT_09_18: nineWindow } };
}

function getDisplayShiftForCurrentTime(vendor, nowMins) {
    const automatic = getAutomaticCheckInShift(vendor, nowMins);
    if (automatic.shift) return automatic;

    // Before 08:00 show the first window; after that show the second window.
    const fallbackType = nowMins < minutesFromHHMM("08:00") ? "SHIFT_07_19" : "SHIFT_09_18";
    const shift = resolveShiftForVendor(vendor, fallbackType);
    return { shift, window: computeCheckInWindowByShift(shift), windows: automatic.windows };
}

function computeCheckOutWindow(shift) {
    const endM = minutesFromHHMM(shift.endHHMM);
    if (endM == null) return null;

    const openM = endM - Number(shift.earlyCheckoutGraceMins ?? 0);
    const closeM = endM + (num(shift.graceOutLateMins) ?? 10);

    return {
        openMins: openM,
        closeMins: closeM,
        openHHMM: hhmmFromMinutes(openM),
        closeHHMM: hhmmFromMinutes(closeM),
    };
}

// ------------------
// Phase 3: Emergency policy helpers
// ------------------
const mustRequireAssignment = (vendor) => vendor?.attendancePolicy?.requireAssignment !== false;

const isSupervisor = (vendor) => {
    const role = String(vendor?.role || "").toLowerCase();
    // adjust to your actual role names
    return role.includes("supervisor") || role.includes("site_supervisor") || role.includes("admin");
};

function ymKeyIST(d = new Date()) {
    // YYYY-MM (IST)
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
    }).formatToParts(d);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    return `${y}-${m}`;
}

async function countEmergencyUsedThisMonth({ vendorId }) {
    const k = ymKeyIST(new Date());
    const start = new Date(`${k}-01T00:00:00.000Z`); // range is fuzzy with Z, but good enough as we filter by dateKey too below
    // Better: count by dateKey prefix "YYYY-MM"
    const prefix = k; // dateKey is YYYY-MM-DD (IST)
    return AttendanceSession.countDocuments({
        vendorId,
        checkoutType: "EMERGENCY",
        "approval.status": "APPROVED",
        dateKey: { $regex: `^${prefix}-` },
    });
}

function getEmergencyLimit(vendor) {
    const limit = num(vendor?.attendancePolicy?.emergencyMonthlyLimit);
    return limit != null ? limit : 2;
}

function isEmergencyAllowedByPolicy(vendor) {
    return vendor?.attendancePolicy?.allowEmergencyCheckout !== false;
}

function requireApprovalForEmergency(vendor) {
    return vendor?.attendancePolicy?.requireSupervisorApprovalForEmergency !== false;
}

// Resolve location securely (project scope)
async function resolveLocationForVendor({ vendor, locationId }) {
    const projectId = vendor?.projectId ?? null;

    if (!locationId) {
        return {
            loc: null,
            err: { status: 400, message: "locationId is required (select your site/plot)." },
        };
    }

    const projectScope =
        projectId != null
            ? { projectId: String(projectId) }
            : { $or: [{ projectId: null }, { projectId: { $exists: false } }] };

    const loc = await AttendanceLocation.findOne({
        _id: locationId,
        isActive: true,
        ...projectScope,
    }).lean();

    if (!loc) {
        return { loc: null, err: { status: 400, message: "Invalid location for your project." } };
    }

    if (loc.type === "COMMUNITY") {
        return { loc: null, err: { status: 400, message: "Please select a Plot/Site (not Community)." } };
    }

    return { loc, err: null };
}

function computeDistanceMeta({ lat, lng, loc }) {
    const nLat = num(lat);
    const nLng = num(lng);
    if (nLat == null || nLng == null) {
        return { distanceM: null, radiusM: null, within: false, geoMissing: true };
    }

    const lLat = num(loc?.lat);
    const lLng = num(loc?.lng);
    const radiusM = num(loc?.radiusM) ?? 150;

    // ✅ If location doesn't have coordinates, it's not enforceable
    if (lLat == null || lLng == null) {
        return { distanceM: null, radiusM, within: false, geoMissing: true };
    }

    const distanceM = haversineMeters(nLat, nLng, lLat, lLng);
    const dist = Number.isFinite(distanceM) ? Math.round(distanceM) : null;

    return {
        distanceM: dist,
        radiusM,
        within: dist != null ? dist <= radiusM : false,
        geoMissing: false,
    };
}

async function pushToMe(vendorId, { type, title, body, data = {}, cooldownMinutes = 30, maxPerDay = 1, meta = {} }) {
    if (!vendorId) return;

    const dateKey = getISTDateKey();

    try {
        await sendVendorNotification({
            vendorId,
            type,
            title,
            body,
            data,
            dateKey,
            cooldownMinutes,
            maxPerDay,
            meta,
        });
    } catch (e) {
        console.error("[PUSH] pushToMe failed:", e?.message || e);
    }
}

// ------------------
// endpoints (existing)
// ------------------
export const getMeAttendanceConfig = async (req, res) => {
    const vendorId = req.vendor?._id;

    const vendor = await VendorUsers.findById(vendorId).populate("assignedLocationIds").lean();
    if (!vendor) return res.status(404).json({ success: false, message: "User not found" });

    const assigned = (vendor.assignedLocationIds || []).filter((l) => l && l.isActive);

    const plotItems = assigned.filter((l) => l.type === "PLOT");
    const communityIds = [
        ...new Set(
            plotItems.map((p) => (p.parentCommunityId ? String(p.parentCommunityId) : "")).filter(Boolean)
        ),
    ];

    const communities = communityIds.length
        ? await AttendanceLocation.find({ _id: { $in: communityIds }, isActive: true }).lean()
        : [];

    const groupedCommunities = communities.map((c) => ({
        _id: c._id,
        type: c.type,
        name: c.name,
        address: c.address,
        lat: c.lat,
        lng: c.lng,
        radiusM: c.radiusM,
        polygon: c.polygon || [],
        plots: plotItems
            .filter((p) => String(p.parentCommunityId || "") === String(c._id))
            .map((p) => ({
                _id: p._id,
                type: p.type,
                name: p.name,
                plotNo: p.plotNo || "",
                address: p.address,
                lat: p.lat,
                lng: p.lng,
                radiusM: p.radiusM,
                parentCommunityId: p.parentCommunityId,
            })),
    }));

    const standalone = assigned
        .filter((l) => {
            if (l.type === "OFFICE" || l.type === "SITE") return true;
            if (l.type === "PLOT" && !l.parentCommunityId) return true;
            if (l.type === "COMMUNITY") return true;
            return false;
        })
        .map((l) => ({
            _id: l._id,
            type: l.type,
            name: l.name,
            plotNo: l.plotNo || "",
            parentCommunityId: l.parentCommunityId || null,
            address: l.address,
            lat: l.lat,
            lng: l.lng,
            radiusM: l.radiusM,
            polygon: l.polygon || [],
            isActive: l.isActive,
        }));

    return res.json({
        success: true,
        vendor: {
            _id: vendor._id,
            username: vendor.username,
            mobile: vendor.mobile,
            role: vendor.role,
            department: vendor.department,
            projectId: vendor.projectId || null,
            isRestricted: !!vendor.isRestricted,
            restrictionReason: vendor.restrictionReason || "",
            payroll: vendor.payroll || {},
            attendancePolicy: vendor.attendancePolicy || {},
            assignedLocations: standalone,
            assignedCommunities: groupedCommunities,
        },
    });
};

export const getToday = async (req, res) => {
    const vendorId = req.vendor?._id;
    const todayKey = toDateKey(new Date());

    const nowMins = minutesNowIST();

    const sessions = await AttendanceSession.find({ vendorId, dateKey: todayKey }).sort({ sessionNo: -1 }).lean();
    const openSession = sessions.find((s) => s.status === "OPEN") || null;
    const latest = sessions[0] || null;

    const automaticCheckIn = getDisplayShiftForCurrentTime(req.vendor, nowMins);
    const shift = openSession?.shift || automaticCheckIn.shift;
    const checkInWin = automaticCheckIn.window;
    const checkOutWin = computeCheckOutWindow(openSession?.shift || shift);

    // --- resolve active location/community for UI ---
    let activeLocation = null;
    let activeCommunity = null;

    const srcSession = openSession || latest || null;
    const activeLocationId =
        srcSession?.activeLocationId || srcSession?.checkIn?.locationId || null;

    if (activeLocationId) {
        const loc = await AttendanceLocation.findById(activeLocationId)
            .select("_id type name address plotNo parentCommunityId lat lng radiusM polygon polygons markers isActive")
            .lean();

        if (loc) {
            activeLocation = {
                _id: loc._id,
                type: loc.type,
                name: loc.name,
                address: loc.address || "",
                plotNo: loc.plotNo || "",
                parentCommunityId: loc.parentCommunityId || null,
                lat: loc.lat,
                lng: loc.lng,
                radiusM: Number(loc.radiusM || 150),
                polygon: Array.isArray(loc.polygon) ? loc.polygon : [],
                polygons: Array.isArray(loc.polygons) ? loc.polygons : [],
                markers: Array.isArray(loc.markers) ? loc.markers : [],
                isActive: loc.isActive !== false,
            };

            const communityId =
                srcSession?.activeCommunityId || loc.parentCommunityId || null;

            if (communityId) {
                const comm = await AttendanceLocation.findById(communityId)
                    .select("_id type name address lat lng radiusM polygon polygons markers isActive")
                    .lean();

                if (comm) {
                    activeCommunity = {
                        _id: comm._id,
                        type: comm.type,
                        name: comm.name,
                        address: comm.address || "",
                        lat: comm.lat,
                        lng: comm.lng,
                        radiusM: Number(comm.radiusM || 150),
                        polygon: Array.isArray(comm.polygon) ? comm.polygon : [],
                        polygons: Array.isArray(comm.polygons) ? comm.polygons : [],
                        markers: Array.isArray(comm.markers) ? comm.markers : [],
                        isActive: comm.isActive !== false,
                    };
                }
            }
        }
    }

    let activeExecutionJob = null;
    if (srcSession?.executionJob?.executionJobId) {
        const executionJob = await ExecutionJob.findById(srcSession.executionJob.executionJobId)
            .select("_id jobCode title status siteId workLocation geoLocation quantity target paymentConfig attendanceConfig")
            .lean();
        if (executionJob) {
            activeExecutionJob = {
                _id: executionJob._id,
                jobCode: executionJob.jobCode || "",
                title: executionJob.title || "",
                status: executionJob.status,
                siteId: executionJob.siteId || null,
                workLocation: executionJob.workLocation || null,
                geoLocation: executionJob.geoLocation || null,
                quantity: executionJob.quantity || null,
                target: executionJob.target || null,
                paymentType: executionJob.paymentConfig?.paymentType || srcSession.executionJob.paymentType || "",
                checkInRequired: executionJob.attendanceConfig?.checkInRequired !== false,
                geofenceRequired: executionJob.attendanceConfig?.geofenceRequired !== false,
                assignmentId: srcSession.executionJob.assignmentId || null,
                checkInSource: srcSession.executionJob.checkInSource || "",
                checkOutSource: srcSession.executionJob.checkOutSource || "",
            };
        }
    }

    // Phase 3: expose emergency capability + remaining count
    let emergencyRemaining = null;
    if (isEmergencyAllowedByPolicy(req.vendor)) {
        const limit = getEmergencyLimit(req.vendor);
        const used = await countEmergencyUsedThisMonth({ vendorId });
        emergencyRemaining = Math.max(0, limit - used);
    }

    return res.json({
        success: true,
        dateKey: todayKey,
        session: openSession || latest || null,
        openSession,
        sessions,
        activeLocation,      // ✅ NEW
        activeCommunity,     // ✅ NEW
        activeExecutionJob,
        latestEarning: latest?.settlement
            ? {
                ...latest.settlement,
                sessionId: latest?._id || null,
                dateKey: latest?.dateKey || todayKey,
                attendanceContext: latest?.attendanceContext || "NORMAL",
                executionJobId: latest?.executionJob?.executionJobId || null,
            }
            : null,
        policy: {
            shift,
            requireAssignment: mustRequireAssignment(req.vendor),
            geofenceBlocking: false,
            emergency: {
                allow: isEmergencyAllowedByPolicy(req.vendor),
                requireApproval: requireApprovalForEmergency(req.vendor),
                monthlyLimit: getEmergencyLimit(req.vendor),
                remainingThisMonth: emergencyRemaining,
            },
        },
        ui: {
            nowHHMM: hhmmFromMinutes(nowMins),
            canCheckInNow: ATTENDANCE_TIME_BYPASS || !!getAutomaticCheckInShift(req.vendor, nowMins).shift,
            canCheckoutNow: ATTENDANCE_TIME_BYPASS || isNowWithinWindow(nowMins, checkOutWin),
            checkInWindow: checkInWin ? { open: checkInWin.openHHMM, close: checkInWin.closeHHMM } : null,
            checkOutWindow: checkOutWin ? { open: checkOutWin.openHHMM, close: checkOutWin.closeHHMM } : null,
            attendanceTimeBypassActive: ATTENDANCE_TIME_BYPASS,
            // helper: show emergency button only if session OPEN + allowed
            canEmergencyCheckout: !!openSession && isEmergencyAllowedByPolicy(req.vendor),
        },
        journey: openSession?.journey || { status: "NONE" }
    });
};

// Nearby attendance sites: active job site first; normal assigned sites only when no active job exists.
export const getNearbyLocations = async (req, res) => {
    try {
        const vendorId = req.vendor?._id;
        const vendor = await VendorUsers.findById(vendorId).lean();
        if (!vendor) return res.status(401).json({ ok: false, message: "Unauthorized" });
        if (vendor.isActive === false) return res.status(403).json({ ok: false, message: "User is inactive" });

        const lat = Number(req.query.lat);
        const lng = Number(req.query.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            return res.status(400).json({ ok: false, message: "Invalid GPS coordinates" });
        }

        const limitRaw = Number(req.query.limit || 30);
        const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 30;
        const reqMax = Number(req.query.maxDistanceM || 20000);
        const maxDistanceM = Number.isFinite(reqMax) ? Math.min(Math.max(reqMax, 250), 20000) : 20000;

        const locations = await resolveNearestAttendanceLocations({
            vendor,
            latitude: lat,
            longitude: lng,
            maxDistanceM,
            limit,
        });

        // Keep the hierarchy expected by the worker app:
        // COMMUNITY -> child PLOT/SITE records, while ungrouped records remain
        // under `locations` ("Other locations"). A child must never appear in
        // both sections.
        const communityRows = locations.filter(
            (item) => String(item?.type || "").toUpperCase() === "COMMUNITY"
        );
        const childRows = locations.filter(
            (item) => item?.parentCommunityId
        );

        // A nearby child can be returned even when its community centre falls
        // outside the query limit. Fetch those missing parents so the UI can
        // still render the correct community card.
        const knownCommunityIds = new Set(
            communityRows.map((item) => String(item._id))
        );
        const missingParentIds = [...new Set(
            childRows
                .map((item) => item?.parentCommunityId)
                .filter(Boolean)
                .map(String)
                .filter((id) => !knownCommunityIds.has(id))
        )];

        if (missingParentIds.length) {
            const missingParents = await AttendanceLocation.find({
                _id: { $in: missingParentIds },
                type: "COMMUNITY",
                isActive: true,
            }).lean();

            for (const parent of missingParents) {
                const parentLat = Number(parent?.lat);
                const parentLng = Number(parent?.lng);
                communityRows.push({
                    _id: parent._id,
                    type: parent.type,
                    name: parent.name,
                    address: parent.address || "",
                    lat: parent.lat,
                    lng: parent.lng,
                    radiusM: parent.radiusM || 150,
                    distanceM:
                        Number.isFinite(parentLat) && Number.isFinite(parentLng)
                            ? Math.round(haversineMeters(lat, lng, parentLat, parentLng))
                            : null,
                    withinRange: null,
                    attendanceContext: "NORMAL",
                    authorizedContexts: [],
                });
            }
        }

        const childrenByCommunity = new Map();
        for (const child of childRows) {
            const parentId = String(child.parentCommunityId);
            const current = childrenByCommunity.get(parentId) || [];
            current.push(child);
            childrenByCommunity.set(parentId, current);
        }

        const communities = communityRows
            .map((community) => ({
                ...community,
                plots: (childrenByCommunity.get(String(community._id)) || [])
                    .sort(
                        (a, b) =>
                            (a.distanceM ?? Number.MAX_SAFE_INTEGER) -
                            (b.distanceM ?? Number.MAX_SAFE_INTEGER)
                    ),
            }))
            .filter((community) => community.plots.length > 0)
            .sort(
                (a, b) =>
                    (a.distanceM ?? Number.MAX_SAFE_INTEGER) -
                    (b.distanceM ?? Number.MAX_SAFE_INTEGER)
            );

        const standalone = locations
            .filter((item) => {
                const type = String(item?.type || "").toUpperCase();
                return type !== "COMMUNITY" && !item?.parentCommunityId;
            })
            .sort(
                (a, b) =>
                    (a.distanceM ?? Number.MAX_SAFE_INTEGER) -
                    (b.distanceM ?? Number.MAX_SAFE_INTEGER)
            );

        return res.json({
            ok: true,
            gps: { lat, lng },
            limit,
            maxDistanceM,
            authorizationMode: "NEAREST_ACTIVE_SITES",
            hasAssignedLocations: communities.length > 0 || standalone.length > 0,
            communities,
            locations: standalone,
        });
    } catch (e) {
        console.error(e);
        return res.status(500).json({ ok: false, message: e?.message || "Failed to fetch nearby attendance locations" });
    }
};

/**
 * CHECK-IN (Phase 2 time window enforced)
 */
export const checkIn = async (req, res) => {
    const vendorId = req.vendor?._id;
    const { lat, lng, accuracyM, source, locationId, selfieUrl, workerJobId, executionJobId } = req.body || {};

    const vendor = await VendorUsers.findById(vendorId).lean();
    if (!vendor) return res.status(404).json({ success: false, message: "User not found" });

    if (vendor.isRestricted) {
        return res.status(403).json({
            success: false,
            message: vendor.restrictionReason || "You are restricted by admin. Check-in blocked.",
        });
    }

    const nowMins = minutesNowIST();
    const automaticCheckIn = getAutomaticCheckInShift(vendor, nowMins);
    const bypassShift = ATTENDANCE_TIME_BYPASS
        ? resolveShiftForVendor(vendor, vendor?.payroll?.shiftType || "SHIFT_09_18")
        : null;
    const shift = automaticCheckIn.shift || bypassShift;
    const inWin = automaticCheckIn.window || (bypassShift ? computeCheckInWindowByShift(bypassShift) : null);

    if (!ATTENDANCE_TIME_BYPASS && (!shift || !inWin)) {
        return res.status(403).json({
            success: false,
            code: "CHECKIN_WINDOW_CLOSED",
            message: "Check-in is allowed from 06:00 to 08:00 for the 07:00–19:00 shift, or from 08:00 to 10:00 for the 09:00–18:00 shift.",
            meta: {
                nowHHMM: hhmmFromMinutes(nowMins),
                windows: automaticCheckIn.windows,
            },
        });
    }

    const nLat = num(lat);
    const nLng = num(lng);
    if (nLat == null || nLng == null) return res.status(400).json({ success: false, message: "Invalid lat/lng" });

    if (!selfieUrl || typeof selfieUrl !== "string" || selfieUrl.trim().length < 5) {
        return res.status(400).json({ success: false, message: "selfieUrl is required." });
    }

    const todayKey = toDateKey(new Date());

    const existingOpen = await AttendanceSession.findOne({ vendorId, dateKey: todayKey, status: "OPEN" }).lean();
    if (existingOpen) {
        return res.status(409).json({
            success: false,
            code: String(existingOpen?.executionJob?.executionJobId || "") === String(executionJobId || "")
                ? "ALREADY_CHECKED_IN_TO_JOB"
                : "ACTIVE_ATTENDANCE_ALREADY_EXISTS",
            message: "You are already checked-in. Please check-out first.",
            session: existingOpen,
        });
    }

    const rawAttendanceSource = String(
        source || (executionJobId ? "JOB_SCREEN" : workerJobId ? "WORKER_JOB" : "MOBILE")
    ).trim().toUpperCase();
    const normalizedSource = ["HOME", "JOB_SCREEN", "MOBILE", "WORKER_JOB", "SYSTEM"].includes(
        rawAttendanceSource
    )
        ? rawAttendanceSource
        : executionJobId
            ? "JOB_SCREEN"
            : workerJobId
                ? "WORKER_JOB"
                : "MOBILE";
    let executionJobCheck = null;
    let executionWorkerSnapshot = null;
    if (executionJobId) {
        executionJobCheck = await evaluateExecutionJobCheckIn({
            executionJobId,
            workerId: vendorId,
            latitude: nLat,
            longitude: nLng,
            source: normalizedSource,
        });
        if (!executionJobCheck.allowed) {
            return res.status(executionJobCheck.code === "OUTSIDE_JOB_GEOFENCE" ? 403 : 409).json({
                success: false,
                code: executionJobCheck.code,
                message: executionJobCheck.code === "OUTSIDE_JOB_GEOFENCE"
                    ? "You are outside the assigned Job location."
                    : "This Job cannot start attendance right now.",
                meta: {
                    distanceMeters: executionJobCheck.distanceMeters ?? null,
                    allowedRadiusMeters: executionJobCheck.allowedRadiusMeters ?? null,
                },
            });
        }
        executionWorkerSnapshot = (executionJobCheck.assignment?.workers || []).find(
            (item) => String(item?.workerId || "") === String(vendorId)
        ) || null;
    }

    let effectiveLocationId = locationId || null;
    if (executionJobId && !effectiveLocationId) {
        effectiveLocationId = executionJobCheck?.assignment?.attendanceBinding?.attendanceLocationId ||
            executionWorkerSnapshot?.acceptanceContext?.attendanceLocationId || null;
    }
    if (workerJobId && !effectiveLocationId) {
        effectiveLocationId = await ensureWorkerJobAttendanceLocationId(workerJobId);
    }

    const authorizedLocation = await resolveAuthorizedAttendanceLocation({
        vendor,
        locationId: effectiveLocationId,
        executionJobId: executionJobId || null,
        workerJobId: workerJobId || null,
    });
    if (!authorizedLocation.allowed) {
        return res.status(403).json({
            success: false,
            code: authorizedLocation.code,
            message: authorizedLocation.message,
        });
    }
    const loc = authorizedLocation.location;

    const workerJobCheck = await resolveWorkerJobForAttendance({
        vendorId,
        workerJobId,
        locationId: loc?._id,
        lat: nLat,
        lng: nLng,
        expectedStatuses: workerJobId ? ["ASSIGNED", "REACHED_SITE"] : null,
    });

    if (workerJobCheck.err) {
        return res.status(workerJobCheck.err.status).json({
            success: false,
            message: workerJobCheck.err.message,
            meta: workerJobCheck.err.meta || undefined,
        });
    }

    const dmeta = executionJobId
        ? {
            distanceM: executionJobCheck?.distanceMeters ?? null,
            radiusM: executionJobCheck?.allowedRadiusMeters ?? null,
            within: true,
        }
        : computeDistanceMeta({ lat: nLat, lng: nLng, loc });

    let activeCommunityId = null;
    if (loc?.type === "PLOT" && loc.parentCommunityId) activeCommunityId = loc.parentCommunityId;

    const now = new Date();
    const countToday = await AttendanceSession.countDocuments({ vendorId, dateKey: todayKey });
    const sessionNo = countToday + 1;

    const flags = [];
    const acc = num(accuracyM);
    if (acc != null && acc > 80) pushFlag(flags, "LOW_ACCURACY");

    const doc = await AttendanceSession.create({
        vendorId,
        dateKey: todayKey,
        sessionNo,
        checkInAt: now,
        status: "OPEN",
        durationMins: 0,
        flags,

        shift: {
            type: shift.type,
            startHHMM: shift.startHHMM,
            endHHMM: shift.endHHMM,
            lunchStartHHMM: shift.lunchStartHHMM,
            lunchEndHHMM: shift.lunchEndHHMM,
            graceInEarlyMins: shift.graceInEarlyMins,
            policyVersion: shift.policyVersion || "ATTENDANCE_POLICY_V2",
            legacyPayrollCode: shift.type === "SHIFT_07_19" ? "A" : "C",
            graceInLateMins: shift.graceInLateMins,
            earlyCheckoutGraceMins: shift.earlyCheckoutGraceMins,
            graceOutLateMins: shift.graceOutLateMins,
            deductionMode: shift.deductionMode,
            overtimeMode: shift.overtimeMode,
        },

        activeLocationId: loc?._id || null,
        activeCommunityId,
        attendanceContext: executionJobId ? "JOB" : "NORMAL",
        attendanceContextSnapshot: {
            policyVersion: shift.policyVersion || "ATTENDANCE_POLICY_V2",
            source: normalizedSource,
            executionJobId: executionJobId ? executionJobCheck.job._id : null,
            assignmentId: executionJobId ? executionJobCheck.assignment._id : null,
            workerPoolId: executionJobId ? executionJobCheck.assignment.workerPoolId || null : null,
            attendanceLocationId: loc?._id || null,
            resolvedAt: now,
        },
        executionJob: executionJobId
            ? {
                executionJobId: executionJobCheck.job._id,
                assignmentId: executionJobCheck.assignment._id,
                siteId: executionJobCheck.job.siteId || null,
                paymentType: executionJobCheck.job.paymentConfig?.paymentType || executionWorkerSnapshot?.paymentType || "",
                checkInSource: normalizedSource,
                geoLocation: executionJobCheck.contract?.geoLocation || null,
                workerRoleKey: executionWorkerSnapshot?.roleKey || "",
                workerRoleName: executionWorkerSnapshot?.roleName || "",
            }
            : null,
        workerJob: workerJobCheck.job
            ? {
                workerJobId: workerJobCheck.job._id,
                workOrderId: workerJobCheck.job.workOrderId || null,
                poolId: workerJobCheck.job.poolId || null,
                participationId: workerJobCheck.job.participationId || null,
                roleKey: workerJobCheck.job.roleKey || "",
                roleName: workerJobCheck.job.roleName || "",
                tradeKey: workerJobCheck.job.tradeKey || "",
            }
            : null,
        checkInSelfieUrl: selfieUrl.trim(),

        checkIn: {
            lat: nLat,
            lng: nLng,
            accuracyM: acc ?? undefined,
            locationId: loc?._id || undefined,
            distanceM: dmeta.distanceM ?? undefined,
            radiusM: dmeta.radiusM ?? undefined,
            withinRange: dmeta.within ?? undefined,
            source: executionJobId ? normalizedSource : (source || (workerJobId ? "WORKER_JOB" : "MOBILE")),
        },
    });

    if (executionJobId) {
        await ExecutionJobAssignment.updateOne(
            { _id: executionJobCheck.assignment._id, "workers.workerId": vendorId },
            {
                $set: {
                    status: "ACTIVE",
                    "workers.$.status": "ACCEPTED",
                    "workers.$.acceptedAt": executionWorkerSnapshot?.acceptedAt || now,
                    "workers.$.attendance.lastCheckInAt": now,
                    "workers.$.attendance.lastSessionId": doc._id,
                },
            }
        );
        if (executionJobCheck.job.status === "READY_TO_START") {
            await ExecutionJob.updateOne({ _id: executionJobCheck.job._id }, { $set: { status: "IN_PROGRESS" } });
        }
    }

    await syncAttendanceWindowFromSession(doc);

    if (workerJobCheck.job) {
        // Mark as Reached is committed only after selfie + main attendance check-in succeeds.
        workerJobCheck.job.status = "CHECKED_IN";
        workerJobCheck.job.reachedAt = workerJobCheck.job.reachedAt || now;
        workerJobCheck.job.siteReachedAt = workerJobCheck.job.siteReachedAt || now;
        workerJobCheck.job.reachedDistanceMeters = workerJobCheck.distanceM;
        workerJobCheck.job.reachedAccuracyM = acc ?? undefined;
        workerJobCheck.job.siteReachedLocation = {
            latitude: nLat,
            longitude: nLng,
            accuracy: acc ?? undefined,
        };
        workerJobCheck.job.startedAt = now;
        workerJobCheck.job.checkInAt = now;
        workerJobCheck.job.attendanceSessionId = doc._id;
        workerJobCheck.job.checkInSelfieUrl = selfieUrl.trim();
        workerJobCheck.job.workStartedLocation = {
            latitude: nLat,
            longitude: nLng,
            accuracy: acc ?? undefined,
        };
        await workerJobCheck.job.save();

        await WorkerSiteAttendance.findOneAndUpdate(
            { workerJobId: workerJobCheck.job._id },
            {
                $setOnInsert: {
                    workerJobId: workerJobCheck.job._id,
                    workerId: workerJobCheck.job.workerId,
                    workOrderId: workerJobCheck.job.workOrderId,
                    poolId: workerJobCheck.job.poolId || null,
                    participationId: workerJobCheck.job.participationId || null,
                    dateKey: todayKey,
                    isActive: true,
                },
                $set: {
                    status: "CHECKED_IN",
                    assignedSite: workerJobCheck.assigned || null,
                    reachedAt: workerJobCheck.job.reachedAt,
                    checkInAt: now,
                    attendanceSessionId: doc._id,
                    reachedLocation: {
                        latitude: nLat,
                        longitude: nLng,
                        accuracyM: acc ?? undefined,
                        capturedAt: now,
                    },
                    checkInLocation: {
                        latitude: nLat,
                        longitude: nLng,
                        accuracyM: acc ?? undefined,
                        capturedAt: now,
                    },
                    reachedDistanceMeters: workerJobCheck.distanceM,
                    checkInDistanceMeters: workerJobCheck.distanceM,
                    checkInSelfieUrl: selfieUrl.trim(),
                },
            },
            { upsert: true, new: true }
        );
    }

    await pushToMe(vendorId, {
        type: "ATTENDANCE_CHECKIN_SUCCESS",
        title: "Checked-in ✅",
        body: `Check-in recorded for today (${todayKey}).`,
        data: {
            type: "ATTENDANCE_CHECKIN_SUCCESS",
            dateKey: String(todayKey),
            sessionId: String(doc._id),
            locationId: loc?._id ? String(loc._id) : "",
            workerJobId: workerJobCheck.job ? String(workerJobCheck.job._id) : "",
            executionJobId: executionJobId ? String(executionJobId) : "",
        },
        cooldownMinutes: 2,
        maxPerDay: 10,
        meta: { sessionNo, shiftType: shift.type, source: executionJobId ? normalizedSource : (workerJobId ? "WORKER_JOB" : "MOBILE") },
    });

    return res.json({
        success: true,
        session: doc,
        executionJob: executionJobId
            ? {
                id: executionJobCheck.job._id,
                status: executionJobCheck.job.status === "READY_TO_START" ? "IN_PROGRESS" : executionJobCheck.job.status,
                assignmentId: executionJobCheck.assignment._id,
                paymentType: executionJobCheck.job.paymentConfig?.paymentType || "",
                attendanceSessionId: doc._id,
                checkInAt: now,
            }
            : null,
        workerJob: workerJobCheck.job
            ? {
                id: workerJobCheck.job._id,
                status: workerJobCheck.job.status,
                attendanceSessionId: doc._id,
                checkInAt: now,
            }
            : null,
        policy: {
            requireAssignment: mustRequireAssignment(vendor),
            geofenceBlocking: false,
            shift,
            checkInWindow: inWin ? { open: inWin.openHHMM, close: inWin.closeHHMM } : null,
        },
    });
};

/**
 * SWITCH SITE (unchanged)
 */
export const switchSite = async (req, res) => {
    const vendorId = req.vendor?._id;
    const { lat, lng, accuracyM, source, newLocationId, selfieUrl } = req.body || {};

    const vendor = await VendorUsers.findById(vendorId).lean();
    if (!vendor) return res.status(404).json({ success: false, message: "User not found" });

    if (vendor.isRestricted) {
        return res.status(403).json({
            success: false,
            message: vendor.restrictionReason || "You are restricted by admin. Switch blocked.",
        });
    }

    const nLat = num(lat);
    const nLng = num(lng);
    if (nLat == null || nLng == null) return res.status(400).json({ success: false, message: "Invalid lat/lng" });

    if (!newLocationId) return res.status(400).json({ success: false, message: "newLocationId is required." });

    if (!selfieUrl || typeof selfieUrl !== "string" || selfieUrl.trim().length < 5) {
        return res.status(400).json({ success: false, message: "selfieUrl is required." });
    }

    const todayKey = toDateKey(new Date());

    const session = await AttendanceSession.findOne({ vendorId, dateKey: todayKey, status: "OPEN" }).sort({
        checkInAt: -1,
    });
    if (!session) return res.status(404).json({ success: false, message: "No active (OPEN) session for today" });

    const { loc, err } = await resolveLocationForVendor({ vendor, locationId: newLocationId });
    if (err) return res.status(err.status).json({ success: false, message: err.message });

    const dmeta = computeDistanceMeta({ lat: nLat, lng: nLng, loc });

    // ✅ Phase 1: hard-block switching unless inside target geofence
    if (dmeta.geoMissing) {
        return res.status(409).json({
            success: false,
            code: "LOCATION_GEO_MISSING",
            message: "Target location geo (lat/lng) is missing. Contact admin to set site coordinates.",
            meta: {
                toLocationId: String(loc._id),
                radiusM: dmeta.radiusM,
            },
        });
    }

    if (dmeta.within !== true) {
        return res.status(403).json({
            success: false,
            code: "GEO_OUT_OF_RANGE",
            message: "You are not within the target site radius. Move closer and try again.",
            meta: {
                toLocationId: String(loc._id),
                distanceM: dmeta.distanceM,
                radiusM: dmeta.radiusM,
                withinRange: dmeta.within,
            },
        });
    }

    let activeCommunityId = null;
    if (loc.type === "PLOT" && loc.parentCommunityId) activeCommunityId = loc.parentCommunityId;

    const acc = num(accuracyM);

    const fromId = String(session.activeLocationId || session.checkIn?.locationId || "");
    const toId = String(loc._id || "");
    if (fromId && toId && fromId === toId) {
        return res.status(409).json({
            success: false,
            code: "SAME_LOCATION",
            message: "You are already active on this site.",
            meta: { locationId: toId },
        });
    }

    session.switchLogs = Array.isArray(session.switchLogs) ? session.switchLogs : [];
    session.switchLogs.push({
        at: new Date(),
        fromLocationId: session.activeLocationId || session.checkIn?.locationId || null,
        toLocationId: loc._id,
        selfieUrl: selfieUrl.trim(),
        point: {
            lat: nLat,
            lng: nLng,
            accuracyM: acc ?? undefined,
            locationId: loc._id,
            distanceM: dmeta.distanceM ?? undefined,
            radiusM: dmeta.radiusM ?? undefined,
            withinRange: dmeta.within ?? undefined,
            source: source || "MOBILE",
        },
    });

    session.activeLocationId = loc._id;
    session.activeCommunityId = activeCommunityId;

    await session.save();
    await syncAttendanceWindowFromSession(session);

    // ✅ Phase 2: clear journey on successful switch
    session.journey = {
        status: "NONE",
        fromLocationId: null,
        toLocationId: null,
        startedAt: null,
        etaMins: null,
        startPoint: null,
    };

    await pushToMe(vendorId, {
        type: "ATTENDANCE_SITE_SWITCH_SUCCESS",
        title: "Site switched ✅",
        body: `You are now active at ${loc.name}.`,
        data: {
            type: "ATTENDANCE_SITE_SWITCH_SUCCESS",
            dateKey: String(todayKey),
            sessionId: String(session._id),
            fromLocationId: fromId || "",
            toLocationId: String(loc._id),
        },
        cooldownMinutes: 1,
        maxPerDay: 20,
        meta: {
            fromLocationId: fromId || null,
            toLocationId: String(loc._id),
            toLocationName: String(loc.name || ""),
            toLocationType: String(loc.type || ""),
            distanceM: dmeta.distanceM ?? null,
            radiusM: dmeta.radiusM ?? null,
            withinRange: dmeta.within ?? null,
        },
    });

    return res.json({
        success: true,
        session,
        policy: { geofenceBlocking: true },
        meta: {
            toLocationId: String(loc._id),
            distanceM: dmeta.distanceM,
            radiusM: dmeta.radiusM,
            withinRange: dmeta.within,
        },
    });
};

/**
 * PHASE 2: Start Journey (does NOT switch site)
 * POST /vendor/attendance/journey/start
 * Body: { lat, lng, accuracyM, source, toLocationId, etaMins }
 */
export const startJourney = async (req, res) => {
    try {
        const vendorId = req.vendor?._id;
        const { lat, lng, accuracyM, source, toLocationId, etaMins } = req.body || {};

        const vendor = await VendorUsers.findById(vendorId).lean();
        if (!vendor) return res.status(404).json({ success: false, message: "User not found" });

        if (vendor.isRestricted) {
            return res.status(403).json({
                success: false,
                message: vendor.restrictionReason || "You are restricted by admin. Journey blocked.",
            });
        }

        const nLat = num(lat);
        const nLng = num(lng);
        if (nLat == null || nLng == null) return res.status(400).json({ success: false, message: "Invalid lat/lng" });

        if (!toLocationId) return res.status(400).json({ success: false, message: "toLocationId is required." });

        const todayKey = toDateKey(new Date());

        const session = await AttendanceSession.findOne({ vendorId, dateKey: todayKey, status: "OPEN" }).sort({
            checkInAt: -1,
        });
        if (!session) return res.status(404).json({ success: false, message: "No active (OPEN) session for today" });

        const fromId = String(session.activeLocationId || session.checkIn?.locationId || "");
        if (fromId && String(toLocationId) === fromId) {
            return res.status(409).json({
                success: false,
                code: "SAME_LOCATION",
                message: "You are already active on this site.",
                meta: { toLocationId: String(toLocationId) },
            });
        }

        const { loc, err } = await resolveLocationForVendor({ vendor, locationId: toLocationId });
        if (err) return res.status(err.status).json({ success: false, message: err.message });

        // save journey state
        session.journey = {
            status: "TRAVELLING",
            fromLocationId: session.activeLocationId || session.checkIn?.locationId || null,
            toLocationId: loc._id,
            startedAt: new Date(),
            etaMins: num(etaMins) ?? null,
            startPoint: {
                lat: nLat,
                lng: nLng,
                accuracyM: num(accuracyM) ?? null,
                source: source || "MOBILE",
            },
        };

        await session.save();
        await syncAttendanceWindowFromSession(session);
        await syncAttendanceWindowFromSession(session);

        return res.json({
            success: true,
            journey: session.journey,
            meta: {
                fromLocationId: session.journey.fromLocationId,
                toLocationId: String(loc._id),
                toName: loc.name,
                toType: loc.type,
            },
        });
    } catch (error) {
        console.log('error', error);
    }
};

/**
 * PHASE 2: Cancel Journey
 * POST /vendor/attendance/journey/cancel
 */
export const cancelJourney = async (req, res) => {
    const vendorId = req.vendor?._id;
    const todayKey = toDateKey(new Date());

    const session = await AttendanceSession.findOne({ vendorId, dateKey: todayKey, status: "OPEN" }).sort({
        checkInAt: -1,
    });
    if (!session) return res.status(404).json({ success: false, message: "No active (OPEN) session for today" });

    session.journey = {
        status: "NONE",
        fromLocationId: null,
        toLocationId: null,
        startedAt: null,
        etaMins: null,
        startPoint: null,
    };

    await session.save();
    await syncAttendanceWindowFromSession(session);

    return res.json({ success: true, journey: session.journey });
};

/**
 * CHECK-OUT (NORMAL) - Phase 2 window enforced
 */
export const checkOut = async (req, res) => {
    try {
        const vendorId = req.vendor?._id;
        const { lat, lng, accuracyM, source, selfieUrl, workerJobId, executionJobId } = req.body || {};

        const vendor = await VendorUsers.findById(vendorId).lean();
        if (!vendor) return res.status(404).json({ success: false, message: "User not found" });

        if (vendor.isRestricted) {
            return res.status(403).json({
                success: false,
                message: vendor.restrictionReason || "You are restricted by admin. Check-out blocked.",
            });
        }

        const shift = resolveShiftForVendor(vendor);
        const nowMins = minutesNowIST();
        const outWin = computeCheckOutWindow(shift);

        if (!ATTENDANCE_TIME_BYPASS && !isNowWithinWindow(nowMins, outWin)) {
            return res.status(403).json({
                success: false,
                code: "CHECKOUT_WINDOW_CLOSED",
                message: `Checkout allowed only between ${windowText(outWin)} for your shift.`,
                meta: { shiftType: shift.type, window: outWin, nowHHMM: hhmmFromMinutes(nowMins) },
            });
        }

        const nLat = num(lat);
        const nLng = num(lng);
        if (nLat == null || nLng == null) return res.status(400).json({ success: false, message: "Invalid lat/lng" });

        if (!selfieUrl || typeof selfieUrl !== "string" || selfieUrl.trim().length < 5) {
            return res.status(400).json({ success: false, message: "selfieUrl is required." });
        }

        const todayKey = toDateKey(new Date());

        const session = await AttendanceSession.findOne({ vendorId, dateKey: todayKey, status: "OPEN" }).sort({
            checkInAt: -1,
        });
        if (!session) return res.status(404).json({ success: false, message: "No active (OPEN) session for today" });

        const activeExecutionJobId = session?.executionJob?.executionJobId || executionJobId || null;
        if (executionJobId && session?.executionJob?.executionJobId && String(executionJobId) !== String(session.executionJob.executionJobId)) {
            return res.status(409).json({
                success: false,
                code: "ACTIVE_SESSION_JOB_MISMATCH",
                message: "The open attendance session belongs to another Job.",
            });
        }
        const normalizedCheckoutSource = String(source || (activeExecutionJobId ? "JOB_SCREEN" : "HOME")).toUpperCase();
        if (activeExecutionJobId && !["HOME", "JOB_SCREEN"].includes(normalizedCheckoutSource)) {
            return res.status(400).json({
                success: false,
                code: "CHECKOUT_SOURCE_NOT_ALLOWED",
                message: "Checkout source must be HOME or JOB_SCREEN.",
            });
        }
        const activeLocationId = session.activeLocationId || session.checkIn?.locationId;
        let activeLoc = null;
        if (activeLocationId) {
            activeLoc = await AttendanceLocation.findById(activeLocationId).lean();
            if (!activeLoc) return res.status(409).json({ success: false, message: "Active location not found. Contact admin." });
        } else if (!activeExecutionJobId) {
            return res.status(409).json({ success: false, message: "Invalid session state (missing active location)." });
        }

        const checkoutAuthorization = await resolveAuthorizedAttendanceLocation({
            vendor,
            locationId: activeLocationId,
            executionJobId: activeExecutionJobId || null,
            workerJobId: session?.workerJob?.workerJobId || workerJobId || null,
        });
        if (!checkoutAuthorization.allowed) {
            return res.status(403).json({
                success: false,
                code: checkoutAuthorization.code,
                message: checkoutAuthorization.message,
            });
        }

        const effectiveWorkerJobId = workerJobId || session?.workerJob?.workerJobId || null;
        let checkoutWorkerJob = null;
        if (effectiveWorkerJobId) {
            checkoutWorkerJob = await WorkerJob.findOne({
                _id: effectiveWorkerJobId,
                workerId: vendorId,
                isActive: true,
            });
            if (!checkoutWorkerJob) {
                return res.status(404).json({ success: false, message: "Assigned worker job not found for checkout." });
            }
            if (String(checkoutWorkerJob.status || "").toUpperCase() !== "CHECKED_IN") {
                return res.status(409).json({ success: false, message: "This assigned work is not checked in yet." });
            }
        }

        if (checkoutWorkerJob?.assignedAttendanceLocation?.locationId) {
            const assignedLocationId = String(checkoutWorkerJob.assignedAttendanceLocation.locationId);
            if (!activeLoc || String(activeLoc._id) !== assignedLocationId) {
                return res.status(403).json({
                    success: false,
                    message: "Checkout must be done from the same assigned site used for check-in.",
                });
            }
        }

        let activeCheck;
        if (activeExecutionJobId) {
            const geo = session?.executionJob?.geoLocation;
            const distanceM = haversineMeters(nLat, nLng, Number(geo?.latitude), Number(geo?.longitude));
            const radiusM = Number(geo?.radiusMeters || 150);
            activeCheck = { distanceM, radiusM, within: distanceM != null && distanceM <= radiusM };
        } else {
            activeCheck = withinLocationRadius({ lat: nLat, lng: nLng, loc: activeLoc });
        }
        if (!activeCheck.within) {
            return res.status(403).json({
                success: false,
                message: `You are ${activeCheck.distanceM != null ? Math.round(activeCheck.distanceM) : "outside"}m away from your check-in site. Checkout must be done from the same site.`,
                meta: {
                    distanceM: activeCheck.distanceM != null ? Math.round(activeCheck.distanceM) : null,
                    radiusM: activeCheck.radiusM != null ? Math.round(activeCheck.radiusM) : null,
                    locationId: activeLoc?._id ? String(activeLoc._id) : "",
                },
            });
        }

        let communityMeta = null;
        const communityId = session.activeCommunityId || activeLoc?.parentCommunityId || null;

        if (communityId) {
            const community = await AttendanceLocation.findById(communityId).lean();
            if (community) {
                const poly = Array.isArray(community.polygon) ? community.polygon : [];
                if (poly.length >= 3) {
                    const withinCommunity = pointInPolygon(nLat, nLng, poly);
                    communityMeta = { method: "POLYGON", communityId: community._id, name: community.name, within: withinCommunity };
                } else {
                    const communityCheck = withinLocationRadius({ lat: nLat, lng: nLng, loc: community });
                    communityMeta = {
                        method: "RADIUS",
                        communityId: community._id,
                        name: community.name,
                        within: !!communityCheck.within,
                        radiusM: Math.round(communityCheck.radiusM),
                        distanceM: communityCheck.distanceM != null ? Math.round(communityCheck.distanceM) : null,
                    };
                }
            }
        }

        const now = new Date();
        const mins = Math.max(0, Math.round((now.getTime() - new Date(session.checkInAt).getTime()) / 60000));

        const flags = Array.isArray(session.flags) ? [...session.flags] : [];
        const acc = num(accuracyM);
        if (acc != null && acc > 80) pushFlag(flags, "LOW_ACCURACY");

        session.checkOutAt = now;
        session.status = "CLOSED";
        session.durationMins = mins;
        session.flags = flags;

        session.checkoutType = "NORMAL";
        session.checkOutSelfieUrl = selfieUrl.trim();

        session.checkOut = {
            lat: nLat,
            lng: nLng,
            accuracyM: acc ?? undefined,
            locationId: activeLoc?._id || undefined,
            distanceM: activeCheck.distanceM != null ? Math.round(activeCheck.distanceM) : undefined,
            radiusM: activeCheck.radiusM != null ? Math.round(activeCheck.radiusM) : undefined,
            withinRange: !!activeCheck.within,
            source: activeExecutionJobId ? normalizedCheckoutSource : (source || (effectiveWorkerJobId ? "WORKER_JOB" : "MOBILE")),
        };

        if (activeExecutionJobId && session.executionJob) {
            session.executionJob.checkOutSource = normalizedCheckoutSource;
        }

        if (!session.shift || !session.shift.type) {
            session.shift = {
                type: shift.type,
                startHHMM: shift.startHHMM,
                endHHMM: shift.endHHMM,
                lunchStartHHMM: shift.lunchStartHHMM,
                lunchEndHHMM: shift.lunchEndHHMM,
                graceInEarlyMins: 60,
                policyVersion: shift.policyVersion || "ATTENDANCE_POLICY_V2",
                legacyPayrollCode: shift.type === "SHIFT_07_19" ? "A" : "C",
                graceInLateMins: shift.graceInLateMins,
                earlyCheckoutGraceMins: shift.earlyCheckoutGraceMins,
                graceOutLateMins: shift.graceOutLateMins,
                deductionMode: shift.deductionMode,
                overtimeMode: shift.overtimeMode,
            };
        }

        const minFullDayMins = Number(vendor?.payroll?.minFullDayMins) || (shift.type === "SHIFT_07_19" ? 660 : shift.type === "SHIFT_10_18" ? 420 : 480);
        const minHalfDayMins = Number(vendor?.payroll?.minHalfDayMins) || Math.floor(minFullDayMins / 2);

        if (mins >= minFullDayMins) session.dayStatus = "FULL";
        else if (mins >= minHalfDayMins) session.dayStatus = "HALF";
        else session.dayStatus = "ABSENT";

        await session.save();
        await syncAttendanceWindowFromSession(session);
        await syncAttendanceWindowFromSession(session);

        let executionWorkerSnapshot = null;
        if (activeExecutionJobId && session?.executionJob?.assignmentId) {
            const assignment = await ExecutionJobAssignment.findById(session.executionJob.assignmentId).lean();
            executionWorkerSnapshot = (assignment?.workers || []).find(
                (item) => String(item?.workerId || "") === String(vendorId)
            ) || null;
            const attendanceInc = { daysWorked: 1, totalMinutes: mins };
            if (session.dayStatus === "FULL") attendanceInc.fullDays = 1;
            else if (session.dayStatus === "HALF") attendanceInc.halfDays = 1;
            else attendanceInc.absentDays = 1;
            const inc = {};
            for (const [key, value] of Object.entries(attendanceInc)) inc[`workers.$.attendance.${key}`] = value;
            await ExecutionJobAssignment.updateOne(
                { _id: session.executionJob.assignmentId, "workers.workerId": vendorId },
                {
                    $inc: inc,
                    $set: {
                        "workers.$.attendance.lastCheckOutAt": now,
                        "workers.$.attendance.lastSessionId": session._id,
                    },
                }
            );
        }

        if (checkoutWorkerJob) {
            checkoutWorkerJob.status = "CHECKED_OUT";
            checkoutWorkerJob.completedAt = now;
            checkoutWorkerJob.checkOutAt = now;
            checkoutWorkerJob.attendanceSessionId = session._id;
            checkoutWorkerJob.checkOutSelfieUrl = selfieUrl.trim();
            checkoutWorkerJob.workCompletedLocation = {
                latitude: nLat,
                longitude: nLng,
                accuracy: acc ?? undefined,
            };
            await checkoutWorkerJob.save();

            await WorkerSiteAttendance.findOneAndUpdate(
                { workerJobId: checkoutWorkerJob._id },
                {
                    $set: {
                        status: "CHECKED_OUT",
                        checkOutAt: now,
                        completedAt: now,
                        attendanceSessionId: session._id,
                        checkOutLocation: {
                            latitude: nLat,
                            longitude: nLng,
                            accuracyM: acc ?? undefined,
                            capturedAt: now,
                        },
                        checkOutDistanceMeters: activeCheck.distanceM != null ? Math.round(activeCheck.distanceM) : null,
                        checkOutSelfieUrl: selfieUrl.trim(),
                    },
                },
                { new: true }
            );
        }

        const workDay = await upsertWorkerWorkDayFromAttendance({
            worker: vendor,
            session,
            location: activeLoc,
            dateKey: session.dateKey,
            workerPaymentSnapshot: executionWorkerSnapshot,
        });

        session.settlement = {
            status: workDay?.attendanceCalculation?.status || "PENDING_VERIFICATION",
            calculationVersion: workDay?.attendanceCalculation?.calculationVersion || "ATTENDANCE_SETTLEMENT_V1",
            calculatedAt: workDay?.attendanceCalculation?.calculatedAt || new Date(),
            grossAmount: Number(workDay?.attendanceCalculation?.grossAmount || 0),
            deductionTotal: Number(workDay?.attendanceCalculation?.deductionTotal || 0),
            bonusTotal: Number(workDay?.attendanceCalculation?.bonusTotal || 0),
            overtimeAmount: Number(workDay?.attendanceCalculation?.overtimeAmount || 0),
            netAmount: Number(workDay?.attendanceCalculation?.netAmount || 0),
            lateCheckInMins: Number(workDay?.attendanceCalculation?.lateCheckInMins || 0),
            earlyCheckOutMins: Number(workDay?.attendanceCalculation?.earlyCheckOutMins || 0),
            workDayId: workDay?._id || null,
            adjustments: Array.isArray(workDay?.attendanceCalculation?.adjustments)
                ? workDay.attendanceCalculation.adjustments.map((item) => item?.toObject?.() || item)
                : [],
        };
        await session.save();
        await syncAttendanceWindowFromSession(session);
        await syncAttendanceWindowFromSession(session);

        await pushToMe(vendorId, {
            type: "ATTENDANCE_CHECKOUT_SUCCESS",
            title: "Checked-out ✅",
            body: `Checkout done. Total duration: ${mins} mins.`,
            data: {
                type: "ATTENDANCE_CHECKOUT_SUCCESS",
                dateKey: String(session.dateKey),
                sessionId: String(session._id),
                durationMins: String(mins),
                workerJobId: checkoutWorkerJob ? String(checkoutWorkerJob._id) : "",
                executionJobId: activeExecutionJobId ? String(activeExecutionJobId) : "",
            },
            cooldownMinutes: 2,
            maxPerDay: 10,
            meta: { shiftType: session?.shift?.type || shift.type, source: activeExecutionJobId ? normalizedCheckoutSource : (effectiveWorkerJobId ? "WORKER_JOB" : "MOBILE") },
        });

        return res.json({
            success: true,
            session,
            executionJob: activeExecutionJobId
                ? {
                    id: activeExecutionJobId,
                    assignmentId: session?.executionJob?.assignmentId || null,
                    paymentType: session?.executionJob?.paymentType || "",
                    attendanceTreatment: session?.executionJob?.paymentType === "TARGET_BASED"
                        ? "TARGET_PARTICIPATION_ONLY"
                        : "DAILY_HAJARI",
                    dayStatus: session.dayStatus,
                    durationMins: mins,
                }
                : null,
            earning: workDay
                ? {
                    workDayId: workDay._id,
                    status: workDay.attendanceCalculation?.status || "PENDING_VERIFICATION",
                    verificationStatus: workDay.verification?.status || "PENDING",
                    grossAmount: Number(workDay.attendanceCalculation?.grossAmount || 0),
                    deductionTotal: Number(workDay.attendanceCalculation?.deductionTotal || 0),
                    bonusTotal: Number(workDay.attendanceCalculation?.bonusTotal || 0),
                    overtimeAmount: Number(workDay.attendanceCalculation?.overtimeAmount || 0),
                    netAmount: Number(workDay.attendanceCalculation?.netAmount || 0),
                    lateCheckInMins: Number(workDay.attendanceCalculation?.lateCheckInMins || 0),
                    earlyCheckOutMins: Number(workDay.attendanceCalculation?.earlyCheckOutMins || 0),
                    adjustments: workDay.attendanceCalculation?.adjustments || [],
                    calculationVersion: workDay.attendanceCalculation?.calculationVersion || "ATTENDANCE_SETTLEMENT_V1",
                }
                : null,
            workerJob: checkoutWorkerJob
                ? {
                    id: checkoutWorkerJob._id,
                    status: checkoutWorkerJob.status,
                    checkOutAt: now,
                    attendanceSessionId: session._id,
                }
                : null,
            policy: {
                geofenceBlocking: false,
                shift,
                checkOutWindow: outWin ? { open: outWin.openHHMM, close: outWin.closeHHMM } : null,
            },
            meta: {
                activeLocation: activeLoc
                    ? {
                        id: activeLoc._id,
                        name: activeLoc.name,
                        type: activeLoc.type,
                        radiusM: Math.round(activeCheck.radiusM),
                        distanceM: activeCheck.distanceM != null ? Math.round(activeCheck.distanceM) : null,
                        within: !!activeCheck.within,
                    }
                    : {
                        id: null,
                        name: session?.executionJob?.geoLocation?.formattedAddress || "Assigned Job location",
                        type: "EXECUTION_JOB",
                        radiusM: Math.round(activeCheck.radiusM),
                        distanceM: activeCheck.distanceM != null ? Math.round(activeCheck.distanceM) : null,
                        within: !!activeCheck.within,
                    },
                community: communityMeta,
            },
        });
    } catch (error) {
        console.log('error', error);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

// ------------------
// Phase 3 NEW ENDPOINTS
// ------------------

/**
 * POST /vendor/attendance/checkout/emergency
 * Body: { lat, lng, accuracyM, source, selfieUrl, reason }
 *
 * ✅ allowed any time after check-in (OPEN session exists)
 * ✅ marks checkoutType=EMERGENCY
 * ✅ approval: PENDING (if requireApprovalForEmergency)
 * ✅ dayStatus: PENDING until approved, then HALF
 */
export const emergencyCheckout = async (req, res) => {
    const vendorId = req.vendor?._id;
    const { lat, lng, accuracyM, source, selfieUrl, reason } = req.body || {};

    const vendor = await VendorUsers.findById(vendorId).lean();
    if (!vendor) return res.status(404).json({ success: false, message: "User not found" });

    if (vendor.isRestricted) {
        return res.status(403).json({
            success: false,
            message: vendor.restrictionReason || "You are restricted by admin. Emergency checkout blocked.",
        });
    }

    if (!isEmergencyAllowedByPolicy(vendor)) {
        return res.status(403).json({ success: false, code: "EMERGENCY_DISABLED", message: "Emergency checkout is disabled." });
    }

    // Monthly limit (approved emergencies)
    const limit = getEmergencyLimit(vendor);
    const used = await countEmergencyUsedThisMonth({ vendorId });
    if (used >= limit) {
        return res.status(403).json({
            success: false,
            code: "EMERGENCY_LIMIT_REACHED",
            message: `Emergency checkout limit reached for this month (${limit}).`,
            meta: { limit, used },
        });
    }

    const nLat = num(lat);
    const nLng = num(lng);
    if (nLat == null || nLng == null) return res.status(400).json({ success: false, message: "Invalid lat/lng" });

    if (!selfieUrl || typeof selfieUrl !== "string" || selfieUrl.trim().length < 5) {
        return res.status(400).json({ success: false, message: "selfieUrl is required." });
    }

    const todayKey = toDateKey(new Date());

    const session = await AttendanceSession.findOne({ vendorId, dateKey: todayKey, status: "OPEN" }).sort({
        checkInAt: -1,
    });
    if (!session) return res.status(404).json({ success: false, message: "No active (OPEN) session for today" });

    if (session.checkoutType === "EMERGENCY" || session.emergency?.requested) {
        return res.status(409).json({
            success: false,
            code: "EMERGENCY_ALREADY_REQUESTED",
            message: "Emergency checkout already requested for this session.",
            session,
        });
    }

    const activeLocationId = session.activeLocationId || session.checkIn?.locationId;
    if (!activeLocationId) return res.status(409).json({ success: false, message: "Invalid session state (missing active location)." });

    const activeLoc = await AttendanceLocation.findById(activeLocationId).lean();
    if (!activeLoc) return res.status(409).json({ success: false, message: "Active location not found. Contact admin." });

    const activeCheck = withinLocationRadius({ lat: nLat, lng: nLng, loc: activeLoc });

    // close session immediately (so they can't keep switching/checking out again)
    const now = new Date();
    const mins = Math.max(0, Math.round((now.getTime() - new Date(session.checkInAt).getTime()) / 60000));

    const flags = Array.isArray(session.flags) ? [...session.flags] : [];
    const acc = num(accuracyM);
    if (acc != null && acc > 80) pushFlag(flags, "LOW_ACCURACY");

    session.checkOutAt = now;
    session.status = "CLOSED";
    session.durationMins = mins;
    session.flags = flags;

    session.checkoutType = "EMERGENCY";
    session.checkOutSelfieUrl = selfieUrl.trim();

    session.checkOut = {
        lat: nLat,
        lng: nLng,
        accuracyM: acc ?? undefined,
        locationId: activeLoc._id,
        distanceM: activeCheck.distanceM != null ? Math.round(activeCheck.distanceM) : undefined,
        radiusM: activeCheck.radiusM != null ? Math.round(activeCheck.radiusM) : undefined,
        withinRange: !!activeCheck.within,
        source: source || "MOBILE",
    };

    session.emergency = {
        requested: true,
        reason: String(reason || "").slice(0, 300),
        requestedAt: now,
    };

    const requireApproval = requireApprovalForEmergency(vendor);

    session.approval = {
        status: requireApproval ? "PENDING" : "APPROVED",
        by: requireApproval ? null : null,
        at: requireApproval ? null : now,
        note: requireApproval ? "" : "Auto-approved (policy)",
    };

    // As you want: emergency => half day when approved
    session.dayStatus = requireApproval ? "PENDING" : "HALF";

    await session.save();
    await syncAttendanceWindowFromSession(session);

    await upsertWorkerWorkDayFromAttendance({
        worker: vendor,
        session,
        location: activeLoc,
        dateKey: session.dateKey,
    });

    await pushToMe(vendorId, {
        type: "EMERGENCY_CHECKOUT_REQUESTED",
        title: "Emergency checkout submitted ⚠️",
        body: requireApproval
            ? "Request sent for approval. You will be notified after decision."
            : "Emergency checkout approved automatically.",
        data: {
            type: "EMERGENCY_CHECKOUT_REQUESTED",
            dateKey: String(session.dateKey),
            sessionId: String(session._id),
            approvalStatus: String(session?.approval?.status || ""),
        },
        cooldownMinutes: 5,
        maxPerDay: 10,
        meta: { requireApproval },
    });

    return res.json({
        success: true,
        session,
        policy: {
            emergency: {
                requireApproval,
                limit,
                used,
                remainingAfter: Math.max(0, limit - used),
            },
        },
        meta: {
            activeLocation: {
                id: activeLoc._id,
                name: activeLoc.name,
                type: activeLoc.type,
                radiusM: Math.round(activeCheck.radiusM),
                distanceM: activeCheck.distanceM != null ? Math.round(activeCheck.distanceM) : null,
                within: !!activeCheck.within,
            },
        },
        message: requireApproval
            ? "Emergency checkout requested. Waiting for supervisor approval."
            : "Emergency checkout completed.",
    });
};

/**
 * GET /vendor/attendance/emergency/pending?dateKey=YYYY-MM-DD
 * Supervisor dashboard list.
 */
export const getPendingEmergencyRequests = async (req, res) => {
    const supervisorId = req.vendor?._id;

    const supervisor = await VendorUsers.findById(supervisorId).lean();
    if (!supervisor) return res.status(401).json({ success: false, message: "Unauthorized" });
    if (!isSupervisor(supervisor)) return res.status(403).json({ success: false, message: "Supervisor access required" });

    const dateKey = String(req.query.dateKey || toDateKey(new Date()));

    const rows = await AttendanceSession.find({
        dateKey,
        checkoutType: "EMERGENCY",
        "approval.status": "PENDING",
    })
        .sort({ "emergency.requestedAt": -1 })
        .populate("vendorId", "username fullName mobile role department projectId")
        .populate("activeLocationId", "name type address plotNo")
        .lean();

    return res.json({
        success: true,
        dateKey,
        count: rows.length,
        requests: rows.map((s) => ({
            _id: s._id,
            vendor: s.vendorId,
            activeLocation: s.activeLocationId,
            checkInAt: s.checkInAt,
            checkOutAt: s.checkOutAt,
            durationMins: s.durationMins,
            emergency: s.emergency,
            approval: s.approval,
        })),
    });
};

/**
 * POST /vendor/attendance/emergency/decision
 * Body: { sessionId, decision: "APPROVE"|"REJECT", note }
 */
export const decideEmergencyRequest = async (req, res) => {
    const supervisorId = req.vendor?._id;
    const { sessionId, decision, note } = req.body || {};

    const supervisor = await VendorUsers.findById(supervisorId).lean();
    if (!supervisor) return res.status(401).json({ success: false, message: "Unauthorized" });
    if (!isSupervisor(supervisor)) return res.status(403).json({ success: false, message: "Supervisor access required" });

    if (!sessionId || !mongoose.Types.ObjectId.isValid(sessionId)) {
        return res.status(400).json({ success: false, message: "sessionId is required" });
    }

    const dec = String(decision || "").toUpperCase();
    if (dec !== "APPROVE" && dec !== "REJECT") {
        return res.status(400).json({ success: false, message: 'decision must be "APPROVE" or "REJECT"' });
    }

    const session = await AttendanceSession.findById(sessionId);
    if (!session) return res.status(404).json({ success: false, message: "Session not found" });

    if (session.checkoutType !== "EMERGENCY" || !session.emergency?.requested) {
        return res.status(409).json({ success: false, message: "Not an emergency request session" });
    }

    if (session.approval?.status !== "PENDING") {
        return res.status(409).json({ success: false, message: `Already ${session.approval?.status}` });
    }

    session.approval.status = dec === "APPROVE" ? "APPROVED" : "REJECTED";
    session.approval.by = supervisorId;
    session.approval.at = new Date();
    session.approval.note = String(note || "").slice(0, 300);

    // Your rule:
    // - Approved emergency => HALF day
    // - Rejected => ABSENT (or keep PENDING, but you want strict)
    session.dayStatus = dec === "APPROVE" ? "HALF" : "ABSENT";

    await session.save();
    await syncAttendanceWindowFromSession(session);

    const worker = await VendorUsers.findById(session.vendorId).lean();

    await upsertWorkerWorkDayFromAttendance({
        worker,
        session,
        location: session.activeLocationId || null,
        dateKey: session.dateKey,
        dayStatusOverride: dec === "APPROVE" ? "HALF" : "ABSENT",
    });

    await pushToMe(session.vendorId, {
        type: "EMERGENCY_CHECKOUT_DECISION",
        title: session.approval.status === "APPROVED" ? "Emergency approved ✅" : "Emergency rejected ❌",
        body: session.approval.status === "APPROVED"
            ? "Your emergency checkout is approved. Day status: HALF."
            : "Your emergency checkout is rejected. Please contact supervisor.",
        data: {
            type: "EMERGENCY_CHECKOUT_DECISION",
            dateKey: String(session.dateKey),
            sessionId: String(session._id),
            decision: String(session.approval.status),
            dayStatus: String(session.dayStatus),
        },
        cooldownMinutes: 1,
        maxPerDay: 10,
        meta: { by: String(supervisorId) },
    });

    return res.json({
        success: true,
        session: {
            _id: session._id,
            vendorId: session.vendorId,
            dateKey: session.dateKey,
            checkoutType: session.checkoutType,
            emergency: session.emergency,
            approval: session.approval,
            dayStatus: session.dayStatus,
        },
    });
};

/**
 * TRIGGER: Out-of-range monitoring
 * POST /api/vendor/attendance/ping-range
 * Body: { lat, lng, accuracyM }
 *
 * - Works only if today's OPEN session exists
 * - Uses session.activeLocationId (or checkIn.locationId) as current site
 * - Sends push when outside radius (cooldown 30 mins)
 */
export const pingRangeMonitor = async (req, res) => {
    try {
        const vendorId = req.vendor?._id;
        if (!vendorId) {
            return res.status(401).json({ success: false, message: "Vendor auth required" });
        }

        const { lat, lng, accuracyM } = req.body || {};
        const nLat = typeof lat === "number" ? lat : num(lat);
        const nLng = typeof lng === "number" ? lng : num(lng);

        if (nLat == null || nLng == null) {
            return res.status(400).json({ success: false, message: "lat/lng required" });
        }

        const dateKey = toDateKey(new Date());

        // OPEN session only
        const session = await AttendanceSession.findOne({
            vendorId,
            dateKey,
            status: "OPEN",
        })
            .select("_id dateKey sessionNo activeLocationId checkIn journey")
            .lean();

        if (!session) {
            return res.json({ success: true, monitored: false, reason: "no_open_session" });
        }

        // optional: if travelling, you can skip monitoring (uncomment if you want)
        // if (session?.journey?.status === "TRAVELLING") {
        //   return res.json({ success: true, monitored: false, reason: "journey_travelling" });
        // }

        const locationId = session.activeLocationId || session?.checkIn?.locationId || null;
        if (!locationId) {
            return res.json({ success: true, monitored: false, reason: "missing_locationId_in_session" });
        }

        const loc = await AttendanceLocation.findById(locationId)
            .select("_id name type lat lng radiusM isActive")
            .lean();

        if (!loc || loc.isActive === false) {
            return res.json({ success: true, monitored: false, reason: "location_not_found_or_inactive" });
        }

        const lLat = num(loc.lat);
        const lLng = num(loc.lng);
        const radiusM = num(loc.radiusM) ?? 150;

        // If admin forgot to set geo, cannot enforce
        if (lLat == null || lLng == null) {
            return res.json({ success: true, monitored: false, reason: "location_geo_missing" });
        }

        const dist = haversineMeters(nLat, nLng, lLat, lLng);
        const distanceM = Number.isFinite(dist) ? Math.round(dist) : null;
        const within = distanceM != null ? distanceM <= radiusM : false;

        // Push only if outside
        if (!within) {
            await sendVendorNotification({
                vendorId,
                dateKey,
                type: "OUT_OF_RANGE_DURING_SHIFT",
                title: "You are out of site range 🚧",
                body: `You moved outside the allowed radius of ${loc.name}. Please return within ${radiusM}m.`,
                data: {
                    type: "OUT_OF_RANGE",
                    dateKey,
                    locationId: String(loc._id),
                },
                cooldownMinutes: 30, // ✅ anti-spam
                maxPerDay: 48,       // allows multiple alerts/day but cooldown controls it
                meta: {
                    sessionId: String(session._id),
                    sessionNo: session.sessionNo || null,
                    distanceM,
                    radiusM,
                    accuracyM: accuracyM ?? null,
                },
            });
        }

        return res.json({
            success: true,
            monitored: true,
            dateKey,
            openSessionId: session._id,
            location: { id: loc._id, name: loc.name, radiusM },
            distanceM,
            within,
        });
    } catch (e) {
        console.error("pingRangeMonitor:", e?.message || e);
        return res.status(500).json({ success: false, message: "Server error" });
    }
};
 