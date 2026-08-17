import mongoose from "mongoose";
import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../models/executionJobs/ExecutionJobAssignment.js";
import JobProgressEntry from "../models/executionJobs/JobProgressEntry.js";
import ExecutionJobAuditLog from "../models/executionJobs/ExecutionJobAuditLog.js";

function supervisorIdFrom(req) {
  return req.vendorUser?._id || req.vendorUser?.id || req.staff?._id || req.staff?.id || req.user?._id || req.user?.id || null;
}

function bad(message, statusCode = 400, code = "INVALID_REVIEW") {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

async function assertAssignedSupervisor(jobId, supervisorId, session) {
  const assignment = await ExecutionJobAssignment.findOne({
    executionJobId: jobId,
    supervisorId,
    status: { $ne: "CANCELLED" },
  }).session(session);
  if (!assignment) throw bad("This Job is not assigned to you", 403, "SUPERVISOR_NOT_ASSIGNED");
  return assignment;
}

async function recalculateJob(job, session) {
  const rows = await JobProgressEntry.find({ executionJobId: job._id }).session(session).lean();
  const submitted = rows.reduce((sum, row) => sum + Number(row.quantitySubmitted || 0), 0);
  const approved = rows.reduce((sum, row) => sum + Number(row.review?.approvedQuantity || 0), 0);
  const rejected = rows.reduce((sum, row) => sum + Number(row.review?.rejectedQuantity || 0), 0);
  const planned = Number(job.quantity?.planned || 0);
  const hasRework = rows.some((row) => row.status === "REWORK_REQUIRED");
  const hasPending = rows.some((row) => row.status === "SUBMITTED");

  job.quantity.submitted = submitted;
  job.quantity.approved = Math.min(approved, planned || approved);
  job.quantity.rejected = rejected;

  if (planned > 0 && approved >= planned && !hasRework && !hasPending) {
    job.status = "COMPLETED";
    job.completedAt = job.completedAt || new Date();
    job.statusReason = "Planned quantity verified and approved";
  } else if (hasRework) {
    job.status = "REWORK_REQUIRED";
    job.statusReason = "Supervisor requested rework";
  } else if (job.status === "SUBMITTED_FOR_COMPLETION" || job.status === "REWORK_REQUIRED") {
    job.status = "IN_PROGRESS";
    job.statusReason = "Verification completed; additional approved work is required";
  }

  await job.save({ session });
  return {
    plannedQuantity: planned,
    submittedQuantity: submitted,
    approvedQuantity: approved,
    rejectedQuantity: rejected,
    remainingQuantity: Math.max(0, planned - approved),
    completed: job.status === "COMPLETED",
    status: job.status,
  };
}

export async function reviewExecutionJobProgress(req, res) {
  const session = await mongoose.startSession();
  try {
    const supervisorId = supervisorIdFrom(req);
    const { jobId, entryId } = req.params;
    if (!supervisorId) return res.status(401).json({ success: false, message: "Supervisor authentication required" });

    const action = String(req.body?.action || "").toUpperCase();
    const remarks = String(req.body?.remarks || "").trim();
    const qualityStatus = String(req.body?.qualityStatus || "NOT_CHECKED").toUpperCase();
    const approvedQuantityInput = Number(req.body?.approvedQuantity || 0);
    const rejectedQuantityInput = Number(req.body?.rejectedQuantity || 0);
    const qualityChecklist = Array.isArray(req.body?.qualityChecklist) ? req.body.qualityChecklist.slice(0, 30) : [];
    const proofUrls = Array.isArray(req.body?.proofUrls) ? req.body.proofUrls.filter(Boolean).slice(0, 10) : [];

    if (!["APPROVE_FULL", "APPROVE_PARTIAL", "REWORK", "REJECT"].includes(action)) {
      throw bad("A valid verification action is required", 400, "INVALID_REVIEW_ACTION");
    }
    if (["REWORK", "REJECT", "APPROVE_PARTIAL"].includes(action) && !remarks) {
      throw bad("Verification remarks are required for this action", 400, "REVIEW_REMARKS_REQUIRED");
    }

    let result;
    await session.withTransaction(async () => {
      await assertAssignedSupervisor(jobId, supervisorId, session);
      const job = await ExecutionJob.findById(jobId).session(session);
      if (!job) throw bad("Execution Job not found", 404, "EXECUTION_JOB_NOT_FOUND");
      if (!["IN_PROGRESS", "SUBMITTED_FOR_COMPLETION", "REWORK_REQUIRED", "BLOCKED"].includes(job.status)) {
        throw bad("This Job is not available for progress verification", 409, "JOB_NOT_OPEN_FOR_VERIFICATION");
      }
      const entry = await JobProgressEntry.findOne({ _id: entryId, executionJobId: jobId }).session(session);
      if (!entry) throw bad("Progress submission not found", 404, "PROGRESS_ENTRY_NOT_FOUND");
      if (!["SUBMITTED", "PARTIALLY_APPROVED", "REWORK_REQUIRED"].includes(entry.status)) {
        throw bad("This progress submission has already been finalized", 409, "PROGRESS_ALREADY_FINALIZED");
      }

      const submitted = Number(entry.quantitySubmitted || 0);
      let approvedQuantity = 0;
      let rejectedQuantity = 0;
      let status = "SUBMITTED";

      if (action === "APPROVE_FULL") {
        approvedQuantity = submitted;
        status = "APPROVED";
      } else if (action === "APPROVE_PARTIAL") {
        approvedQuantity = approvedQuantityInput;
        rejectedQuantity = rejectedQuantityInput || Math.max(0, submitted - approvedQuantity);
        if (!(approvedQuantity > 0 && approvedQuantity < submitted)) {
          throw bad("Partial approval must be greater than zero and less than submitted quantity", 400, "INVALID_PARTIAL_QUANTITY");
        }
        if (approvedQuantity + rejectedQuantity > submitted + 0.0001) {
          throw bad("Approved and rejected quantities cannot exceed submitted quantity", 400, "REVIEW_QUANTITY_EXCEEDS_SUBMITTED");
        }
        status = "PARTIALLY_APPROVED";
      } else if (action === "REWORK") {
        rejectedQuantity = rejectedQuantityInput || submitted;
        if (rejectedQuantity > submitted) throw bad("Rework quantity cannot exceed submitted quantity", 400, "INVALID_REWORK_QUANTITY");
        status = "REWORK_REQUIRED";
      } else if (action === "REJECT") {
        rejectedQuantity = submitted;
        status = "REJECTED";
      }

      entry.status = status;
      entry.review = {
        approvedQuantity,
        rejectedQuantity,
        remarks,
        reviewedBy: supervisorId,
        reviewedAt: new Date(),
        action,
        qualityStatus,
        qualityChecklist,
        proofUrls,
      };
      await entry.save({ session });
      const summary = await recalculateJob(job, session);
      await ExecutionJobAuditLog.create([{
        executionJobId: jobId,
        action: "JOB_PROGRESS_VERIFIED",
        actorType: "STAFF",
        actorId: supervisorId,
        before: { entryStatus: "SUBMITTED", quantitySubmitted: submitted },
        after: {
          progressEntryId: entry._id,
          action,
          approvedQuantity,
          rejectedQuantity,
          qualityStatus,
          jobStatus: summary.status,
        },
        reason: remarks,
      }], { session });
      result = { entry: entry.toObject(), summary };
    });

    return res.json({ success: true, message: "Progress verification saved", data: result });
  } catch (error) {
    return res.status(error.statusCode || 500).json({ success: false, code: error.code, message: error.message || "Unable to verify Job progress" });
  } finally {
    await session.endSession();
  }
}
