import Staff from "../../models/Staff.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";
import ExecutionJobReadinessTask from "../../models/executionJobs/ExecutionJobReadinessTask.js";
import SupervisorTask from "../../models/workOrder/SupervisorTask.js";

const SUPERVISOR_ROLES = ["SITE_SUPERVISOR", "SITE_ENGINEER", "SUPERVISOR"];
const ACTIVE_TASK_STATUSES = ["ASSIGNED", "ACCEPTED", "REACHED_SITE", "IN_PROGRESS"];

const numberOrNull = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalize = (value) => String(value || "").trim().toUpperCase();

export function requiresPrePoolReadiness(job = {}) {
  return normalize(job.sourceType) === "DIRECT_ADMIN";
}

function haversineMeters(a = {}, b = {}) {
  const lat1 = numberOrNull(a.latitude);
  const lon1 = numberOrNull(a.longitude);
  const lat2 = numberOrNull(b.latitude);
  const lon2 = numberOrNull(b.longitude);
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null;
  const radius = 6371000;
  const radians = (degree) => (degree * Math.PI) / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(radius * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

function staffLocation(staff = {}) {
  const base = staff.operationProfile?.baseLocation || {};
  return {
    latitude: numberOrNull(base.latitude ?? base.lat),
    longitude: numberOrNull(base.longitude ?? base.lng),
  };
}

function jobLocation(job = {}) {
  return {
    latitude: numberOrNull(job.geoLocation?.latitude),
    longitude: numberOrNull(job.geoLocation?.longitude),
  };
}

function baseAreaSnapshot(staff = {}) {
  const base = staff.operationProfile?.baseLocation || {};
  return {
    baseArea: String(base.area || base.locality || staff.operationProfile?.area || "").trim(),
    city: String(base.city || staff.operationProfile?.city || "").trim(),
    zone: String(base.zone || staff.operationProfile?.zone || "").trim(),
  };
}

function siteSnapshot(job = {}) {
  return {
    siteId: job.siteId || null,
    name: job.siteSnapshot?.name || job.siteSnapshot?.siteName || job.workLocation?.locationLabel || "Assigned site",
    address: job.geoLocation?.formattedAddress || job.siteSnapshot?.address || "",
    area: job.workLocation?.locationLabel || job.siteSnapshot?.area || "",
    city: job.siteSnapshot?.city || "",
    zone: job.workLocation?.zone || job.siteSnapshot?.zone || "",
    latitude: numberOrNull(job.geoLocation?.latitude),
    longitude: numberOrNull(job.geoLocation?.longitude),
    radiusMeters: Number(job.geoLocation?.radiusMeters || 150),
  };
}

async function activeTaskWorkloads(supervisorIds = []) {
  if (!supervisorIds.length) return new Map();
  const rows = await ExecutionJobReadinessTask.aggregate([
    { $match: { supervisorId: { $in: supervisorIds }, status: { $in: ACTIVE_TASK_STATUSES }, isActive: true } },
    { $group: { _id: "$supervisorId", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), Number(row.count || 0)]));
}

function buildQuestionnaireSnapshot(job = {}) {
  const questionCodes = Array.from(new Set([
    "CORRECT_ASSIGNED_SITE",
    "WORK_AREA_IDENTIFIED",
    "SITE_ACCESS_READY",
    "PREVIOUS_STAGE_COMPLETE",
    "MATERIALS_AVAILABLE",
    "DRAWINGS_AVAILABLE",
    "TOOLS_EQUIPMENT_READY",
    "SAFETY_ARRANGEMENTS_READY",
    ...(job.readinessQuestionCodes || []),
    ...(job.catalogSelection?.readinessQuestionCodes || []),
  ].filter(Boolean)));

  return {
    version: Number(job.catalogSelection?.resolverVersion || 1),
    generatedFrom: {
      categoryCode: job.catalogSelection?.categoryCode || job.category?.key || "",
      workTypeCode: job.catalogSelection?.workTypeCode || job.workType?.key || "",
      options: job.catalogSelection?.options || [],
    },
    questionCodes,
  };
}


function readinessStatusToInboxStatus(status = "ASSIGNED") {
  const normalized = normalize(status);
  if (["READY", "BLOCKED", "NOT_FEASIBLE", "CANCELLED"].includes(normalized)) return normalized;
  if (["REACHED_SITE", "IN_PROGRESS", "ACCEPTED"].includes(normalized)) return normalized;
  return "ASSIGNED";
}

export async function ensureSupervisorVisitInboxTask({ job, assignment, readinessTask, actor = {}, source = "AUTO_NEAREST" } = {}) {
  if (!job?._id || !assignment?._id || !readinessTask?._id || !readinessTask?.supervisorId) {
    return null;
  }

  const site = readinessTask.siteSnapshot || siteSnapshot(job);
  const status = readinessStatusToInboxStatus(readinessTask.status);

  return SupervisorTask.findOneAndUpdate(
    {
      taskSource: "EXECUTION_JOB_READINESS",
      executionJobReadinessTaskId: readinessTask._id,
    },
    {
      $set: {
        executionJobId: job._id,
        executionJobAssignmentId: assignment._id,
        supervisorId: readinessTask.supervisorId,
        supervisorEntityType: "STAFF",
        categoryId: job.categoryId || null,
        workTypeId: job.workTypeId || null,
        title: job.title || "Site readiness verification",
        priority: job.priority || "NORMAL",
        status,
        assignedAt: readinessTask.assignedAt || new Date(),
        acceptedAt: readinessTask.acceptedAt || null,
        visitConfirmedAt: readinessTask.reachedAt || null,
        dueAt: readinessTask.scheduledAt || job.target?.startAt || null,
        assignmentSource: source === "ADMIN_RETRY" ? "ADMIN_RETRY" : "AUTO_NEAREST",
        activeStep: status === "ASSIGNED" ? "details" : status === "ACCEPTED" ? "route" : status === "REACHED_SITE" ? "site-proof" : "verification",
        isVerificationCompleted: ["READY", "BLOCKED", "NOT_FEASIBLE"].includes(status),
        verificationSubmittedAt: readinessTask.completedAt || null,
        sourceSnapshot: {
          executionJobId: job._id,
          readinessTaskId: readinessTask._id,
          jobCode: job.jobCode || "",
          categorySnapshot: job.categorySnapshot || job.category || null,
          workTypeSnapshot: job.workTypeSnapshot || job.workType || null,
          optionSnapshot: readinessTask.optionSnapshot || job.catalogSelection?.options || [],
          site,
          target: job.target || null,
          quantity: job.quantity || null,
          proposedWorkerRoles: readinessTask.proposedWorkerRoles || job.teamRequirements || [],
        },
        notes: readinessTask.blockerNote || "",
        isActive: readinessTask.isActive !== false,
      },
      $setOnInsert: {
        workOrderId: null,
        workOrderNo: job.jobCode || "",
        clientId: null,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
}

export async function syncSupervisorVisitInboxTask(readinessTask) {
  if (!readinessTask?._id) return null;

  const [job, assignment] = await Promise.all([
    ExecutionJob.findById(readinessTask.executionJobId),
    ExecutionJobAssignment.findById(readinessTask.executionJobAssignmentId),
  ]);

  if (!job || !assignment) return null;

  return ensureSupervisorVisitInboxTask({
    job,
    assignment,
    readinessTask,
    source: readinessTask.assignmentSource || "AUTO_NEAREST",
  });
}

export async function ensurePrePoolReadinessAssignment({ executionJobId, actor = {}, source = "AUTO_NEAREST" } = {}) {
  const [job, assignment] = await Promise.all([
    ExecutionJob.findById(executionJobId),
    ExecutionJobAssignment.findOne({ executionJobId }),
  ]);

  if (!job || !assignment) return { assigned: false, reason: "JOB_OR_ASSIGNMENT_NOT_FOUND" };
  if (!requiresPrePoolReadiness(job)) return { assigned: false, skipped: true, reason: "PRE_POOL_READINESS_NOT_REQUIRED" };

  const existingTask = await ExecutionJobReadinessTask.findOne({
    executionJobId: job._id,
    taskType: "PRE_POOL_SITE_READINESS",
    isActive: true,
  });
  if (existingTask) {
    const inboxTask = await ensureSupervisorVisitInboxTask({
      job,
      assignment,
      readinessTask: existingTask,
      actor,
      source: existingTask.assignmentSource || source,
    });

    return {
      assigned: true,
      alreadyAssigned: true,
      supervisorId: existingTask.supervisorId,
      task: existingTask,
      inboxTask,
      assignment,
    };
  }

  const supervisors = await Staff.find({
    role: { $in: SUPERVISOR_ROLES },
    isActive: true,
    "operationProfile.isAvailableForAssignment": { $ne: false },
    "operationProfile.assignmentStatus": { $nin: ["PAUSED", "ON_LEAVE", "INACTIVE"] },
  }).lean();

  if (!supervisors.length) {
    job.status = "SUPERVISOR_ASSIGNMENT_PENDING";
    job.statusReason = "SUPERVISOR_NOT_AVAILABLE";
    job.readiness.status = "PENDING";
    job.readiness.updatedAt = new Date();
    await job.save();
    return { assigned: false, reason: "SUPERVISOR_NOT_AVAILABLE" };
  }

  const workload = await activeTaskWorkloads(supervisors.map((item) => item._id));
  const target = jobLocation(job);
  const ranked = supervisors
    .map((staff) => {
      const activeCount = workload.get(String(staff._id)) || 0;
      const maxActive = Math.max(1, Number(staff.operationProfile?.maxActiveTasks || 8));
      return {
        staff,
        activeCount,
        maxActive,
        distanceMeters: haversineMeters(staffLocation(staff), target),
      };
    })
    .filter((candidate) => candidate.activeCount < candidate.maxActive)
    .sort((a, b) => {
      const aDistance = Number.isFinite(a.distanceMeters) ? a.distanceMeters : Number.MAX_SAFE_INTEGER;
      const bDistance = Number.isFinite(b.distanceMeters) ? b.distanceMeters : Number.MAX_SAFE_INTEGER;
      if (aDistance !== bDistance) return aDistance - bDistance;
      return a.activeCount - b.activeCount;
    });

  const selected = ranked[0];
  if (!selected) {
    job.status = "SUPERVISOR_ASSIGNMENT_PENDING";
    job.statusReason = "SUPERVISOR_CAPACITY_FULL";
    job.readiness.status = "PENDING";
    job.readiness.updatedAt = new Date();
    await job.save();
    return { assigned: false, reason: "SUPERVISOR_CAPACITY_FULL" };
  }

  const now = new Date();
  const area = baseAreaSnapshot(selected.staff);
  const supervisorSnapshot = {
    staffId: selected.staff._id,
    name: selected.staff.name || selected.staff.fullName || "",
    mobile: selected.staff.mobile || selected.staff.phone || "",
    role: selected.staff.role || "SITE_SUPERVISOR",
    ...area,
    distanceMeters: selected.distanceMeters,
    activeWorkload: selected.activeCount,
  };

  const task = await ExecutionJobReadinessTask.create({
    executionJobId: job._id,
    executionJobAssignmentId: assignment._id,
    supervisorId: selected.staff._id,
    supervisorSnapshot,
    siteSnapshot: siteSnapshot(job),
    categorySnapshot: job.categorySnapshot,
    workTypeSnapshot: job.workTypeSnapshot,
    optionSnapshot: job.catalogSelection?.options || [],
    questionnaireSnapshot: buildQuestionnaireSnapshot(job),
    proposedWorkerRoles: job.teamRequirements || [],
    scheduledAt: job.target?.startAt || null,
    assignmentSource: source === "ADMIN_RETRY" ? "ADMIN_RETRY" : "AUTO_NEAREST",
    assignedAt: now,
    createdBy: actor?.id || null,
    updatedBy: actor?.id || null,
  });

  const inboxTask = await ensureSupervisorVisitInboxTask({
    job,
    assignment,
    readinessTask: task,
    actor,
    source,
  });

  assignment.readinessSupervisorId = selected.staff._id;
  assignment.readinessTaskId = task._id;
  assignment.readinessAssignment = {
    source,
    status: "ASSIGNED",
    assignedAt: now,
    acceptedAt: null,
    completedAt: null,
    supervisorSnapshot,
  };
  assignment.status = "NOT_STARTED";
  assignment.updatedBy = actor?.id || assignment.updatedBy;
  await assignment.save();

  job.status = "SITE_READINESS_PENDING";
  job.statusReason = "SUPERVISOR_ASSIGNED_FOR_SITE_READINESS";
  job.readiness.required = true;
  job.readiness.status = "PENDING";
  job.readiness.assignmentId = assignment._id;
  job.readiness.taskId = task._id;
  job.readiness.supervisorId = selected.staff._id;
  job.readiness.assignedAt = now;
  job.readiness.updatedAt = now;
  await job.save();

  await ExecutionJobAuditLog.create({
    executionJobId: job._id,
    action: "PRE_POOL_READINESS_SUPERVISOR_ASSIGNED",
    actorType: actor?.type || "SYSTEM",
    actorId: actor?.id || null,
    actorName: actor?.name || "Automatic Supervisor Assignment",
    actorRole: actor?.role || "SYSTEM",
    after: {
      supervisorId: selected.staff._id,
      readinessTaskId: task._id,
      distanceMeters: selected.distanceMeters,
      activeWorkload: selected.activeCount,
      source,
    },
  });

  return { assigned: true, supervisorId: selected.staff._id, distanceMeters: selected.distanceMeters, task, inboxTask, assignment };
}

export function assertPrePoolReadinessComplete(job = {}) {
  if (!requiresPrePoolReadiness(job)) return true;
  if (normalize(job.readiness?.status) === "READY") return true;

  const error = new Error("SITE_READINESS_REQUIRED_BEFORE_WORKER_MATCHING");
  error.code = "SITE_READINESS_REQUIRED_BEFORE_WORKER_MATCHING";
  error.statusCode = 409;
  error.details = {
    executionJobId: job._id,
    readinessStatus: job.readiness?.status || "PENDING",
    readinessTaskId: job.readiness?.taskId || null,
  };
  throw error;
}
