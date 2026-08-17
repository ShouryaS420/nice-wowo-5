import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import { publishExecutionJobToWorkerPool } from "./executionJobPool.service.js";
import { resolveExecutionJobCatalog } from "./executionJobCatalog.service.js";
import { ensureExecutionJobAttendanceLocation } from "./executionJobAttendanceLocation.service.js";

const normalize = (value) => String(value || "").trim().toUpperCase();

function systemActor(supervisorId) {
  return {
    type: "SUPERVISOR",
    id: supervisorId,
    name: "Site readiness supervisor",
    role: "SITE_SUPERVISOR",
  };
}

async function ensureTeamRequirements(job) {
  const validRoles = (job.teamRequirements || []).filter(
    (role) => String(role?.roleKey || "").trim() && Number(role?.requiredCount || 0) > 0
  );

  if (validRoles.length) return job;

  const regenerated = await resolveExecutionJobCatalog(
    {
      ...job.toObject(),
      teamRequirements: [],
      teamSource: "AUTO_REPAIRED_AFTER_READINESS",
      catalogSelection: {
        ...(job.catalogSelection?.toObject?.() || job.catalogSelection || {}),
        options: job.catalogSelection?.options || [],
      },
    },
    { generateTeam: true }
  );

  if (!regenerated.teamRequirements?.length) {
    throw Object.assign(new Error("JOB_TEAM_REQUIREMENTS_REQUIRED"), {
      code: "JOB_TEAM_REQUIREMENTS_REQUIRED",
      statusCode: 409,
    });
  }

  job.teamRequirements = regenerated.teamRequirements;
  job.teamSource = regenerated.teamSource || "AUTO_REPAIRED_AFTER_READINESS";
  job.staffingBlueprintVersion = regenerated.staffingBlueprintVersion || job.staffingBlueprintVersion || 1;
  job.catalogSelection = regenerated.catalogSelection || job.catalogSelection;
  job.readinessQuestionCodes = regenerated.readinessQuestionCodes || job.readinessQuestionCodes;
  await job.save();

  return job;
}

export async function ensureWorkerPoolAfterReadiness({ executionJobId, supervisorId }) {
  let job = await ExecutionJob.findById(executionJobId);
  if (!job) {
    throw Object.assign(new Error("EXECUTION_JOB_NOT_FOUND"), {
      code: "EXECUTION_JOB_NOT_FOUND",
      statusCode: 404,
    });
  }

  if (normalize(job.sourceType) !== "DIRECT_ADMIN") {
    return { skipped: true, reason: "NOT_DIRECT_ADMIN_JOB", job };
  }

  if (normalize(job.readiness?.status) !== "READY") {
    throw Object.assign(new Error("SITE_READINESS_REQUIRED_BEFORE_WORKER_MATCHING"), {
      code: "SITE_READINESS_REQUIRED_BEFORE_WORKER_MATCHING",
      statusCode: 409,
    });
  }

  // Attendance readiness is a hard prerequisite for worker matching. This makes
  // every accepted job check-in-ready before offers are sent to workers.
  const attendanceSetupResult = await ensureExecutionJobAttendanceLocation({
    executionJobId: job._id,
    triggerSource: "SITE_READINESS_READY",
  });
  job = attendanceSetupResult.job;

  job = await ensureTeamRequirements(job);

  const existingPool = await WorkerPool.findOne({
    executionJobId: job._id,
    isActive: true,
    status: { $nin: ["CANCELLED", "CLOSED"] },
  });

  if (existingPool) {
    job.workerMatching = {
      ...(job.workerMatching?.toObject?.() || job.workerMatching || {}),
      status: existingPool.status === "FULL" ? "TEAM_COMPLETE" : "MATCHING",
      poolId: existingPool._id,
      poolCreatedAt: job.workerMatching?.poolCreatedAt || existingPool.createdAt || new Date(),
      triggerSource: "SITE_READINESS_READY",
      lastAttemptAt: new Date(),
      lastError: "",
    };
    await job.save();
    return { alreadyCreated: true, job, pool: existingPool, offersCreated: 0, attendanceSetup: attendanceSetupResult };
  }

  job.status = "READY_FOR_WORKER_MATCHING";
  job.statusReason = "SITE_READINESS_COMPLETED";
  job.workerMatching = {
    ...(job.workerMatching?.toObject?.() || job.workerMatching || {}),
    status: "READY",
    triggerSource: "SITE_READINESS_READY",
    readinessTriggeredAt: job.workerMatching?.readinessTriggeredAt || new Date(),
    lastAttemptAt: new Date(),
    lastError: "",
  };
  await job.save();

  try {
    const result = await publishExecutionJobToWorkerPool({
      jobId: job._id,
      actor: systemActor(supervisorId),
    });
    result.attendanceSetup = attendanceSetupResult;

    await ExecutionJobAuditLog.create({
      executionJobId: job._id,
      action: "SITE_READINESS_TRIGGERED_WORKER_POOL",
      actorType: "SUPERVISOR",
      actorId: supervisorId,
      actorName: "Site readiness supervisor",
      actorRole: "SITE_SUPERVISOR",
      after: {
        poolId: result?.pool?._id || null,
        offersCreated: result?.offersCreated || 0,
        attendanceLocationId: attendanceSetupResult?.location?._id || null,
        attendanceLocationCreated: Boolean(attendanceSetupResult?.created),
        triggerSource: "SITE_READINESS_READY",
      },
    });

    return result;
  } catch (error) {
    await ExecutionJob.findByIdAndUpdate(job._id, {
      status: "READY_FOR_WORKER_MATCHING",
      statusReason: "WORKER_POOL_CREATION_RETRY_REQUIRED",
      "workerMatching.status": "RETRY_REQUIRED",
      "workerMatching.lastAttemptAt": new Date(),
      "workerMatching.lastError": error?.message || "WORKER_POOL_CREATION_FAILED",
      "workerMatching.triggerSource": "SITE_READINESS_READY",
    });
    throw error;
  }
}
