import mongoose from "mongoose";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobReadinessTask from "../../models/executionJobs/ExecutionJobReadinessTask.js";
import SupervisorTask from "../../models/workOrder/SupervisorTask.js";
import {
  resolveReadinessQuestionnaire,
  validateReadinessSubmission,
} from "../../services/executionJobs/readinessQuestionnaireResolver.service.js";
import {
  ensureSupervisorVisitInboxTask,
  syncSupervisorVisitInboxTask,
} from "../../services/executionJobs/executionJobPrePoolReadiness.service.js";
import { ensureWorkerPoolAfterReadiness } from "../../services/executionJobs/executionJobReadinessOrchestrator.service.js";

function getSupervisorId(req) {
  return (
    req.staff?._id ||
    req.staff?.id ||
    req.vendorUser?._id ||
    req.vendorUser?.id ||
    req.user?._id ||
    req.user?.id ||
    null
  );
}

function sendError(res, error, fallback) {
  return res.status(error?.statusCode || 500).json({
    success: false,
    code: error?.code || "EXECUTION_READINESS_ERROR",
    message: error?.message || fallback,
  });
}

function normalizeId(value) {
  if (!value) return null;
  if (typeof value === "object") return value._id || value.id || value;
  return value;
}

/**
 * The Partner App now opens tasks from the supervisor-tasks collection.
 * For backward compatibility this resolver accepts either:
 *   1. supervisor-tasks._id
 *   2. execution-job-readiness-tasks._id
 */
async function resolveOwnedReadinessContext({ taskRef, supervisorId }) {
  if (!taskRef || !mongoose.isValidObjectId(taskRef)) return null;

  let inboxTask = await SupervisorTask.findOne({
    _id: taskRef,
    supervisorId,
    taskSource: "EXECUTION_JOB_READINESS",
    isActive: true,
  });

  let readinessTask = null;

  if (inboxTask?.executionJobReadinessTaskId) {
    readinessTask = await ExecutionJobReadinessTask.findOne({
      _id: inboxTask.executionJobReadinessTaskId,
      supervisorId,
      isActive: true,
    });
  }

  if (!readinessTask) {
    readinessTask = await ExecutionJobReadinessTask.findOne({
      _id: taskRef,
      supervisorId,
      isActive: true,
    });
  }

  if (!readinessTask) return null;

  if (!inboxTask) {
    inboxTask = await SupervisorTask.findOne({
      executionJobReadinessTaskId: readinessTask._id,
      supervisorId,
      taskSource: "EXECUTION_JOB_READINESS",
      isActive: true,
    });
  }

  const job = await ExecutionJob.findById(readinessTask.executionJobId);
  if (!job) return null;

  if (!inboxTask) {
    inboxTask = await ensureSupervisorVisitInboxTask({
      job,
      assignment: {
        _id: readinessTask.executionJobAssignmentId,
      },
      readinessTask,
      source: readinessTask.assignmentSource || "AUTO_NEAREST",
    });
  }

  return { inboxTask, readinessTask, job };
}

function mapTask({ inboxTask, readinessTask, job }) {
  const site = readinessTask.siteSnapshot || {};

  return {
    id: String(inboxTask?._id || readinessTask._id),
    inboxTaskId: inboxTask?._id ? String(inboxTask._id) : "",
    taskId: String(inboxTask?._id || readinessTask._id),
    readinessTaskId: String(readinessTask._id),
    executionJobReadinessTaskId: String(readinessTask._id),
    sourceType: "EXECUTION_JOB_READINESS",
    taskSource: "EXECUTION_JOB_READINESS",
    taskType: readinessTask.taskType || "PRE_POOL_SITE_READINESS",
    executionJobId: String(readinessTask.executionJobId),
    executionJobAssignmentId: String(
      readinessTask.executionJobAssignmentId || ""
    ),
    status: readinessTask.status,
    decision: readinessTask.decision,
    priority: job?.priority || inboxTask?.priority || "NORMAL",
    title: job?.title || inboxTask?.title || "Site readiness",
    workTitle: job?.title || inboxTask?.title || "Site readiness",
    jobCode: job?.jobCode || inboxTask?.workOrderNo || "",
    categoryName:
      readinessTask.categorySnapshot?.name ||
      job?.categorySnapshot?.name ||
      job?.category?.name ||
      "",
    workTypeName:
      readinessTask.workTypeSnapshot?.title ||
      readinessTask.workTypeSnapshot?.name ||
      job?.workTypeSnapshot?.title ||
      job?.workType?.name ||
      "",
    optionSnapshot: readinessTask.optionSnapshot || [],
    questionnaire:
      readinessTask.questionnaireSnapshot ||
      resolveReadinessQuestionnaire({
        categorySnapshot:
          readinessTask.categorySnapshot || job?.categorySnapshot || job?.category,
        workTypeSnapshot:
          readinessTask.workTypeSnapshot || job?.workTypeSnapshot || job?.workType,
        optionSnapshot:
          readinessTask.optionSnapshot || job?.catalogSelection?.options || [],
        readinessQuestionCodes:
          job?.catalogSelection?.readinessQuestionCodes ||
          job?.readinessQuestionCodes ||
          [],
      }),
    proposedWorkerRoles: readinessTask.proposedWorkerRoles || [],
    confirmedWorkerRoles: readinessTask.confirmedWorkerRoles || [],
    answers: readinessTask.checklistAnswers || [],
    proofPhotos: readinessTask.proofPhotos || [],
    reachedLocation: readinessTask.reachedLocation || null,
    blockerCode: readinessTask.blockerCode || "",
    blockerNote: readinessTask.blockerNote || "",
    site: {
      id: String(site.siteId || ""),
      name: site.name || "Assigned site",
      title: site.name || "Assigned site",
      address: site.address || job?.geoLocation?.formattedAddress || "",
      area: site.area || job?.workLocation?.locationLabel || "",
      latitude: site.latitude ?? job?.geoLocation?.latitude,
      longitude: site.longitude ?? job?.geoLocation?.longitude,
      radiusMeters: site.radiusMeters || job?.geoLocation?.radiusMeters || 150,
    },
    assignedAt: readinessTask.assignedAt || inboxTask?.assignedAt,
    acceptedAt: readinessTask.acceptedAt || inboxTask?.acceptedAt,
    reachedAt: readinessTask.reachedAt || inboxTask?.visitConfirmedAt,
    completedAt: readinessTask.completedAt,
    dueAt: inboxTask?.dueAt || readinessTask.scheduledAt || job?.target?.startAt,
  };
}

async function syncAndRespond(res, context) {
  const syncedInbox = await syncSupervisorVisitInboxTask(context.readinessTask);
  const inboxTask = syncedInbox || context.inboxTask;

  return res.json({
    success: true,
    data: mapTask({ ...context, inboxTask }),
  });
}

export async function listMyReadinessTasks(req, res) {
  try {
    const supervisorId = getSupervisorId(req);
    if (!supervisorId) {
      return res.status(401).json({
        success: false,
        message: "Supervisor authentication required",
      });
    }

    const inboxTasks = await SupervisorTask.find({
      supervisorId,
      taskSource: "EXECUTION_JOB_READINESS",
      isActive: true,
    })
      .sort({ assignedAt: -1, createdAt: -1 })
      .lean();

    const readinessIds = inboxTasks
      .map((item) => item.executionJobReadinessTaskId)
      .filter(Boolean);

    const readinessTasks = await ExecutionJobReadinessTask.find({
      _id: { $in: readinessIds },
      supervisorId,
      isActive: true,
    }).lean();

    const readinessMap = new Map(
      readinessTasks.map((item) => [String(item._id), item])
    );

    const jobIds = readinessTasks.map((item) => item.executionJobId).filter(Boolean);
    const jobs = await ExecutionJob.find({ _id: { $in: jobIds } }).lean();
    const jobMap = new Map(jobs.map((item) => [String(item._id), item]));

    const data = inboxTasks
      .map((inboxTask) => {
        const readinessTask = readinessMap.get(
          String(inboxTask.executionJobReadinessTaskId)
        );
        if (!readinessTask) return null;
        return mapTask({
          inboxTask,
          readinessTask,
          job: jobMap.get(String(readinessTask.executionJobId)),
        });
      })
      .filter(Boolean);

    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Unable to load readiness tasks");
  }
}

export async function getMyReadinessTask(req, res) {
  try {
    const supervisorId = getSupervisorId(req);
    const context = await resolveOwnedReadinessContext({
      taskRef: req.params.taskId,
      supervisorId,
    });

    if (!context) {
      return res.status(404).json({
        success: false,
        message: "Readiness task not found",
      });
    }

    if (!context.readinessTask.questionnaireSnapshot?.sections?.length) {
      context.readinessTask.questionnaireSnapshot = resolveReadinessQuestionnaire({
        categorySnapshot:
          context.readinessTask.categorySnapshot ||
          context.job?.categorySnapshot ||
          context.job?.category,
        workTypeSnapshot:
          context.readinessTask.workTypeSnapshot ||
          context.job?.workTypeSnapshot ||
          context.job?.workType,
        optionSnapshot:
          context.readinessTask.optionSnapshot ||
          context.job?.catalogSelection?.options ||
          [],
        readinessQuestionCodes:
          context.job?.catalogSelection?.readinessQuestionCodes ||
          context.job?.readinessQuestionCodes ||
          [],
      });
      await context.readinessTask.save();
    }

    return res.json({ success: true, data: mapTask(context) });
  } catch (error) {
    return sendError(res, error, "Unable to load readiness task");
  }
}

export async function acceptReadinessTask(req, res) {
  try {
    const context = await resolveOwnedReadinessContext({
      taskRef: req.params.taskId,
      supervisorId: getSupervisorId(req),
    });
    if (!context) return res.status(404).json({ success: false, message: "Readiness task not found" });

    if (context.readinessTask.status === "ASSIGNED") {
      context.readinessTask.status = "ACCEPTED";
      context.readinessTask.acceptedAt = new Date();
      await context.readinessTask.save();
    }

    await ExecutionJob.findByIdAndUpdate(context.job._id, {
      status: "SITE_READINESS_IN_PROGRESS",
      "readiness.status": "IN_PROGRESS",
      "readiness.acceptedAt": context.readinessTask.acceptedAt,
      "readiness.updatedAt": new Date(),
    });

    return syncAndRespond(res, context);
  } catch (error) {
    return sendError(res, error, "Unable to accept readiness task");
  }
}

export async function markReadinessReached(req, res) {
  try {
    const context = await resolveOwnedReadinessContext({
      taskRef: req.params.taskId,
      supervisorId: getSupervisorId(req),
    });
    if (!context) return res.status(404).json({ success: false, message: "Readiness task not found" });

    context.readinessTask.status = "REACHED_SITE";
    context.readinessTask.reachedAt = new Date();
    context.readinessTask.reachedLocation = {
      ...req.body,
      capturedAt: req.body?.capturedAt || new Date(),
    };
    await context.readinessTask.save();

    await ExecutionJob.findByIdAndUpdate(context.job._id, {
      "readiness.reachedAt": context.readinessTask.reachedAt,
      "readiness.reachedLocation": context.readinessTask.reachedLocation,
      "readiness.updatedAt": new Date(),
    });

    return syncAndRespond(res, context);
  } catch (error) {
    return sendError(res, error, "Unable to mark site reached");
  }
}

export async function saveReadinessDraft(req, res) {
  try {
    const context = await resolveOwnedReadinessContext({
      taskRef: req.params.taskId,
      supervisorId: getSupervisorId(req),
    });
    if (!context) return res.status(404).json({ success: false, message: "Readiness task not found" });

    if (Array.isArray(req.body.answers)) {
      context.readinessTask.checklistAnswers = req.body.answers;
    }
    if (Array.isArray(req.body.proofPhotos)) {
      context.readinessTask.proofPhotos = req.body.proofPhotos.slice(0, 20);
    }
    if (Array.isArray(req.body.confirmedWorkerRoles)) {
      context.readinessTask.confirmedWorkerRoles = req.body.confirmedWorkerRoles;
    }
    if (req.body.reachedLocation) {
      context.readinessTask.reachedLocation = req.body.reachedLocation;
    }

    if (!["READY", "BLOCKED", "NOT_FEASIBLE"].includes(context.readinessTask.status)) {
      context.readinessTask.status = "IN_PROGRESS";
    }

    await context.readinessTask.save();
    return syncAndRespond(res, context);
  } catch (error) {
    return sendError(res, error, "Unable to save readiness draft");
  }
}

export async function submitReadinessDecision(req, res) {
  try {
    const supervisorId = getSupervisorId(req);
    const context = await resolveOwnedReadinessContext({
      taskRef: req.params.taskId,
      supervisorId,
    });
    if (!context) return res.status(404).json({ success: false, message: "Readiness task not found" });

    const submission = {
      ...req.body,
      reachedLocation:
        req.body.reachedLocation || context.readinessTask.reachedLocation,
      proofPhotos: req.body.proofPhotos || context.readinessTask.proofPhotos,
      answers: req.body.answers || context.readinessTask.checklistAnswers,
    };

    validateReadinessSubmission(context.readinessTask, submission);

    const decision = String(submission.decision || "").toUpperCase();
    context.readinessTask.status = decision;
    context.readinessTask.decision = decision;
    context.readinessTask.checklistAnswers = submission.answers;
    context.readinessTask.proofPhotos = submission.proofPhotos;
    context.readinessTask.reachedLocation = submission.reachedLocation;
    context.readinessTask.confirmedWorkerRoles = submission.confirmedWorkerRoles?.length
      ? submission.confirmedWorkerRoles
      : context.readinessTask.proposedWorkerRoles;
    context.readinessTask.blockerCode =
      decision === "READY"
        ? ""
        : String(submission.blockerCode || "OTHER").toUpperCase();
    context.readinessTask.blockerNote =
      decision === "READY" ? "" : String(submission.blockerNote || "").trim();
    context.readinessTask.completedAt = new Date();
    await context.readinessTask.save();

    const commonReadiness = {
      "readiness.status": decision,
      "readiness.verifiedBy": supervisorId,
      "readiness.verifiedAt": new Date(),
      "readiness.taskId": context.readinessTask._id,
      "readiness.reachedAt":
        context.readinessTask.reachedAt ||
        context.job?.readiness?.reachedAt ||
        new Date(),
      "readiness.reachedLocation":
        context.readinessTask.reachedLocation ||
        context.job?.readiness?.reachedLocation ||
        null,
      "readiness.updatedAt": new Date(),
    };

    let workerMatchingResult = null;

    if (decision === "READY") {
      const finalRoles = (context.readinessTask.confirmedWorkerRoles || []).filter(
        (role) => Number(role?.requiredCount || 0) > 0
      );

      await ExecutionJob.findByIdAndUpdate(context.job._id, {
        status: "READY_FOR_WORKER_MATCHING",
        statusReason: "SITE_READINESS_COMPLETED",
        ...(finalRoles.length ? { teamRequirements: finalRoles } : {}),
        ...commonReadiness,
        "readiness.blockerCode": "",
        "readiness.blockerNote": "",
        "workerMatching.status": "WAITING_FOR_POOL_CREATION",
        "workerMatching.lastError": "",
      });

      workerMatchingResult = await ensureWorkerPoolAfterReadiness({
        executionJobId: context.job._id,
        supervisorId,
      });
    } else {
      await ExecutionJob.findByIdAndUpdate(context.job._id, {
        status: "SITE_BLOCKED",
        statusReason: context.readinessTask.blockerCode,
        ...commonReadiness,
        "readiness.blockerCode": context.readinessTask.blockerCode,
        "readiness.blockerNote": context.readinessTask.blockerNote,
        "workerMatching.status": "BLOCKED_BY_READINESS",
      });
    }

    const syncedInbox = await syncSupervisorVisitInboxTask(context.readinessTask);
    return res.json({
      success: true,
      data: mapTask({ ...context, inboxTask: syncedInbox || context.inboxTask }),
      workerMatching: workerMatchingResult
        ? {
          started: Boolean(workerMatchingResult?.pool),
          retryRequired: Boolean(workerMatchingResult?.retryRequired),
          alreadyCreated: Boolean(workerMatchingResult?.alreadyCreated),
          poolId: workerMatchingResult?.pool?._id || null,
          offersCreated: Number(workerMatchingResult?.offersCreated || 0),
          attendanceSetup: workerMatchingResult?.attendanceSetup
            ? {
              status: workerMatchingResult.attendanceSetup?.job?.attendanceSetup?.status || "",
              attendanceLocationId:
                workerMatchingResult.attendanceSetup?.location?._id ||
                workerMatchingResult.attendanceSetup?.job?.attendanceSetup?.attendanceLocationId ||
                null,
              created: Boolean(workerMatchingResult.attendanceSetup?.created),
              alreadyReady: Boolean(workerMatchingResult.attendanceSetup?.alreadyReady),
            }
            : null,
          matchingSummary: workerMatchingResult?.matchingSummary || [],
          code: workerMatchingResult?.code || "",
          message: workerMatchingResult?.message || "",
        }
        : null,
    });
  } catch (error) {
    return sendError(res, error, "Unable to submit readiness decision");
  }
}
