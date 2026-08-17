import mongoose from "mongoose";
import AttendanceApprovalRequest from "../models/attendanceApproval/AttendanceApprovalRequest.js";
import AttendanceApprovalAudit from "../models/attendanceApproval/AttendanceApprovalAudit.js";
import AttendanceLocation from "../models/AttendanceLocation.js";
import { ATTENDANCE_APPROVAL_AUDIT_ACTION, ATTENDANCE_APPROVAL_STATUS } from "../constants/attendanceApproval.js";
import { writeAttendanceApprovalAudit } from "../services/attendanceApproval/attendanceApprovalAudit.service.js";
import { assertAttendanceApprovalTransition } from "../services/attendanceApproval/attendanceApprovalState.service.js";

const LIST_STATUS_GROUPS = {
  PENDING: [ATTENDANCE_APPROVAL_STATUS.SUPERVISOR_REVIEW_PENDING],
  SUBMITTED: [ATTENDANCE_APPROVAL_STATUS.ADMIN_REVIEW_PENDING],
  APPROVED: [ATTENDANCE_APPROVAL_STATUS.APPROVED, ATTENDANCE_APPROVAL_STATUS.CHECKED_IN, ATTENDANCE_APPROVAL_STATUS.CHECKED_OUT, ATTENDANCE_APPROVAL_STATUS.COMPLETED],
  REJECTED: [ATTENDANCE_APPROVAL_STATUS.REJECTED],
  EXPIRED: [ATTENDANCE_APPROVAL_STATUS.EXPIRED, ATTENDANCE_APPROVAL_STATUS.CANCELLED],
};

function getStaffId(req) {
  return req.staff?._id || req.staff?.id || req.staff?.staffId || null;
}

function ensureObjectId(value, code = "INVALID_REQUEST_ID") {
  if (!mongoose.Types.ObjectId.isValid(value)) {
    const error = new Error("Invalid attendance approval request id");
    error.code = code;
    error.statusCode = 400;
    throw error;
  }
  return new mongoose.Types.ObjectId(value);
}

function mapRequest(request) {
  const item = request?.toObject ? request.toObject() : request;
  const latitude = Number(item?.requestedLocation?.latitude);
  const longitude = Number(item?.requestedLocation?.longitude);
  return {
    id: String(item?._id || ""),
    requestId: String(item?._id || ""),
    status: item?.status || "",
    requestedAt: item?.requestedAt || item?.createdAt || null,
    requestedDateKey: item?.requestedDateKey || "",
    expiresAt: item?.expiresAt || null,
    worker: {
      id: String(item?.workerId?._id || item?.workerId || ""),
      name: item?.workerSnapshot?.name || "Worker",
      mobile: item?.workerSnapshot?.mobile || "",
      photoUrl: item?.workerSnapshot?.photoUrl || "",
      department: item?.workerSnapshot?.department || "",
      skills: Array.isArray(item?.workerSnapshot?.skills) ? item.workerSnapshot.skills : [],
      preferredLanguage: item?.workerSnapshot?.preferredLanguage || "en",
      approvalStatus: item?.workerSnapshot?.approvalStatus || "",
    },
    requestedLocation: {
      latitude: Number.isFinite(latitude) ? latitude : null,
      longitude: Number.isFinite(longitude) ? longitude : null,
      accuracy: item?.requestedLocation?.accuracy ?? null,
      address: item?.requestedLocation?.address || "",
      source: item?.requestedLocation?.source || "WORKER_DEVICE",
    },
    assignment: {
      supervisorId: String(item?.assignedSupervisorId?._id || item?.assignedSupervisorId || ""),
      assignmentSource: item?.supervisorAssignment?.assignmentSource || "",
      distanceMeters: item?.supervisorAssignment?.distanceMeters ?? null,
      assignedAt: item?.supervisorAssignment?.assignedAt || null,
    },
    attendanceScope: item?.attendanceScope || { checkInAllowed: true, checkoutAllowed: true },
    supervisorVerification: item?.supervisorVerification || null,
  };
}

export async function listSupervisorAttendanceApprovals(req, res) {
  try {
    const staffId = getStaffId(req);
    if (!staffId) return res.status(401).json({ success: false, message: "Supervisor authentication required" });

    const group = String(req.query.status || "PENDING").trim().toUpperCase();
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const query = { assignedSupervisorId: staffId };
    if (group !== "ALL") query.status = { $in: LIST_STATUS_GROUPS[group] || [group] };

    const [items, total, counts] = await Promise.all([
      AttendanceApprovalRequest.find(query).sort({ requestedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AttendanceApprovalRequest.countDocuments(query),
      AttendanceApprovalRequest.aggregate([
        { $match: { assignedSupervisorId: new mongoose.Types.ObjectId(staffId) } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
    ]);

    const rawCounts = Object.fromEntries(counts.map((entry) => [entry._id, entry.count]));
    const statusCounts = {
      pending: rawCounts.SUPERVISOR_REVIEW_PENDING || 0,
      submitted: rawCounts.ADMIN_REVIEW_PENDING || 0,
      approved: (rawCounts.APPROVED || 0) + (rawCounts.CHECKED_IN || 0) + (rawCounts.CHECKED_OUT || 0) + (rawCounts.COMPLETED || 0),
      rejected: rawCounts.REJECTED || 0,
      expired: (rawCounts.EXPIRED || 0) + (rawCounts.CANCELLED || 0),
    };

    return res.json({ success: true, data: items.map(mapRequest), pagination: { page, limit, total, hasMore: page * limit < total }, counts: statusCounts });
  } catch (error) {
    console.error("[attendance-approval][supervisor-list]", error);
    return res.status(error.statusCode || 500).json({ success: false, code: error.code || "SUPERVISOR_ATTENDANCE_REQUEST_LIST_FAILED", message: error.message || "Unable to load attendance approval requests" });
  }
}

export async function getSupervisorAttendanceApprovalDetails(req, res) {
  try {
    const staffId = getStaffId(req);
    const requestId = ensureObjectId(req.params.requestId);
    const request = await AttendanceApprovalRequest.findOne({ _id: requestId, assignedSupervisorId: staffId }).lean();
    if (!request) return res.status(404).json({ success: false, code: "ATTENDANCE_APPROVAL_REQUEST_NOT_FOUND", message: "Attendance approval request not found" });

    const [audit, attendanceLocations] = await Promise.all([
      AttendanceApprovalAudit.find({ requestId }).sort({ occurredAt: 1 }).lean(),
      AttendanceLocation.find({
        isActive: true,
        type: { $in: ["PLOT", "SITE"] },
        lat: { $type: "number" },
        lng: { $type: "number" },
      })
        .select("name address type plotNo lat lng radiusM parentCommunityId")
        .populate("parentCommunityId", "name")
        .sort({ type: 1, name: 1 })
        .lean(),
    ]);
    await writeAttendanceApprovalAudit({
      requestId,
      workerId: request.workerId,
      action: ATTENDANCE_APPROVAL_AUDIT_ACTION.REQUEST_READ,
      fromStatus: request.status,
      toStatus: request.status,
      actorType: "SUPERVISOR",
      actorId: staffId,
      metadata: { source: "PARTNER_APP" },
    });

    return res.json({
      success: true,
      data: {
        ...mapRequest(request),
        audit: audit.map((entry) => ({
          action: entry.action,
          fromStatus: entry.fromStatus,
          toStatus: entry.toStatus,
          occurredAt: entry.occurredAt,
          metadata: entry.metadata || {},
        })),
      },
      options: {
        attendanceLocations: attendanceLocations.map((location) => ({
          id: String(location._id),
          name: location.name,
          address: location.address || "",
          type: location.type,
          plotNo: location.plotNo || "",
          latitude: location.lat,
          longitude: location.lng,
          radiusM: location.radiusM || 150,
          communityName: location.parentCommunityId?.name || "",
        })),
      },
    });
  } catch (error) {
    console.error("[attendance-approval][supervisor-detail]", error);
    return res.status(error.statusCode || 500).json({ success: false, code: error.code || "SUPERVISOR_ATTENDANCE_REQUEST_DETAIL_FAILED", message: error.message || "Unable to load attendance approval request" });
  }
}


const ALLOWED_WORK_CATEGORIES = new Map([
  ["TILING", "Tiling"], ["RCC", "RCC"], ["BRICKWORK", "Brickwork"],
  ["PLASTER", "Plaster"], ["PAINTING", "Painting"], ["ELECTRICAL", "Electrical"],
  ["PLUMBING", "Plumbing"], ["MATERIAL_HANDLING", "Material handling"],
  ["GENERAL_SITE_WORK", "General site work"], ["OTHER", "Other"],
]);

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export async function verifySupervisorAttendanceApproval(req, res) {
  try {
    const staffId = getStaffId(req);
    if (!staffId) return res.status(401).json({ success: false, message: "Supervisor authentication required" });
    const requestId = ensureObjectId(req.params.requestId);
    const request = await AttendanceApprovalRequest.findOne({ _id: requestId, assignedSupervisorId: staffId });
    if (!request) return res.status(404).json({ success: false, code: "ATTENDANCE_APPROVAL_REQUEST_NOT_FOUND", message: "Attendance approval request not found" });

    assertAttendanceApprovalTransition(request.status, ATTENDANCE_APPROVAL_STATUS.ADMIN_REVIEW_PENDING);

    const categoryKey = String(req.body?.categoryKey || "").trim().toUpperCase();
    const workDescription = String(req.body?.workDescription || "").trim();
    const proofPhotoUrl = String(req.body?.proofPhoto?.url || req.body?.proofPhotoUrl || "").trim();
    const recommendation = String(req.body?.recommendation || "RECOMMEND_APPROVAL").trim().toUpperCase();
    const locationSelectionMode = String(
      req.body?.locationSelectionMode ||
      (req.body?.attendanceLocationId ? "ATTENDANCE_LOCATION" : "SUPERVISOR_GPS")
    ).trim().toUpperCase();

    let attendanceLocation = null;
    let verifiedLocation = null;

    if (locationSelectionMode === "ATTENDANCE_LOCATION") {
      const attendanceLocationId = ensureObjectId(
        req.body?.attendanceLocationId,
        "INVALID_ATTENDANCE_LOCATION_ID"
      );

      attendanceLocation = await AttendanceLocation.findOne({
        _id: attendanceLocationId,
        isActive: true,
        type: { $in: ["PLOT", "SITE"] },
      }).lean();

      if (
        !attendanceLocation ||
        !Number.isFinite(Number(attendanceLocation.lat)) ||
        !Number.isFinite(Number(attendanceLocation.lng))
      ) {
        return res.status(400).json({
          success: false,
          code: "INVALID_ATTENDANCE_LOCATION",
          message: "Select an active plot or site with valid coordinates",
        });
      }

      verifiedLocation = {
        latitude: Number(attendanceLocation.lat),
        longitude: Number(attendanceLocation.lng),
        accuracy: null,
        address: attendanceLocation.address || "",
        name: attendanceLocation.name || "",
        type: attendanceLocation.type || "",
        plotNo: attendanceLocation.plotNo || "",
        radiusM: Number(attendanceLocation.radiusM || 150),
        source: "ATTENDANCE_LOCATION",
      };
    } else if (locationSelectionMode === "SUPERVISOR_GPS") {
      const location = req.body?.verifiedLocation || {};
      const latitude = finiteNumber(location.latitude);
      const longitude = finiteNumber(location.longitude);

      if (latitude == null || longitude == null) {
        return res.status(400).json({
          success: false,
          code: "SUPERVISOR_GPS_REQUIRED",
          message: "Capture the supervisor current location",
        });
      }

      verifiedLocation = {
        latitude,
        longitude,
        accuracy: finiteNumber(location.accuracy),
        address: String(location.address || "").trim(),
        name: String(location.name || "Supervisor verified work location").trim(),
        type: "SITE",
        plotNo: "",
        radiusM: Math.max(1, Number(location.radiusM || 150)),
        source: "SUPERVISOR_GPS",
      };
    } else {
      return res.status(400).json({
        success: false,
        code: "LOCATION_SELECTION_REQUIRED",
        message: "Choose supervisor current location or an existing plot/site",
      });
    }

    if (!ALLOWED_WORK_CATEGORIES.has(categoryKey)) return res.status(400).json({ success: false, code: "WORK_CATEGORY_REQUIRED", message: "Select a valid work category" });
    if (workDescription.length < 5) return res.status(400).json({ success: false, code: "WORK_DESCRIPTION_REQUIRED", message: "Enter a short work description" });
    if (!proofPhotoUrl) return res.status(400).json({ success: false, code: "WORK_PROOF_PHOTO_REQUIRED", message: "One work-area proof photo is required" });
    if (!["RECOMMEND_APPROVAL", "NOT_RECOMMENDED"].includes(recommendation)) return res.status(400).json({ success: false, code: "INVALID_RECOMMENDATION", message: "Invalid supervisor recommendation" });

    const previousStatus = request.status;
    request.supervisorVerification = {
      categoryKey,
      categoryName: ALLOWED_WORK_CATEGORIES.get(categoryKey),
      workDescription,
      locationSelectionMode,
      verifiedLocation,
      attendanceLocationId: attendanceLocation?._id || null,
      proofPhoto: {
        url: proofPhotoUrl,
        capturedAt: req.body?.proofPhoto?.capturedAt || new Date(),
        latitude: finiteNumber(req.body?.proofPhoto?.latitude),
        longitude: finiteNumber(req.body?.proofPhoto?.longitude),
      },
      note: String(req.body?.note || "").trim(),
      recommendation,
      durationType: "TODAY_ONLY",
      verifiedAt: new Date(),
      verifiedBy: staffId,
    };
    request.status = ATTENDANCE_APPROVAL_STATUS.ADMIN_REVIEW_PENDING;
    await request.save();

    await writeAttendanceApprovalAudit({
      requestId: request._id,
      workerId: request.workerId,
      action: ATTENDANCE_APPROVAL_AUDIT_ACTION.SUPERVISOR_VERIFIED,
      fromStatus: previousStatus,
      toStatus: request.status,
      actorType: "SUPERVISOR",
      actorId: staffId,
      metadata: { categoryKey, recommendation, locationSelectionMode, attendanceLocationId: attendanceLocation?._id ? String(attendanceLocation._id) : null, source: "PARTNER_APP" },
    });

    return res.json({ success: true, message: "Attendance request sent for admin approval", data: mapRequest(request) });
  } catch (error) {
    console.error("[attendance-approval][supervisor-verify]", error);
    return res.status(error.statusCode || 500).json({ success: false, code: error.code || "SUPERVISOR_ATTENDANCE_VERIFICATION_FAILED", message: error.message || "Unable to submit attendance verification" });
  }
}
