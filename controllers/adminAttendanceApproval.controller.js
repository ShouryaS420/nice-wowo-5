import mongoose from "mongoose";
import AttendanceApprovalRequest from "../models/attendanceApproval/AttendanceApprovalRequest.js";
import AttendanceAuthorization from "../models/attendanceApproval/AttendanceAuthorization.js";
import AttendanceApprovalAudit from "../models/attendanceApproval/AttendanceApprovalAudit.js";
import AttendanceLocation from "../models/AttendanceLocation.js";
import {
  ATTENDANCE_APPROVAL_STATUS,
  ATTENDANCE_AUTHORIZATION_STATUS,
  ATTENDANCE_APPROVAL_AUDIT_ACTION,
} from "../constants/attendanceApproval.js";
import { assertAttendanceApprovalTransition } from "../services/attendanceApproval/attendanceApprovalState.service.js";
import { writeAttendanceApprovalAudit } from "../services/attendanceApproval/attendanceApprovalAudit.service.js";
import { sendVendorNotification, getISTDateKey } from "../services/vendorNotificationService.js";
import { hasWorkerAttendanceEligibleExecutionJob } from "../services/executionJobs/workerActiveExecutionJob.service.js";
import {
  buildAttendanceApprovedAppEvent,
  buildAttendanceRejectedAppEvent,
} from "../services/realtime/workerAppEvent.service.js";
import { dispatchWorkerNotification } from "../services/notifications/workerNotificationOrchestrator.service.js";
import { upsertAdminApprovalAttendanceWindow } from "../services/attendanceWindows/workerAttendanceWindow.service.js";
import { resolveAttendanceApprovalSchedule } from "../services/attendanceApproval/attendanceApprovalRequest.service.js";

const SYSTEM_ADMIN_ID = new mongoose.Types.ObjectId("000000000000000000000001");

function adminActor(req) {
  const source = req.admin || req.user || req.staff || req.auth || {};
  const rawId = source.id || source._id || source.userId || source.sub;
  return {
    id: mongoose.isValidObjectId(rawId) ? new mongoose.Types.ObjectId(String(rawId)) : SYSTEM_ADMIN_ID,
    name: source.name || source.fullName || source.email || "Dashboard Admin",
  };
}

function objectId(value, label = "id") {
  if (!mongoose.isValidObjectId(value)) {
    const error = new Error(`Invalid ${label}`);
    error.statusCode = 400;
    error.code = "INVALID_OBJECT_ID";
    throw error;
  }
  return new mongoose.Types.ObjectId(String(value));
}

function parseDate(value, label) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) {
    const error = new Error(`${label} is required`);
    error.statusCode = 400;
    error.code = "INVALID_ATTENDANCE_WINDOW";
    throw error;
  }
  return date;
}

function ensureWindow(openAt, closeAt, label) {
  if (closeAt <= openAt) {
    const error = new Error(`${label} close time must be after open time`);
    error.statusCode = 400;
    error.code = "INVALID_ATTENDANCE_WINDOW";
    throw error;
  }
}


function mapRequest(request, authorization = null, audit = []) {
  return {
    id: String(request._id),
    status: request.status,
    requestedDateKey: request.requestedDateKey,
    requestedAt: request.requestedAt,
    worker: request.workerSnapshot || {},
    requestedLocation: request.requestedLocation,
    requestSchedule: request.requestSchedule || null,
    supervisorId: request.assignedSupervisorId,
    supervisorAssignment: request.supervisorAssignment,
    supervisorVerification: request.supervisorVerification || {},
    adminReview: request.adminReview || {},
    expiresAt: request.expiresAt,
    authorization,
    audit,
  };
}

export async function listAdminAttendanceApprovals(req, res) {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    const status = String(req.query.status || "ADMIN_REVIEW_PENDING").trim().toUpperCase();
    const search = String(req.query.search || "").trim();

    const query = {};
    if (status && status !== "ALL") query.status = status;
    if (search) {
      query.$or = [
        { "workerSnapshot.name": { $regex: search, $options: "i" } },
        { "workerSnapshot.mobile": { $regex: search, $options: "i" } },
        { "supervisorVerification.workDescription": { $regex: search, $options: "i" } },
        { "supervisorVerification.categoryName": { $regex: search, $options: "i" } },
      ];
    }

    const [rows, total, countsRows] = await Promise.all([
      AttendanceApprovalRequest.find(query)
        .sort({ requestedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AttendanceApprovalRequest.countDocuments(query),
      AttendanceApprovalRequest.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
    ]);

    const counts = {};
    countsRows.forEach((item) => { counts[item._id] = item.count; });

    return res.json({
      success: true,
      data: rows.map((row) => mapRequest(row)),
      counts,
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
        hasMore: page * limit < total,
      },
    });
  } catch (error) {
    console.error("[attendance-approval][admin-list]", error);
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code || "ADMIN_ATTENDANCE_APPROVAL_LIST_FAILED",
      message: error.message || "Unable to load attendance approval requests",
    });
  }
}

export async function getAdminAttendanceApproval(req, res) {
  try {
    const requestId = objectId(req.params.requestId, "request id");
    const request = await AttendanceApprovalRequest.findById(requestId).lean();
    if (!request) {
      return res.status(404).json({ success: false, code: "ATTENDANCE_APPROVAL_REQUEST_NOT_FOUND", message: "Attendance approval request not found" });
    }

    const [authorization, audit, locations] = await Promise.all([
      AttendanceAuthorization.findOne({ requestId }).lean(),
      AttendanceApprovalAudit.find({ requestId }).sort({ occurredAt: 1 }).lean(),
      AttendanceLocation.find({ isActive: true, type: { $in: ["SITE", "PLOT", "OFFICE"] } })
        .select("name address lat lng radiusM type parentCommunityId")
        .sort({ name: 1 })
        .lean(),
    ]);

    await writeAttendanceApprovalAudit({
      requestId,
      workerId: request.workerId,
      action: ATTENDANCE_APPROVAL_AUDIT_ACTION.REQUEST_READ,
      fromStatus: request.status,
      toStatus: request.status,
      actorType: "ADMIN",
      actorId: adminActor(req).id,
      metadata: { source: "DASHBOARD" },
    });

    return res.json({
      success: true,
      data: mapRequest(request, authorization, audit),
      options: {
        attendanceLocations: locations,
        supervisorVerifiedLocation: request.supervisorVerification?.verifiedLocation || null,
        supervisorAttendanceLocationId: request.supervisorVerification?.attendanceLocationId || null,
        canCreateFromSupervisorGps:
          request.supervisorVerification?.locationSelectionMode === "SUPERVISOR_GPS" &&
          Number.isFinite(Number(request.supervisorVerification?.verifiedLocation?.latitude)) &&
          Number.isFinite(Number(request.supervisorVerification?.verifiedLocation?.longitude)),
        paymentTypes: ["HAJARI_BASED", "NO_WAGE_ATTENDANCE", "ADMIN_FIXED_AMOUNT"],
      },
    });
  } catch (error) {
    console.error("[attendance-approval][admin-detail]", error);
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code || "ADMIN_ATTENDANCE_APPROVAL_DETAIL_FAILED",
      message: error.message || "Unable to load attendance approval request",
    });
  }
}

export async function approveAdminAttendanceApproval(req, res) {
  const session = await mongoose.startSession();
  try {
    const requestId = objectId(req.params.requestId, "request id");
    const actor = adminActor(req);
    const requestedAttendanceLocationId = req.body.attendanceLocationId
      ? objectId(req.body.attendanceLocationId, "attendance location id")
      : null;
    const createFromSupervisorVerifiedLocation =
      req.body.createFromSupervisorVerifiedLocation === true ||
      String(req.body.createFromSupervisorVerifiedLocation || "").toLowerCase() === "true";
    let approvedDateKey = String(req.body.approvedDateKey || "").trim();
    let shiftCode = String(req.body.shiftCode || "").trim();
    const paymentType = String(req.body.paymentType || "NO_WAGE_ATTENDANCE").trim().toUpperCase();
    const dailyRate = Math.max(0, Number(req.body.dailyRate || 0));
    const fixedAmount = Math.max(0, Number(req.body.fixedAmount || 0));
    let checkInOpenAt = parseDate(req.body.checkInOpenAt, "Check-in open time");
    let checkInCloseAt = parseDate(req.body.checkInCloseAt, "Check-in close time");
    let checkoutOpenAt = parseDate(req.body.checkoutOpenAt, "Checkout open time");
    let checkoutCloseAt = parseDate(req.body.checkoutCloseAt, "Checkout close time");
    let expiresAt = parseDate(req.body.expiresAt || checkoutCloseAt, "Approval expiry");

    if (!approvedDateKey) {
      return res.status(400).json({ success: false, code: "APPROVED_DATE_REQUIRED", message: "Approved date is required" });
    }
    if (!["HAJARI_BASED", "NO_WAGE_ATTENDANCE", "ADMIN_FIXED_AMOUNT"].includes(paymentType)) {
      return res.status(400).json({ success: false, code: "INVALID_PAYMENT_TYPE", message: "Select a valid payment treatment" });
    }
    if (paymentType === "HAJARI_BASED" && dailyRate <= 0) {
      return res.status(400).json({ success: false, code: "DAILY_RATE_REQUIRED", message: "Daily rate is required for Hajari-based attendance" });
    }
    if (paymentType === "ADMIN_FIXED_AMOUNT" && fixedAmount <= 0) {
      return res.status(400).json({ success: false, code: "FIXED_AMOUNT_REQUIRED", message: "Fixed amount is required" });
    }

    ensureWindow(checkInOpenAt, checkInCloseAt, "Check-in");
    ensureWindow(checkoutOpenAt, checkoutCloseAt, "Checkout");
    if (checkoutOpenAt < checkInOpenAt || expiresAt < checkoutCloseAt) {
      return res.status(400).json({ success: false, code: "INVALID_ATTENDANCE_WINDOW", message: "Attendance windows are not in a valid order" });
    }

    let result;
    await session.withTransaction(async () => {
      const request = await AttendanceApprovalRequest.findById(requestId).session(session);
      if (!request) {
        const error = new Error("Attendance approval request not found");
        error.statusCode = 404;
        error.code = "ATTENDANCE_APPROVAL_REQUEST_NOT_FOUND";
        throw error;
      }

      assertAttendanceApprovalTransition(request.status, ATTENDANCE_APPROVAL_STATUS.APPROVED);

      let scheduled = request.requestSchedule || {};

      // Precision rule:
      // If supervisor/admin finishes the approval after the originally
      // scheduled check-in window has already closed, never create a useless
      // expired authorization. Re-resolve the applicable attendance window at
      // decision time. After 10:00 IST this automatically becomes tomorrow.
      const approvalDecisionAt = new Date();
      const scheduledCloseAt = scheduled.checkInCloseAt
        ? new Date(scheduled.checkInCloseAt)
        : null;
      const scheduledWindowExpired =
        scheduledCloseAt &&
        !Number.isNaN(scheduledCloseAt.getTime()) &&
        approvalDecisionAt > scheduledCloseAt;

      if (scheduledWindowExpired) {
        const rolledSchedule =
          resolveAttendanceApprovalSchedule(approvalDecisionAt);

        scheduled = rolledSchedule;
        approvedDateKey = rolledSchedule.targetDateKey;
        shiftCode = rolledSchedule.shiftCode;
        checkInOpenAt = new Date(rolledSchedule.checkInOpenAt);
        checkInCloseAt = new Date(rolledSchedule.checkInCloseAt);
        checkoutOpenAt = new Date(rolledSchedule.checkoutOpenAt);
        checkoutCloseAt = new Date(rolledSchedule.checkoutCloseAt);
        expiresAt = new Date(rolledSchedule.checkoutCloseAt);

        request.requestSchedule = rolledSchedule;
        request.requestedDateKey = rolledSchedule.targetDateKey;
        request.expiresAt = new Date(rolledSchedule.checkoutCloseAt);
      }

      if (
        scheduled.targetDateKey &&
        approvedDateKey !== scheduled.targetDateKey
      ) {
        const error = new Error(
          scheduled.isNextDay
            ? "This request is scheduled for tomorrow. Approve it for the scheduled date."
            : "Approve this request for its scheduled attendance date."
        );
        error.statusCode = 409;
        error.code = "ATTENDANCE_APPROVAL_DATE_MISMATCH";
        throw error;
      }

      if (
        scheduled.shiftCode &&
        shiftCode !== scheduled.shiftCode
      ) {
        const error = new Error(
          "The selected shift does not match the backend-scheduled shift."
        );
        error.statusCode = 409;
        error.code = "ATTENDANCE_APPROVAL_SHIFT_MISMATCH";
        throw error;
      }

      const scheduledTimes = [
        ["checkInOpenAt", checkInOpenAt],
        ["checkInCloseAt", checkInCloseAt],
        ["checkoutOpenAt", checkoutOpenAt],
        ["checkoutCloseAt", checkoutCloseAt],
      ];

      for (const [field, submitted] of scheduledTimes) {
        if (
          scheduled[field] &&
          Math.abs(
            new Date(scheduled[field]).getTime() -
            new Date(submitted).getTime()
          ) > 60_000
        ) {
          const error = new Error(
            "Attendance timings must match the backend-scheduled shift."
          );
          error.statusCode = 409;
          error.code = "ATTENDANCE_APPROVAL_WINDOW_MISMATCH";
          throw error;
        }
      }

      if (await hasWorkerAttendanceEligibleExecutionJob(request.workerId)) {
        const error = new Error("Worker now has an active assigned job. Use execution-job attendance.");
        error.statusCode = 409;
        error.code = "ACTIVE_EXECUTION_JOB_EXISTS";
        throw error;
      }

      let location = null;

      if (requestedAttendanceLocationId) {
        location = await AttendanceLocation.findOne({
          _id: requestedAttendanceLocationId,
          isActive: true,
          type: { $in: ["SITE", "PLOT", "OFFICE"] },
        }).session(session);
      } else if (createFromSupervisorVerifiedLocation) {
        const verified = request.supervisorVerification?.verifiedLocation || {};
        const latitude = Number(verified.latitude);
        const longitude = Number(verified.longitude);

        if (
          request.supervisorVerification?.locationSelectionMode !== "SUPERVISOR_GPS" ||
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude)
        ) {
          const error = new Error("Supervisor verified GPS is unavailable");
          error.statusCode = 400;
          error.code = "SUPERVISOR_VERIFIED_LOCATION_UNAVAILABLE";
          throw error;
        }

        location = new AttendanceLocation({
          type: "SITE",
          name:
            String(req.body.locationName || "").trim() ||
            `${request.supervisorVerification?.categoryName || "Approved work"} - ${request.workerSnapshot?.name || "Worker"}`,
          address: verified.address || "Supervisor verified work location",
          lat: latitude,
          lng: longitude,
          radiusM: Number(verified.radiusM || 150),
          isActive: true,
          attendancePolicy: { requireAssignment: false },
          meta: {
            source: "ATTENDANCE_APPROVAL_SUPERVISOR_GPS",
            attendanceApprovalRequestId: request._id,
            supervisorId: request.assignedSupervisorId,
            createdByAdminId: actor.id,
          },
        });
        await location.save({ session });
      }

      if (!location || !Number.isFinite(location.lat) || !Number.isFinite(location.lng)) {
        const error = new Error("Select the supervisor verified plot/site or create a site from supervisor GPS");
        error.statusCode = 400;
        error.code = "INVALID_ATTENDANCE_LOCATION";
        throw error;
      }

      const existing = await AttendanceAuthorization.findOne({
        workerId: request.workerId,
        approvedDateKey,
        status: { $in: [ATTENDANCE_AUTHORIZATION_STATUS.APPROVED, ATTENDANCE_AUTHORIZATION_STATUS.CHECKED_IN] },
      }).session(session);

      if (existing && String(existing.requestId) !== String(request._id)) {
        const error = new Error("Worker already has an active attendance authorization for this date");
        error.statusCode = 409;
        error.code = "DUPLICATE_ATTENDANCE_AUTHORIZATION";
        throw error;
      }

      const authorization = await AttendanceAuthorization.findOneAndUpdate(
        { requestId: request._id },
        {
          $set: {
            authorizationType: "NON_JOB_ATTENDANCE",
            workerId: request.workerId,
            supervisorId: request.assignedSupervisorId,
            attendanceLocationId: location._id,
            approvedDateKey,
            shiftCode,
            checkInOpenAt,
            checkInCloseAt,
            checkoutOpenAt,
            checkoutCloseAt,
            approvedLocationSnapshot: {
              name: location.name,
              address: location.address || "",
              latitude: location.lat,
              longitude: location.lng,
              radiusM: location.radiusM || 150,
            },
            paymentConfig: {
              type: paymentType,
              dailyRate: paymentType === "HAJARI_BASED" ? dailyRate : 0,
              fixedAmount: paymentType === "ADMIN_FIXED_AMOUNT" ? fixedAmount : 0,
              currency: "INR",
            },
            status: ATTENDANCE_AUTHORIZATION_STATUS.APPROVED,
            approvedBy: actor.id,
            approvedAt: new Date(),
            adminNote: String(req.body.note || "").trim(),
            expiresAt,
          },
        },
        { new: true, upsert: true, setDefaultsOnInsert: true, session }
      );

      await upsertAdminApprovalAttendanceWindow({
        authorization,
        requestId: request._id,
        session,
      });

      const previousStatus = request.status;
      request.status = ATTENDANCE_APPROVAL_STATUS.APPROVED;
      request.adminReview = {
        decision: "APPROVED",
        attendanceLocationId: location._id,
        approvedDateKey,
        shiftCode,
        checkInOpenAt,
        checkInCloseAt,
        checkoutOpenAt,
        checkoutCloseAt,
        paymentType,
        dailyRate: paymentType === "HAJARI_BASED" ? dailyRate : 0,
        fixedAmount: paymentType === "ADMIN_FIXED_AMOUNT" ? fixedAmount : 0,
        note: String(req.body.note || "").trim(),
        clarificationMessage: "",
        reviewedAt: new Date(),
        reviewedBy: actor.id,
      };
      await request.save({ session });

      await AttendanceApprovalAudit.create(
        [
          {
            requestId: request._id,
            workerId: request.workerId,
            action: ATTENDANCE_APPROVAL_AUDIT_ACTION.ADMIN_APPROVED,
            fromStatus: previousStatus,
            toStatus: request.status,
            actorType: "ADMIN",
            actorId: actor.id,
            metadata: {
              source: "DASHBOARD",
              attendanceLocationId: String(location._id),
              approvedDateKey,
              paymentType,
              authorizationId: String(authorization._id),
            },
          },
          {
            requestId: request._id,
            workerId: request.workerId,
            action: ATTENDANCE_APPROVAL_AUDIT_ACTION.AUTHORIZATION_CREATED,
            fromStatus: request.status,
            toStatus: request.status,
            actorType: "SYSTEM",
            actorId: actor.id,
            metadata: {
              authorizationId: String(authorization._id),
            },
          },
        ],
        {
          session,
          ordered: true,
        }
      );

      result = { request: request.toObject(), authorization: authorization.toObject() };
    });

    try {
      const approvedEvent = buildAttendanceApprovedAppEvent(result);
      await dispatchWorkerNotification({
        io: req.app.get("io"),
        workerId: result.request.workerId,
        event: approvedEvent,
      });
    } catch (error) {
      console.error(
        "[attendance-approval][worker-approved-realtime]",
        error
      );
    }

    sendVendorNotification({
      vendorId: result.request.workerId,
      type: "ATTENDANCE_APPROVAL_APPROVED",
      title: "Attendance approved",
      body: "Your attendance request has been approved. You can check in during the approved time window.",
      data: { requestId: String(result.request._id), authorizationId: String(result.authorization._id) },
      dateKey: approvedDateKey,
      cooldownMinutes: 0,
      maxPerDay: 5,
    }).catch((error) => console.error("[attendance-approval][worker-approved-notification]", error));

    return res.json({
      success: true,
      message: "Attendance request approved",
      data: mapRequest(result.request, result.authorization),
    });
  } catch (error) {
    console.error("[attendance-approval][admin-approve]", error);
    return res.status(error.statusCode || (error.code === 11000 ? 409 : 500)).json({
      success: false,
      code: error.code === 11000 ? "DUPLICATE_ATTENDANCE_AUTHORIZATION" : (error.code || "ADMIN_ATTENDANCE_APPROVAL_FAILED"),
      message: error.message || "Unable to approve attendance request",
    });
  } finally {
    await session.endSession();
  }
}

export async function rejectAdminAttendanceApproval(req, res) {
  try {
    const requestId = objectId(req.params.requestId, "request id");
    const actor = adminActor(req);
    const reason = String(req.body.reason || req.body.note || "").trim();
    if (reason.length < 3) {
      return res.status(400).json({ success: false, code: "REJECTION_REASON_REQUIRED", message: "Enter a rejection reason" });
    }

    const request = await AttendanceApprovalRequest.findById(requestId);
    if (!request) return res.status(404).json({ success: false, code: "ATTENDANCE_APPROVAL_REQUEST_NOT_FOUND", message: "Attendance approval request not found" });

    assertAttendanceApprovalTransition(request.status, ATTENDANCE_APPROVAL_STATUS.REJECTED);
    const previousStatus = request.status;
    request.status = ATTENDANCE_APPROVAL_STATUS.REJECTED;
    request.rejectionCooldownUntil = request.expiresAt;
    request.adminReview = {
      decision: "REJECTED",
      note: reason,
      clarificationMessage: "",
      reviewedAt: new Date(),
      reviewedBy: actor.id,
    };
    await request.save();

    await writeAttendanceApprovalAudit({
      requestId: request._id,
      workerId: request.workerId,
      action: ATTENDANCE_APPROVAL_AUDIT_ACTION.ADMIN_REJECTED,
      fromStatus: previousStatus,
      toStatus: request.status,
      actorType: "ADMIN",
      actorId: actor.id,
      metadata: { source: "DASHBOARD", reason },
    });

    try {
      const rejectedEvent = buildAttendanceRejectedAppEvent({ request, reason });
      await dispatchWorkerNotification({
        io: req.app.get("io"),
        workerId: request.workerId,
        event: rejectedEvent,
      });
    } catch (error) {
      console.error(
        "[attendance-approval][worker-rejected-realtime]",
        error
      );
    }

    sendVendorNotification({
      vendorId: request.workerId,
      type: "ATTENDANCE_APPROVAL_REJECTED",
      title: "Attendance request not approved",
      body: "Do not start attendance without an assigned job or approved attendance request.",
      data: { requestId: String(request._id) },
      dateKey: request.requestedDateKey || getISTDateKey(),
      cooldownMinutes: 0,
      maxPerDay: 5,
    }).catch((error) => console.error("[attendance-approval][worker-rejected-notification]", error));

    return res.json({ success: true, message: "Attendance request rejected", data: mapRequest(request.toObject()) });
  } catch (error) {
    console.error("[attendance-approval][admin-reject]", error);
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code || "ADMIN_ATTENDANCE_REJECTION_FAILED",
      message: error.message || "Unable to reject attendance request",
    });
  }
}

export async function requestAttendanceApprovalClarification(req, res) {
  try {
    const requestId = objectId(req.params.requestId, "request id");
    const actor = adminActor(req);
    const message = String(req.body.message || "").trim();
    if (message.length < 3) {
      return res.status(400).json({ success: false, code: "CLARIFICATION_MESSAGE_REQUIRED", message: "Enter the clarification required" });
    }

    const request = await AttendanceApprovalRequest.findById(requestId);
    if (!request) return res.status(404).json({ success: false, code: "ATTENDANCE_APPROVAL_REQUEST_NOT_FOUND", message: "Attendance approval request not found" });
    if (request.status !== ATTENDANCE_APPROVAL_STATUS.ADMIN_REVIEW_PENDING) {
      return res.status(409).json({ success: false, code: "REQUEST_NOT_PENDING_ADMIN_REVIEW", message: "Only pending requests can be sent for clarification" });
    }

    request.adminReview = {
      ...(request.adminReview?.toObject?.() || request.adminReview || {}),
      decision: "CLARIFICATION_REQUESTED",
      clarificationMessage: message,
      note: "",
      reviewedAt: new Date(),
      reviewedBy: actor.id,
    };
    await request.save();

    await writeAttendanceApprovalAudit({
      requestId: request._id,
      workerId: request.workerId,
      action: ATTENDANCE_APPROVAL_AUDIT_ACTION.CLARIFICATION_REQUESTED,
      fromStatus: request.status,
      toStatus: request.status,
      actorType: "ADMIN",
      actorId: actor.id,
      metadata: { source: "DASHBOARD", message },
    });

    return res.json({ success: true, message: "Clarification requested", data: mapRequest(request.toObject()) });
  } catch (error) {
    console.error("[attendance-approval][admin-clarification]", error);
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code || "ADMIN_ATTENDANCE_CLARIFICATION_FAILED",
      message: error.message || "Unable to request clarification",
    });
  }
}
