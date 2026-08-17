import mongoose from "mongoose";
import AttendanceSession from "../models/AttendanceSession.js";
import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../models/executionJobs/ExecutionJobAuditLog.js";
import JobProgressEntry from "../models/executionJobs/JobProgressEntry.js";

function workerIdFrom(req) {
  return req.vendorUser?._id || req.vendorUser?.id || req.user?._id || req.user?.id || null;
}
function supervisorIdFrom(req) {
  return req.vendorUser?._id || req.vendorUser?.id || req.staff?._id || req.staff?.id || req.user?._id || req.user?.id || null;
}
function todayKey() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function httpError(message, statusCode, code, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  error.details = details;
  return error;
}

async function loadWorkerAssignment(jobId, workerId, session = null) {
  const query = ExecutionJobAssignment.findOne({ executionJobId: jobId, status: { $ne: "CANCELLED" } });
  if (session) query.session(session);
  const assignment = await query;
  if (!assignment) throw httpError("Execution Job assignment not found", 404, "JOB_ASSIGNMENT_NOT_FOUND");
  const assignedWorker = (assignment.workers || []).find((row) =>
    String(row?.workerId || "") === String(workerId) && ["ASSIGNED", "ACCEPTED"].includes(String(row?.status || ""))
  );
  if (!assignedWorker) throw httpError("Worker is not active on this Job", 403, "WORKER_NOT_ACTIVE_ON_JOB");
  return { assignment, assignedWorker };
}

async function buildSummary(jobId) {
  const job = await ExecutionJob.findById(jobId).lean();
  if (!job) return null;
  const rows = await JobProgressEntry.find({ executionJobId: jobId }).sort({ createdAt: -1 }).lean();
  const submitted = rows.reduce((s, r) => s + Number(r.quantitySubmitted || 0), 0);
  const approved = rows.reduce((s, r) => s + Number(r.review?.approvedQuantity || 0), 0);
  const rejected = rows.reduce((s, r) => s + Number(r.review?.rejectedQuantity || 0), 0);
  const pending = rows.reduce((s, r) => ["SUBMITTED", "PARTIALLY_APPROVED", "REWORK_REQUIRED"].includes(r.status) ? s + Number(r.quantitySubmitted || 0) - Number(r.review?.approvedQuantity || 0) : s, 0);
  const planned = Number(job.quantity?.planned || 0);
  return {
    plannedQuantity: planned,
    submittedQuantity: submitted,
    approvedQuantity: approved,
    rejectedQuantity: rejected,
    pendingReviewQuantity: Math.max(0, pending),
    remainingQuantity: Math.max(0, planned - approved),
    unit: job.quantity?.unit || "",
    jobStatus: job.status,
    completionRequested: rows.some((r) => r.completionRequested && ["SUBMITTED", "PARTIALLY_APPROVED", "APPROVED"].includes(r.status)),
    hasPendingReview: rows.some((r) => r.status === "SUBMITTED"),
    hasOpenRework: rows.some((r) => r.status === "REWORK_REQUIRED"),
    entries: rows,
  };
}

export async function submitWorkerJobProgress(req, res) {
  const session = await mongoose.startSession();
  try {
    const workerId = workerIdFrom(req);
    const { jobId } = req.params;
    if (!workerId) return res.status(401).json({ success: false, code: "WORKER_AUTH_REQUIRED", message: "Worker authentication required" });
    const quantitySubmitted = Number(req.body?.quantitySubmitted);
    if (!Number.isFinite(quantitySubmitted) || quantitySubmitted <= 0) {
      return res.status(400).json({ success: false, code: "PROGRESS_QUANTITY_REQUIRED", message: "A positive completed quantity is required" });
    }

    let created;
    await session.withTransaction(async () => {
      const job = await ExecutionJob.findById(jobId).session(session);
      if (!job) throw httpError("Execution Job not found", 404, "EXECUTION_JOB_NOT_FOUND");
      if (!["READY_TO_START", "IN_PROGRESS", "REWORK_REQUIRED"].includes(job.status)) {
        throw httpError(
          job.status === "BLOCKED" ? "Resolve the Job blocker before submitting progress" : "This Job is not open for progress submission",
          409,
          job.status === "BLOCKED" ? "JOB_BLOCKED" : "JOB_NOT_OPEN_FOR_PROGRESS"
        );
      }

      const { assignment, assignedWorker } = await loadWorkerAssignment(jobId, workerId, session);
      const checkInRequired = job.attendanceConfig?.checkInRequired !== false;
      let attendanceSessionId = null;
      if (checkInRequired) {
        const openAttendance = await AttendanceSession.findOne({
          vendorId: workerId,
          status: "OPEN",
          "executionJob.executionJobId": job._id,
        }).session(session);
        if (!openAttendance) {
          throw httpError("Check in to this Job before submitting progress", 409, "ACTIVE_JOB_ATTENDANCE_REQUIRED");
        }
        attendanceSessionId = openAttendance._id;
      }

      const rows = await JobProgressEntry.find({ executionJobId: jobId }).session(session).lean();
      const approvedQuantity = rows.reduce((sum, row) => sum + Number(row.review?.approvedQuantity || 0), 0);
      const remainingQuantity = Math.max(0, Number(job.quantity?.planned || 0) - approvedQuantity);
      if (remainingQuantity > 0 && quantitySubmitted > remainingQuantity + 0.0001) {
        throw httpError(
          `Submitted quantity cannot exceed the remaining ${remainingQuantity} ${job.quantity?.unit || "units"}`,
          400,
          "PROGRESS_EXCEEDS_REMAINING_QUANTITY",
          { remainingQuantity, submittedQuantity: quantitySubmitted }
        );
      }

      const proofUrls = Array.isArray(req.body?.proofUrls) ? req.body.proofUrls.filter(Boolean).slice(0, 10) : [];
      const blocker = {
        isBlocked: Boolean(req.body?.blocker?.isBlocked),
        code: String(req.body?.blocker?.code || "").trim().toUpperCase(),
        note: String(req.body?.blocker?.note || "").trim(),
      };
      if (!blocker.isBlocked && proofUrls.length === 0) {
        throw httpError("Add at least one site proof photo before submitting progress", 400, "PROGRESS_PROOF_REQUIRED");
      }
      if (blocker.isBlocked && !blocker.note) {
        throw httpError("Explain the site blocker before submitting", 400, "BLOCKER_NOTE_REQUIRED");
      }

      const completionRequested = Boolean(req.body?.completionRequested);
      if (completionRequested && quantitySubmitted + 0.0001 < remainingQuantity) {
        throw httpError(
          "Completion can be requested only when this submission covers the remaining planned quantity",
          400,
          "COMPLETION_QUANTITY_INCOMPLETE",
          { remainingQuantity, submittedQuantity: quantitySubmitted }
        );
      }

      const documents = await JobProgressEntry.create([{
        executionJobId: jobId,
        assignmentId: assignment._id,
        attendanceSessionId,
        workerId,
        workerRoleKey: assignedWorker.roleKey || "",
        workerRoleName: assignedWorker.roleName || "",
        dateKey: req.body?.dateKey || todayKey(),
        quantitySubmitted,
        unit: String(req.body?.unit || job.quantity?.unit || "").toUpperCase(),
        workLocationLabel: req.body?.workLocationLabel || job.workLocation?.locationLabel || "",
        notes: req.body?.notes || "",
        proofUrls,
        measurements: Array.isArray(req.body?.measurements) ? req.body.measurements.slice(0, 20) : [],
        blocker,
        completionRequested,
      }], { session });
      created = documents[0];

      job.quantity.submitted = Number(job.quantity.submitted || 0) + quantitySubmitted;
      if (blocker.isBlocked) {
        job.status = "BLOCKED";
        job.statusReason = blocker.note || blocker.code || "Worker reported blocker";
      } else {
        job.status = completionRequested ? "SUBMITTED_FOR_COMPLETION" : "IN_PROGRESS";
        job.statusReason = completionRequested ? "Worker requested completion verification" : "Worker progress submitted";
      }
      await job.save({ session });

      await ExecutionJobAuditLog.create([{
        executionJobId: jobId,
        action: blocker.isBlocked ? "WORKER_BLOCKER_REPORTED" : "WORKER_PROGRESS_SUBMITTED",
        actorType: "WORKER",
        actorId: workerId,
        after: {
          progressEntryId: created._id,
          quantitySubmitted,
          completionRequested,
          blocker,
          attendanceSessionId,
        },
        reason: blocker.note || req.body?.notes || "",
      }], { session });
    });

    const summary = await buildSummary(jobId);
    return res.status(201).json({ success: true, message: "Job progress submitted", data: { entry: created, summary } });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      details: error.details,
      message: error.message || "Unable to submit Job progress",
    });
  } finally {
    await session.endSession();
  }
}

export async function listWorkerJobProgress(req, res) {
  try {
    const workerId = workerIdFrom(req);
    const { jobId } = req.params;
    if (!workerId) return res.status(401).json({ success: false, code: "WORKER_AUTH_REQUIRED", message: "Worker authentication required" });
    await loadWorkerAssignment(jobId, workerId);
    const summary = await buildSummary(jobId);
    return res.json({ success: true, data: summary });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ success: false, code: error.code, message: error.message || "Unable to load Job progress" });
  }
}

export async function getSupervisorJobProgress(req, res) {
  try {
    const supervisorId = supervisorIdFrom(req);
    const { jobId } = req.params;
    const assignment = await ExecutionJobAssignment.findOne({ executionJobId: jobId, supervisorId, status: { $ne: "CANCELLED" } }).lean();
    if (!assignment) return res.status(403).json({ success: false, code: "SUPERVISOR_NOT_ASSIGNED", message: "This Job is not assigned to you" });
    const summary = await buildSummary(jobId);
    return res.json({ success: true, data: summary });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to load Job progress" });
  }
}
