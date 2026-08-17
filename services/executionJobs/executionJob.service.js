import Counter from "../../models/Counter.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";
import { validateExecutionJobAttendanceConfiguration } from "./executionJobAttendancePolicy.service.js";
import { applyCalculatedPaymentToJob, validateExecutionJobPayment } from "./executionJobPayment.service.js";
import ExecutionJobReadinessTask from "../../models/executionJobs/ExecutionJobReadinessTask.js";
import { requiresPrePoolReadiness } from "./executionJobPrePoolReadiness.service.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import VendorUser from "../../models/VendorUsers.js";

const LOCKED_EDIT_STATUSES = new Set([
  "IN_PROGRESS", "SUBMITTED_FOR_COMPLETION", "COMPLETED", "EARNING_PENDING",
  "EARNING_APPROVED", "SETTLED", "PAID", "CANCELLED",
]);

async function nextJobCode() {
  const year = new Date().getFullYear();
  const counter = await Counter.findOneAndUpdate(
    { name: `execution-job-${year}` },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return `WJ-${year}-${String(counter.seq).padStart(6, "0")}`;
}

async function writeAudit({ jobId, action, actor, before = null, after = null, reason = "", metadata = null }) {
  return ExecutionJobAuditLog.create({
    executionJobId: jobId,
    action,
    actorType: actor?.type || "SYSTEM",
    actorId: actor?.id || null,
    actorName: actor?.name || "",
    actorRole: actor?.role || "",
    before,
    after,
    reason,
    metadata,
  });
}

export async function createExecutionJob({ payload, actor }) {
  const jobCode = await nextJobCode();
  const normalizedPayment = applyCalculatedPaymentToJob(payload);
  const created = await ExecutionJob.create({ ...payload, ...normalizedPayment, jobCode, status: "DRAFT", createdBy: actor.id, updatedBy: actor.id });
  await ExecutionJobAssignment.create({
    executionJobId: created._id,
    assignmentMode: payload.assignmentMode,
    status: "NOT_STARTED",
    createdBy: actor.id,
    updatedBy: actor.id,
  });
  await writeAudit({ jobId: created._id, action: "JOB_CREATED", actor, after: created.toObject() });
  return created;
}

export async function updateExecutionJob({ jobId, payload, actor }) {
  const job = await ExecutionJob.findById(jobId);
  if (!job) return null;
  if (LOCKED_EDIT_STATUSES.has(job.status)) {
    const error = new Error("JOB_EDIT_LOCKED");
    error.code = "JOB_EDIT_LOCKED";
    throw error;
  }
  const before = job.toObject();
  Object.assign(job, payload, { updatedBy: actor.id });
  const normalizedPayment = applyCalculatedPaymentToJob(job);
  job.teamRequirements = normalizedPayment.teamRequirements;
  Object.assign(job.paymentConfig, normalizedPayment.paymentConfig);
  await job.save();
  await ExecutionJobAssignment.updateOne(
    { executionJobId: job._id },
    { $set: { assignmentMode: job.assignmentMode, updatedBy: actor.id } }
  );
  await writeAudit({ jobId: job._id, action: "JOB_UPDATED", actor, before, after: job.toObject() });
  return job;
}

export async function publishExecutionJob({ jobId, actor }) {
  const job = await ExecutionJob.findById(jobId);
  if (!job) return null;
  if (job.status !== "DRAFT") {
    const error = new Error("ONLY_DRAFT_CAN_BE_PUBLISHED");
    error.code = "ONLY_DRAFT_CAN_BE_PUBLISHED";
    throw error;
  }
  const attendanceValidation = validateExecutionJobAttendanceConfiguration(job);
  if (!attendanceValidation.valid) {
    const error = new Error("JOB_ATTENDANCE_CONFIGURATION_INVALID");
    error.code = "JOB_ATTENDANCE_CONFIGURATION_INVALID";
    error.details = attendanceValidation.errors;
    throw error;
  }
  const paymentValidation = validateExecutionJobPayment(job, { publishing: true });
  if (!paymentValidation.valid) {
    const error = new Error("JOB_PAYMENT_CONFIGURATION_INVALID");
    error.code = "JOB_PAYMENT_CONFIGURATION_INVALID";
    error.details = paymentValidation.errors;
    throw error;
  }
  const before = job.toObject();
  const prePoolReadinessRequired = requiresPrePoolReadiness(job);
  job.status = prePoolReadinessRequired
    ? "SUPERVISOR_ASSIGNMENT_PENDING"
    : (job.assignmentMode === "AUTOMATIC" ? "MATCHING_WORKERS" : "PUBLISHED");
  job.statusReason = prePoolReadinessRequired
    ? "WAITING_FOR_SITE_READINESS_SUPERVISOR"
    : job.statusReason;
  if (prePoolReadinessRequired) {
    job.readiness.required = true;
    job.readiness.status = "PENDING";
    job.readiness.updatedAt = new Date();
    job.workerMatching.status = "BLOCKED_BY_READINESS";
  }
  const normalizedPayment = applyCalculatedPaymentToJob(job);
  job.teamRequirements = normalizedPayment.teamRequirements;
  Object.assign(job.paymentConfig, normalizedPayment.paymentConfig, { lockedAt: new Date() });
  job.publishedAt = new Date();
  job.publishedBy = actor.id;
  job.updatedBy = actor.id;
  await job.save();
  await ExecutionJobAssignment.updateOne(
    { executionJobId: job._id },
    {
      $set: {
        status: prePoolReadinessRequired
          ? "NOT_STARTED"
          : (job.assignmentMode === "AUTOMATIC" ? "MATCHING" : "NOT_STARTED"),
        updatedBy: actor.id,
        paymentSnapshot: {
          paymentType: paymentValidation.calculation.paymentType,
          currency: paymentValidation.calculation.currency,
          targetDurationDays: paymentValidation.calculation.targetDurationDays,
          totalRequiredWorkers: paymentValidation.calculation.totalRequiredWorkers,
          totalWorkerPoolAmount: paymentValidation.calculation.calculatedWorkerPoolAmount,
          roleBreakdown: paymentValidation.calculation.roleBreakdown,
          bonusPolicy: paymentValidation.calculation.bonusPolicy,
          calculationVersion: 1,
          lockedAt: new Date(),
        },
      },
    }
  );
  await writeAudit({ jobId: job._id, action: "JOB_PUBLISHED", actor, before, after: job.toObject() });
  return job;
}

export async function cancelExecutionJob({ jobId, actor, reason }) {
  const job = await ExecutionJob.findById(jobId);
  if (!job) return null;
  if (["PAID", "SETTLED", "CANCELLED"].includes(job.status)) {
    const error = new Error("JOB_CANNOT_BE_CANCELLED");
    error.code = "JOB_CANNOT_BE_CANCELLED";
    throw error;
  }
  const before = job.toObject();
  job.status = "CANCELLED";
  job.statusReason = reason || "";
  job.cancelledAt = new Date();
  job.cancelledBy = actor.id;
  job.updatedBy = actor.id;
  await job.save();
  await ExecutionJobAssignment.updateOne(
    { executionJobId: job._id },
    { $set: { status: "CANCELLED", updatedBy: actor.id } }
  );
  await writeAudit({ jobId: job._id, action: "JOB_CANCELLED", actor, before, after: job.toObject(), reason });
  return job;
}

export async function getExecutionJobDetails(jobId) {
  const [job, assignment, readinessTask, audit, pool] = await Promise.all([
    ExecutionJob.findById(jobId).lean(),
    ExecutionJobAssignment.findOne({ executionJobId: jobId }).lean(),
    ExecutionJobReadinessTask.findOne({ executionJobId: jobId, isActive: true }).lean(),
    ExecutionJobAuditLog.find({ executionJobId: jobId }).sort({ createdAt: -1 }).limit(100).lean(),
    WorkerPool.findOne({ executionJobId: jobId, isActive: true }).lean(),
  ]);
  if (!job) return null;

  let offers = [];
  let participations = [];
  let workers = [];
  if (pool) {
    [offers, participations] = await Promise.all([
      WorkerPoolOffer.find({ poolId: pool._id }).sort({ createdAt: -1 }).lean(),
      WorkerPoolParticipation.find({ poolId: pool._id }).sort({ createdAt: -1 }).lean(),
    ]);
    const workerIds = [...new Set(participations.map((item) => String(item.workerId)).filter(Boolean))];
    const workerDocs = workerIds.length
      ? await VendorUser.find({ _id: { $in: workerIds } })
          .select("fullName username mobile profile skillCategory skillLevel address city currentCity baseArea")
          .lean()
      : [];
    const workerMap = new Map(workerDocs.map((worker) => [String(worker._id), worker]));
    workers = participations.map((participation) => ({
      ...participation,
      worker: workerMap.get(String(participation.workerId)) || null,
    }));
  }

  const proposedRoles = readinessTask?.proposedWorkerRoles || [];
  const confirmedRoles = readinessTask?.confirmedWorkerRoles?.length
    ? readinessTask.confirmedWorkerRoles
    : job.teamRequirements || [];

  return {
    job,
    assignment,
    readinessTask,
    audit,
    workerPool: pool,
    workerPoolOffers: offers,
    joinedWorkers: workers,
    roleComparison: confirmedRoles.map((role) => {
      const roleKey = String(role.roleKey || role.roleCode || "");
      const proposed = proposedRoles.find((item) => String(item.roleKey || item.roleCode || "") === roleKey);
      const joined = participations.filter((item) => String(item.roleKey || "") === roleKey).length;
      return {
        roleKey,
        roleName: role.roleName || roleKey,
        proposedCount: Number(proposed?.requiredCount || 0),
        confirmedCount: Number(role.requiredCount || 0),
        joinedCount: joined,
      };
    }),
  };
}

export async function listExecutionJobs({ page = 1, limit = 20, filters = {} }) {
  const query = {};
  if (filters.status) query.status = filters.status;
  if (filters.assignmentMode) query.assignmentMode = filters.assignmentMode;
  if (filters.paymentType) query["paymentConfig.paymentType"] = filters.paymentType;
  if (filters.siteId) query.siteId = filters.siteId;
  if (filters.category) query["category.key"] = String(filters.category).toUpperCase();
  if (filters.search) {
    const safe = String(filters.search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query.$or = [
      { jobCode: new RegExp(safe, "i") },
      { title: new RegExp(safe, "i") },
      { "category.name": new RegExp(safe, "i") },
      { "workType.name": new RegExp(safe, "i") },
      { "workLocation.locationLabel": new RegExp(safe, "i") },
    ];
  }
  const skip = (page - 1) * limit;
  const [rows, total] = await Promise.all([
    ExecutionJob.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ExecutionJob.countDocuments(query),
  ]);
  return { rows, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

export async function getExecutionJobPaymentPreview(jobId) {
  const job = await ExecutionJob.findById(jobId).lean();
  if (!job) return null;
  const validation = validateExecutionJobPayment(job, { publishing: false });
  return {
    valid: validation.valid,
    errors: validation.errors,
    calculation: validation.calculation,
  };
}
