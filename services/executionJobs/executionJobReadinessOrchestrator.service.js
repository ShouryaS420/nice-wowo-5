import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";
import { publishExecutionJobToWorkerPool } from "./executionJobPool.service.js";
import { resolveExecutionJobCatalog } from "./executionJobCatalog.service.js";
import { ensureExecutionJobAttendanceLocation } from "../executionEngine/executionJobAttendanceLocation.service.js";

const normalize = (value) => String(value || "").trim().toUpperCase();
const VALID_TEAM_SOURCES = new Set([
  "WORKER_ROLE_TEMPLATE",
  "CATEGORY_FALLBACK",
  "ADMIN_OVERRIDE",
]);

function systemActor(supervisorId) {
  return {
    type: "SUPERVISOR",
    id: supervisorId,
    name: "Site readiness supervisor",
    role: "SITE_SUPERVISOR",
  };
}

function validTeamRoles(roles = []) {
  return roles.filter(
    (role) =>
      String(role?.roleKey || "").trim() &&
      Number(role?.requiredCount || 0) > 0
  );
}

async function ensureTeamRequirements(job) {
  const existingRoles = validTeamRoles(job.teamRequirements || []);
  if (existingRoles.length) {
    if (existingRoles.length !== (job.teamRequirements || []).length) {
      job.teamRequirements = existingRoles;
      await job.save();
    }
    return job;
  }

  const regenerated = await resolveExecutionJobCatalog(
    {
      ...job.toObject(),
      teamRequirements: [],
      teamSource: VALID_TEAM_SOURCES.has(normalize(job.teamSource))
        ? normalize(job.teamSource)
        : "CATEGORY_FALLBACK",
      catalogSelection: {
        ...(job.catalogSelection?.toObject?.() || job.catalogSelection || {}),
        options: job.catalogSelection?.options || [],
      },
    },
    { generateTeam: true }
  );

  const generatedRoles = validTeamRoles(regenerated.teamRequirements || []);
  if (!generatedRoles.length) {
    throw Object.assign(new Error("JOB_TEAM_REQUIREMENTS_REQUIRED"), {
      code: "JOB_TEAM_REQUIREMENTS_REQUIRED",
      statusCode: 409,
    });
  }

  job.teamRequirements = generatedRoles;
  const resolvedTeamSource = normalize(regenerated.teamSource);
  job.teamSource = VALID_TEAM_SOURCES.has(resolvedTeamSource)
    ? resolvedTeamSource
    : "CATEGORY_FALLBACK";
  job.staffingBlueprintVersion =
    regenerated.staffingBlueprintVersion || job.staffingBlueprintVersion || 1;
  job.catalogSelection = regenerated.catalogSelection || job.catalogSelection;
  job.readinessQuestionCodes =
    regenerated.readinessQuestionCodes || job.readinessQuestionCodes;
  await job.save();

  return job;
}

async function ensureAutomaticAssignment(job, supervisorId) {
  const update = {
    assignmentMode: "AUTOMATIC",
    updatedBy: job.createdBy,
  };

  let assignment = await ExecutionJobAssignment.findOne({
    executionJobId: job._id,
  });

  if (!assignment) {
    assignment = await ExecutionJobAssignment.create({
      executionJobId: job._id,
      assignmentMode: "AUTOMATIC",
      status: "NOT_STARTED",
      readinessSupervisorId: supervisorId || null,
      supervisorId: supervisorId || null,
      createdBy: job.createdBy,
      updatedBy: job.createdBy,
    });
  } else {
    assignment.assignmentMode = "AUTOMATIC";
    if (!assignment.readinessSupervisorId && supervisorId) {
      assignment.readinessSupervisorId = supervisorId;
    }
    if (!assignment.supervisorId && supervisorId) {
      assignment.supervisorId = supervisorId;
    }
    assignment.updatedBy = job.createdBy;
    await assignment.save();
  }

  if (job.assignmentMode !== "AUTOMATIC") {
    job.assignmentMode = "AUTOMATIC";
    job.updatedBy = job.createdBy;
    await job.save();
  }

  return assignment;
}

export async function ensureWorkerPoolAfterReadiness({
  executionJobId,
  supervisorId,
}) {
  let job = await ExecutionJob.findById(executionJobId);
  if (!job) {
    throw Object.assign(new Error("EXECUTION_JOB_NOT_FOUND"), {
      code: "EXECUTION_JOB_NOT_FOUND",
      statusCode: 404,
    });
  }

  if (normalize(job.readiness?.status) !== "READY") {
    throw Object.assign(
      new Error("SITE_READINESS_REQUIRED_BEFORE_WORKER_MATCHING"),
      {
        code: "SITE_READINESS_REQUIRED_BEFORE_WORKER_MATCHING",
        statusCode: 409,
      }
    );
  }

  try {
    // 1. Create/reuse the job AttendanceLocation and persist it on ExecutionJob.
    const attendanceSetup = await ensureExecutionJobAttendanceLocation({
      executionJobId: job._id,
      triggerSource: "SITE_READINESS_READY",
    });

    // Reload because attendance setup updates the job document.
    job = await ExecutionJob.findById(job._id);

    // 2. Ensure the team blueprint exists.
    job = await ensureTeamRequirements(job);

    // 3. Ensure the job and assignment are automatic before pool publishing.
    const assignment = await ensureAutomaticAssignment(job, supervisorId);

    // 4. Put the job into the only status accepted by the pool publisher.
    job.status = "READY_FOR_WORKER_MATCHING";
    job.statusReason = "SITE_READINESS_COMPLETED";
    job.workerMatching = {
      ...(job.workerMatching?.toObject?.() || job.workerMatching || {}),
      status: "READY",
      triggerSource: "SITE_READINESS_READY",
      readinessTriggeredAt:
        job.workerMatching?.readinessTriggeredAt || new Date(),
      lastAttemptAt: new Date(),
      lastError: "",
    };
    await job.save();

    // 5. Idempotently create/reuse WorkerPool and create any missing offers.
    const result = await publishExecutionJobToWorkerPool({
      jobId: job._id,
      actor: systemActor(supervisorId),
    });

    await ExecutionJobAuditLog.create({
      executionJobId: job._id,
      action: "SITE_READINESS_TRIGGERED_WORKER_POOL",
      actorType: "SUPERVISOR",
      actorId: supervisorId,
      actorName: "Site readiness supervisor",
      actorRole: "SITE_SUPERVISOR",
      after: {
        attendanceLocationId:
          attendanceSetup?.location?._id ||
          attendanceSetup?.job?.attendanceSetup?.attendanceLocationId ||
          null,
        assignmentId: assignment?._id || null,
        poolId: result?.pool?._id || null,
        offersCreated: Number(result?.offersCreated || 0),
        triggerSource: "SITE_READINESS_READY",
      },
    });

    return {
      ...result,
      attendanceSetup,
      assignment,
    };
  } catch (error) {
    await ExecutionJob.findByIdAndUpdate(job._id, {
      status: "READY_FOR_WORKER_MATCHING",
      statusReason: "WORKER_POOL_CREATION_RETRY_REQUIRED",
      "workerMatching.status": "RETRY_REQUIRED",
      "workerMatching.lastAttemptAt": new Date(),
      "workerMatching.lastError": error?.message || "WORKER_POOL_CREATION_FAILED",
      "workerMatching.triggerSource": "SITE_READINESS_READY",
    }).catch(() => { });

    throw error;
  }
}
