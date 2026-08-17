import mongoose from "mongoose";
import {
  createExecutionJob,
  updateExecutionJob,
  publishExecutionJob,
  cancelExecutionJob,
  getExecutionJobDetails,
  listExecutionJobs,
  getExecutionJobPaymentPreview,
} from "../../services/executionJobs/executionJob.service.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import { resolveExecutionJobAttendanceContract, validateExecutionJobAttendanceConfiguration } from "../../services/executionJobs/executionJobAttendancePolicy.service.js";
import { sanitizeExecutionJobPayload, validateExecutionJobPayload } from "../../utils/executionJobs/validateExecutionJob.js";
import { resolveExecutionJobCatalog, getExecutionJobCatalogRecommendation } from "../../services/executionJobs/executionJobCatalog.service.js";
import { ensureExecutionJobSupervisorAssigned } from "../../services/executionJobs/executionJobSupervisor.service.js";
import { ensurePrePoolReadinessAssignment, requiresPrePoolReadiness } from "../../services/executionJobs/executionJobPrePoolReadiness.service.js";

const DASHBOARD_SYSTEM_ACTOR_ID = new mongoose.Types.ObjectId("000000000000000000000001");

const DASHBOARD_SYSTEM_ACTOR = Object.freeze({
  type: "ADMIN",
  id: DASHBOARD_SYSTEM_ACTOR_ID,
  name: "Dashboard Admin",
  role: "admin",
});

const actorFrom = (req) => {
  const source = req.admin || req.user || req.staff || req.auth || null;
  const rawId = source?.id || source?._id || source?.userId || source?.sub || null;
  const id = mongoose.isValidObjectId(rawId)
    ? new mongoose.Types.ObjectId(String(rawId))
    : DASHBOARD_SYSTEM_ACTOR_ID;

  if (!source) {
    return DASHBOARD_SYSTEM_ACTOR;
  }

  return {
    type: "ADMIN",
    id,
    name:
      source?.name ||
      source?.fullName ||
      source?.displayName ||
      source?.email ||
      DASHBOARD_SYSTEM_ACTOR.name,
    role: source?.role || source?.userRole || DASHBOARD_SYSTEM_ACTOR.role,
  };
};

const handleError = (res, error) => {
  console.error("execution job error", error);
  if (error?.name === "ValidationError") {
    return res.status(400).json({ success: false, code: "VALIDATION_ERROR", details: error.errors });
  }
  if (error?.statusCode) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code || "REQUEST_FAILED",
      message: error.message || undefined,
    });
  }
  if (error?.code === 11000) return res.status(409).json({ success: false, code: "DUPLICATE_JOB" });
  if (error?.code) return res.status(409).json({ success: false, code: error.code, details: error.details || undefined });
  return res.status(500).json({ success: false, code: "SERVER_ERROR" });
};


export async function recommendJobTeam(req, res) {
  try {
    const result = await getExecutionJobCatalogRecommendation({
      categoryId: req.body?.categoryId,
      workTypeId: req.body?.workTypeId,
      quantity: req.body?.quantity,
      targetDurationDays: req.body?.targetDurationDays,
      selectedOptions:
        req.body?.selectedOptions ||
        req.body?.catalogSelection?.options ||
        [],
    });
    return res.json({
      success: true,
      data: {
        category: result.category,
        workType: result.workType,
        categorySnapshot: result.categorySnapshot,
        workTypeSnapshot: result.workTypeSnapshot,
        teamRequirements: result.teamRequirements,
        teamSource: result.teamSource,
        staffingBlueprintVersion: result.staffingBlueprintVersion,
        catalogSelection: result.catalogSelection,
        readinessQuestionCodes: result.readinessQuestionCodes || [],
        availableRoles: result.availableRoles || [],
      },
    });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function createJob(req, res) {
  try {
    const sanitized = sanitizeExecutionJobPayload(req.body || {});
    const payload = await resolveExecutionJobCatalog(sanitized, { generateTeam: true });
    const validation = validateExecutionJobPayload(payload);
    if (!validation.valid) return res.status(400).json({ success: false, code: "VALIDATION_ERROR", errors: validation.errors });
    const job = await createExecutionJob({ payload, actor: actorFrom(req) });
    return res.status(201).json({ success: true, data: job });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function listJobs(req, res) {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
    const result = await listExecutionJobs({
      page,
      limit,
      filters: {
        status: req.query.status,
        assignmentMode: req.query.assignmentMode,
        paymentType: req.query.paymentType,
        siteId: req.query.siteId,
        category: req.query.category,
        search: req.query.search,
      },
    });
    return res.json({ success: true, data: result.rows, meta: { total: result.total, page, limit, pages: result.pages } });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getJob(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const details = await getExecutionJobDetails(req.params.jobId);
    if (!details) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    return res.json({ success: true, data: details });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function updateJob(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const sanitized = sanitizeExecutionJobPayload(req.body || {}, { partial: true });
    const current = await ExecutionJob.findById(req.params.jobId).lean();
    if (!current) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    const payload = (Object.hasOwn(sanitized, "categoryId") || Object.hasOwn(sanitized, "workTypeId"))
      ? await resolveExecutionJobCatalog({ ...current, ...sanitized }, { generateTeam: true })
      : sanitized;
    const validation = validateExecutionJobPayload(payload, { partial: true });
    if (!validation.valid) return res.status(400).json({ success: false, code: "VALIDATION_ERROR", errors: validation.errors });
    const job = await updateExecutionJob({ jobId: req.params.jobId, payload, actor: actorFrom(req) });
    if (!job) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    return res.json({ success: true, data: job });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function publishJob(req, res) {
  try {
    const actor = actorFrom(req);
    const job = await publishExecutionJob({ jobId: req.params.jobId, actor });
    if (!job) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });

    // Direct-admin execution jobs must complete site readiness before worker matching.
    if (requiresPrePoolReadiness(job)) {
      const readinessAssignment = await ensurePrePoolReadinessAssignment({
        executionJobId: job._id,
        actor,
        source: "AUTO_NEAREST",
      });

      const refreshed = await getExecutionJobDetails(job._id);
      return res.json({
        success: true,
        data: {
          ...(refreshed || { job }),
          readinessAssignment,
          workerPoolDeferred: true,
          nextStep: readinessAssignment.assigned
            ? "SUPERVISOR_SITE_READINESS"
            : "MANUAL_SUPERVISOR_ASSIGNMENT_REQUIRED",
        },
      });
    }

    let workerPoolResult = null;
    if (job.assignmentMode === "AUTOMATIC") {
      const { publishExecutionJobToWorkerPool } = await import(
        "../../services/executionJobs/executionJobPool.service.js"
      );
      workerPoolResult = await publishExecutionJobToWorkerPool({
        jobId: job._id,
        actor,
        expiresAt: req.body?.expiresAt || null,
      });
    }

    return res.json({
      success: true,
      data: workerPoolResult
        ? {
            job: workerPoolResult.job,
            assignment: workerPoolResult.assignment,
            pool: workerPoolResult.pool,
            offersCreated: workerPoolResult.offersCreated,
            matchingSummary: workerPoolResult.matchingSummary,
          }
        : job,
    });
  } catch (error) {
    console.error("publish job error", error);
    return handleError(res, error);
  }
}

export async function cancelJob(req, res) {
  try {
    const job = await cancelExecutionJob({
      jobId: req.params.jobId,
      actor: actorFrom(req),
      reason: String(req.body?.reason || "").trim(),
    });
    if (!job) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    return res.json({ success: true, data: job });
  } catch (error) {
    return handleError(res, error);
  }
}


export async function getJobAttendanceContract(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const job = await ExecutionJob.findById(req.params.jobId).lean();
    if (!job) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    const validation = validateExecutionJobAttendanceConfiguration(job);
    return res.json({
      success: true,
      data: {
        valid: validation.valid,
        errors: validation.errors,
        contract: resolveExecutionJobAttendanceContract(job),
        readiness: job.readiness || null,
      },
    });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getJobPaymentPreview(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const result = await getExecutionJobPaymentPreview(req.params.jobId);
    if (!result) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    return res.json({ success: true, data: result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getEligibleWorkers(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const { listEligibleWorkers } = await import("../../services/executionEngine/executionJobManualAssignment.service.js");
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
    const result = await listEligibleWorkers({
      jobId: req.params.jobId,
      roleKey: req.query.roleKey,
      search: req.query.search || "",
      page,
      limit,
      includeUnavailable: String(req.query.includeUnavailable || "false") === "true",
    });
    if (!result) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    return res.json({
      success: true,
      data: result.rows,
      meta: { total: result.total, page: result.page, limit: result.limit, pages: result.pages },
      role: result.role,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function assignJobWorkersManually(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const { assignWorkersManually } = await import("../../services/executionEngine/executionJobManualAssignment.service.js");
    const selections = Array.isArray(req.body?.workers) ? req.body.workers : [];
    for (const item of selections) {
      if (!mongoose.isValidObjectId(item?.workerId)) return res.status(400).json({ success: false, code: "INVALID_WORKER_ID" });
      if (!String(item?.roleKey || "").trim()) return res.status(400).json({ success: false, code: "ROLE_KEY_REQUIRED" });
    }
    const allowIncomplete = Boolean(req.body?.allowIncomplete);
    const overrideReason = String(req.body?.overrideReason || "").trim();
    if (allowIncomplete && overrideReason.length < 5) {
      return res.status(400).json({ success: false, code: "OVERRIDE_REASON_REQUIRED" });
    }
    const result = await assignWorkersManually({
      jobId: req.params.jobId,
      selections,
      actor: actorFrom(req),
      allowIncomplete,
      overrideReason,
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function publishJobToWorkerPool(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const { publishExecutionJobToWorkerPool } = await import("../../services/executionJobs/executionJobPool.service.js");
    const result = await publishExecutionJobToWorkerPool({ jobId: req.params.jobId, actor: actorFrom(req), expiresAt: req.body?.expiresAt || null });
    return res.status(201).json({ success: true, data: result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getJobWorkerPoolStatus(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const { getExecutionJobPoolStatus } = await import("../../services/executionJobs/executionJobPool.service.js");
    const result = await getExecutionJobPoolStatus(req.params.jobId);
    if (!result) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    return res.json({ success: true, data: result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function expireJobWorkerPool(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const { expireExecutionJobPoolOffers } = await import("../../services/executionJobs/executionJobPool.service.js");
    const result = await expireExecutionJobPoolOffers({ jobId: req.params.jobId, actor: actorFrom(req) });
    return res.json({ success: true, data: result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function previewTargetEarnings(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const { previewTargetJobEarnings } = await import("../../services/executionJobs/executionJobTargetEarning.service.js");
    const result = await previewTargetJobEarnings({ jobId: req.params.jobId, decisions: req.body?.workers || [] });
    if (!result) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    return res.json({ success: true, data: result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function approveTargetEarnings(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const { approveTargetJobEarnings } = await import("../../services/executionJobs/executionJobTargetEarning.service.js");
    const result = await approveTargetJobEarnings({
      jobId: req.params.jobId,
      decisions: req.body?.workers || [],
      actor: actorFrom(req),
      reason: req.body?.reason || "",
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function creditTargetEarningsToPocket(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.jobId)) return res.status(400).json({ success: false, code: "INVALID_JOB_ID" });
    const { creditApprovedTargetEarnings } = await import("../../services/executionJobs/executionJobPocketCredit.service.js");
    const result = await creditApprovedTargetEarnings({
      jobId: req.params.jobId,
      actor: actorFrom(req),
      reason: req.body?.reason || "",
    });
    return res.json({ success: true, data: result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function ensureSupervisor(req, res) {
  try {
    const job = await ExecutionJob.findById(req.params.jobId).lean();
    if (!job) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });

    const result = requiresPrePoolReadiness(job) && job.readiness?.status !== "READY"
      ? await ensurePrePoolReadinessAssignment({
          executionJobId: req.params.jobId,
          actor: actorFrom(req),
          source: "ADMIN_RETRY",
        })
      : await ensureExecutionJobSupervisorAssigned({
          executionJobId: req.params.jobId,
          source: "ADMIN_RETRY",
        });

    const statusCode = result.assigned ? 200 : 409;
    return res.status(statusCode).json({ success: result.assigned, data: result, code: result.reason || null });
  } catch (error) {
    return handleError(res, error);
  }
}
