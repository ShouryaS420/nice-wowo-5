import AttendanceApprovalRequest from "../models/attendanceApproval/AttendanceApprovalRequest.js";
import AttendanceAuthorization from "../models/attendanceApproval/AttendanceAuthorization.js";
import {
  createWorkerAttendanceApprovalRequest,
  getCurrentWorkerAttendanceApproval,
  resolveAttendanceApprovalSchedule,
  getISTDateKey,
} from "../services/attendanceApproval/attendanceApprovalRequest.service.js";
import {
  buildAttendanceApprovedAppEvent,
  buildAttendanceRejectedAppEvent,
} from "../services/realtime/workerAppEvent.service.js";

function sendError(res, error) {
  const status = Number(error?.statusCode || 500);
  const isServerError = status >= 500;

  if (isServerError) {
    console.error(
      "[attendance-approval] Worker request failed:",
      error
    );
  }

  return res.status(status).json({
    success: false,
    code: isServerError
      ? "ATTENDANCE_APPROVAL_REQUEST_FAILED"
      : error?.code || "ATTENDANCE_APPROVAL_ERROR",
    message: isServerError
      ? "We could not process your attendance request. Please try again."
      : error?.message ||
      "Unable to process attendance approval request",
    details: isServerError
      ? undefined
      : error?.details || undefined,
  });
}

export async function requestAttendanceApproval(req, res) {
  try {
    const result = await createWorkerAttendanceApprovalRequest({
      worker: req.vendor,
      location: req.body?.location || req.body || {},
      device: {
        deviceId: req.body?.deviceId || req.headers["x-device-id"] || "",
        platform: req.body?.platform || "",
        appVersion: req.body?.appVersion || "",
      },
    });

    return res.status(result.created ? 201 : 200).json({
      success: true,
      created: result.created,
      duplicate: result.duplicate,
      message: result.request?.requestSchedule?.isNextDay
        ? "Attendance approval scheduled for tomorrow"
        : result.created
          ? "Attendance approval request sent"
          : "Attendance approval request is already pending",
      request: result.request,
      schedule: result.request?.requestSchedule || null,
    });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function getCurrentAttendanceApproval(req, res) {
  try {
    const request = await getCurrentWorkerAttendanceApproval(req.vendor._id);
    const authorization = request
      ? await AttendanceAuthorization.findOne({
        requestId: request._id,
        workerId: req.vendor._id,
        status: { $in: ["APPROVED", "CHECKED_IN"] },
      }).lean()
      : null;

    res.set({
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Pragma: "no-cache",
      Expires: "0",
    });

    const now = new Date();
    const todayKey = getISTDateKey(now);
    const requestStatus = String(request?.status || "").toUpperCase();
    const approvedDateKey = String(
      authorization?.approvedDateKey ||
      request?.adminReview?.approvedDateKey ||
      request?.requestSchedule?.targetDateKey ||
      request?.requestedDateKey ||
      ""
    );
    const checkInOpenMs = authorization?.checkInOpenAt
      ? new Date(authorization.checkInOpenAt).getTime()
      : NaN;
    const checkInCloseMs = authorization?.checkInCloseAt
      ? new Date(authorization.checkInCloseAt).getTime()
      : NaN;
    const checkInWindowExpired =
      Number.isFinite(checkInCloseMs) && now.getTime() > checkInCloseMs;
    const approvedForFutureDate =
      Boolean(approvedDateKey) && approvedDateKey > todayKey;
    const staleRejectedDate =
      requestStatus === "REJECTED" &&
      Boolean(request?.requestedDateKey) &&
      String(request.requestedDateKey) <
        String(resolveAttendanceApprovalSchedule(now).targetDateKey || "");

    const uiState = ["SUPERVISOR_REVIEW_PENDING", "ADMIN_REVIEW_PENDING"].includes(requestStatus)
      ? "APPROVAL_PENDING"
      : requestStatus === "APPROVED" && authorization && checkInWindowExpired
        ? "APPROVED_CHECKIN_WINDOW_EXPIRED"
        : requestStatus === "APPROVED" && authorization && approvedForFutureDate
          ? "APPROVED_NON_JOB_SCHEDULED"
          : requestStatus === "APPROVED"
            ? "APPROVED_NON_JOB_CHECKIN"
            : staleRejectedDate
              ? "APPROVAL_REQUIRED_NEXT_WINDOW"
              : requestStatus === "REJECTED"
                ? "APPROVAL_REJECTED"
                : requestStatus || "NO_REQUEST";

    let recoveryEvent = null;

    if (requestStatus === "APPROVED" && authorization) {
      recoveryEvent = buildAttendanceApprovedAppEvent({
        request,
        authorization,
      });
    } else if (requestStatus === "REJECTED" && !staleRejectedDate) {
      recoveryEvent = buildAttendanceRejectedAppEvent({
        request,
        reason: request?.adminReview?.note || "",
      });
    }

    return res.json({
      success: true,
      request,
      authorization,
      schedule: request?.requestSchedule || null,
      uiState,
      recoveryEvent,
      nextRequestSchedule:
        uiState === "APPROVED_CHECKIN_WINDOW_EXPIRED" ||
        uiState === "APPROVAL_REQUIRED_NEXT_WINDOW"
          ? resolveAttendanceApprovalSchedule(now)
          : null,
      serverTime: now.toISOString(),
    });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function getAttendanceApprovalHistory(req, res) {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const requests = await AttendanceApprovalRequest.find({ workerId: req.vendor._id })
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate("assignedSupervisorId", "name role")
      .lean();
    return res.json({ success: true, requests });
  } catch (error) {
    return sendError(res, error);
  }
}
