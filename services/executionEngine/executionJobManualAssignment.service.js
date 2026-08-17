import mongoose from "mongoose";
import VendorUser from "../../models/VendorUsers.js";
import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";
import { buildWorkerPaymentSnapshot } from "../executionJobs/executionJobPayment.service.js";
import { sendVendorNotification, getISTDateKey } from "../vendorNotificationService.js";

const ACTIVE_ASSIGNMENT_STATUSES = ["PARTIALLY_ASSIGNED", "TEAM_ASSIGNED", "ACTIVE"];
const ACTIVE_WORKER_STATUSES = ["ASSIGNED", "OFFERED", "ACCEPTED"];
const ASSIGNABLE_JOB_STATUSES = ["PUBLISHED", "MATCHING_WORKERS", "PARTIALLY_ASSIGNED", "TEAM_ASSIGNED"];

const normalizeKey = (value) => String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
const asId = (value) => new mongoose.Types.ObjectId(value);

function workerSearchText(worker) {
  return [
    worker.department,
    worker.role,
    worker.skillCategory,
    ...(worker.skills || []),
    ...Object.keys(worker.skillsV2?.construction || {}),
    ...Object.values(worker.skillsV2?.construction || {}).flat(),
    ...Object.keys(worker.skillsV2?.interior || {}),
    ...Object.values(worker.skillsV2?.interior || {}).flat(),
  ].map(normalizeKey).filter(Boolean);
}

export function workerMatchesRole(worker, roleRequirement) {
  const roleKey = normalizeKey(roleRequirement?.roleKey);
  const tradeKey = normalizeKey(roleRequirement?.tradeKey);
  if (!roleKey && !tradeKey) return true;

  const department = normalizeKey(worker?.department);
  const values = new Set(workerSearchText(worker));
  const hasAny = (tokens = []) => tokens.some((token) => values.has(normalizeKey(token)));

  const helperDepartments = new Set(["HELPER", "GENERAL_HELPER", "LABOUR", "LABOR", "CONSTRUCTION_HELPER"]);
  const isActualHelper = helperDepartments.has(department) || hasAny([
    "HELPER", "GENERAL_HELPER", "LABOUR", "LABOR", "CONSTRUCTION_HELPER",
    "MATERIAL_HANDLING", "LOADING_UNLOADING",
  ]);

  // Helper roles may be filled by verified/general construction helpers, but never by
  // a skilled worker from an unrelated trade merely because one skill contains the trade word.
  if (roleKey.includes("HELPER")) return isActualHelper;

  const tradeDepartments = {
    RCC_WORK: ["RCC", "RCC_WORK", "STRUCTURAL", "STRUCTURE"],
    RCC: ["RCC", "RCC_WORK", "STRUCTURAL", "STRUCTURE"],
    TILING: ["TILING", "TILE"],
    TILE: ["TILING", "TILE"],
    MASONRY: ["MASONRY", "MASON"],
    PLUMBING: ["PLUMBING", "PLUMBER"],
    ELECTRICAL: ["ELECTRICAL", "ELECTRICIAN"],
    PAINTING: ["PAINTING", "PAINTER"],
    INTERIOR: ["INTERIOR", "CARPENTRY", "CARPENTER"],
  };

  const acceptedDepartments = tradeDepartments[tradeKey] || [tradeKey];
  if (tradeKey && acceptedDepartments.length && !acceptedDepartments.includes(department)) return false;

  const roleSkills = {
    SHUTTERING_CARPENTER: ["SHUTTERING", "FORMWORK", "CENTERING", "SLAB_WORK"],
    FORMWORK_CARPENTER: ["SHUTTERING", "FORMWORK", "CENTERING", "SLAB_WORK"],
    BAR_BENDER_FITTER: ["BAR_BENDING", "BAR_BENDER", "STEEL_FIXING", "REBAR", "STEEL_FITTER"],
    BAR_BENDER: ["BAR_BENDING", "BAR_BENDER", "STEEL_FIXING", "REBAR", "STEEL_FITTER"],
    STEEL_FIXER: ["BAR_BENDING", "BAR_BENDER", "STEEL_FIXING", "REBAR", "STEEL_FITTER"],
    TILE_MASON: ["TILING", "FLOOR_TILING", "WALL_TILING", "BATHROOM_TILING", "TILE_FIXING", "TILE_GROUTING", "STONE_WORK"],
    TILING_MASON: ["TILING", "FLOOR_TILING", "WALL_TILING", "BATHROOM_TILING", "TILE_FIXING", "TILE_GROUTING", "STONE_WORK"],
    MASON: ["BRICKWORK", "BLOCKWORK", "PLASTERING", "MASONRY"],
    PLUMBER: ["PIPELINE_LAYOUT", "BATHROOM_FITTINGS", "CPVC_WORK", "UPVC_DRAINAGE", "PLUMBING"],
    ELECTRICIAN: ["CONCEALED_WIRING", "DB_INSTALLATION", "CONDUIT_WORK", "SWITCH_SOCKET_FIXING", "ELECTRICAL"],
    PAINTER: ["PUTTY", "PRIMER", "PAINTING", "TEXTURE_PAINT"],
  };

  const requiredSkills = roleSkills[roleKey];
  if (requiredSkills?.length) {
    // Once the worker belongs to the correct trade department, allow every
    // experience band for the skilled/main role. Ranking still places senior
    // and experienced workers first, but beginner/junior/semi-skilled workers
    // remain eligible when more offers are required.
    if (tradeKey && acceptedDepartments.includes(department)) return true;
    return hasAny(requiredSkills);
  }

  // Unknown skilled roles still require a role token or a matching trade
  // department. This keeps unrelated trades out while avoiding experience-band
  // exclusions inside the correct trade.
  return values.has(roleKey) || (tradeKey && acceptedDepartments.includes(department));
}

async function activeExecutionJobWorkerIds(excludeJobId = null) {
  const query = {
    status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    workers: { $elemMatch: { status: { $in: ACTIVE_WORKER_STATUSES } } },
  };
  if (excludeJobId) query.executionJobId = { $ne: asId(excludeJobId) };
  const assignments = await ExecutionJobAssignment.find(query).select("workers.workerId workers.status").lean();
  return new Set(assignments.flatMap((a) => (a.workers || []).filter((w) => ACTIVE_WORKER_STATUSES.includes(w.status)).map((w) => String(w.workerId))));
}

export async function listEligibleWorkers({ jobId, roleKey, search = "", page = 1, limit = 30, includeUnavailable = false }) {
  const job = await ExecutionJob.findById(jobId).lean();
  if (!job) return null;
  const role = (job.teamRequirements || []).find((r) => normalizeKey(r.roleKey) === normalizeKey(roleKey));
  if (!role) {
    const error = new Error("JOB_ROLE_NOT_FOUND");
    error.code = "JOB_ROLE_NOT_FOUND";
    throw error;
  }

  const query = { isActive: true, approvalStatus: "APPROVED", isRestricted: { $ne: true } };
  if (search) {
    const safe = String(search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query.$or = [
      { fullName: new RegExp(safe, "i") },
      { "profile.fullName": new RegExp(safe, "i") },
      { mobile: new RegExp(safe, "i") },
      { userId: new RegExp(safe, "i") },
    ];
  }

  const workers = await VendorUser.find(query).sort({ lastAssignedAt: 1, createdAt: -1 }).lean();
  const availabilityRows = await WorkerAvailability.find({ workerId: { $in: workers.map((w) => w._id) } }).lean();
  const availabilityMap = new Map(availabilityRows.map((a) => [String(a.workerId), a]));
  const busyIds = await activeExecutionJobWorkerIds(jobId);

  const normalized = workers.map((worker) => {
    const availability = availabilityMap.get(String(worker._id));
    const capacityAvailable = !availability || Number(availability.activeAssignmentCount || 0) < Number(availability.maxActiveAssignments || 1);
    const statusAvailable = !availability || ["AVAILABLE"].includes(availability.currentStatus);
    const hasConflict = busyIds.has(String(worker._id)) || !capacityAvailable || !statusAvailable;
    const roleMatched = workerMatchesRole(worker, role);
    return {
      workerId: worker._id,
      name: worker.fullName || worker.profile?.fullName || worker.username || "Worker",
      mobile: worker.mobile || "",
      department: worker.department || "",
      skillCategory: worker.skillCategory || "",
      skillLevel: worker.skillLevel || 1,
      city: worker.city || "",
      stationAssignment: worker.stationAssignment || null,
      roleMatched,
      available: !hasConflict,
      conflictCode: hasConflict ? (busyIds.has(String(worker._id)) ? "ACTIVE_EXECUTION_JOB" : "WORKER_NOT_AVAILABLE") : "",
      availability: availability || { currentStatus: "AVAILABLE", activeAssignmentCount: 0, maxActiveAssignments: 1 },
    };
  }).filter((row) => row.roleMatched && (includeUnavailable || row.available));

  const start = (page - 1) * limit;
  return {
    job,
    role,
    rows: normalized.slice(start, start + limit),
    total: normalized.length,
    page,
    limit,
    pages: Math.max(1, Math.ceil(normalized.length / limit)),
  };
}

function validateRequestedTeam(job, requestedWorkers, { allowIncomplete = false } = {}) {
  const errors = [];
  const workerIds = requestedWorkers.map((w) => String(w.workerId));
  if (new Set(workerIds).size !== workerIds.length) errors.push({ code: "DUPLICATE_WORKER_SELECTION" });

  const selectedByRole = new Map();
  requestedWorkers.forEach((w) => {
    const key = normalizeKey(w.roleKey);
    selectedByRole.set(key, (selectedByRole.get(key) || 0) + 1);
  });

  for (const role of job.teamRequirements || []) {
    const key = normalizeKey(role.roleKey);
    const selected = selectedByRole.get(key) || 0;
    if (selected > Number(role.requiredCount || 0)) errors.push({ code: "ROLE_OVERFILLED", roleKey: key, required: role.requiredCount, selected });
    if (!allowIncomplete && selected !== Number(role.requiredCount || 0)) errors.push({ code: "TEAM_REQUIREMENT_NOT_MET", roleKey: key, required: role.requiredCount, selected });
  }

  for (const key of selectedByRole.keys()) {
    if (!(job.teamRequirements || []).some((r) => normalizeKey(r.roleKey) === key)) errors.push({ code: "UNKNOWN_JOB_ROLE", roleKey: key });
  }
  return errors;
}

export async function assignWorkersManually({ jobId, selections, actor, allowIncomplete = false, overrideReason = "" }) {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const job = await ExecutionJob.findById(jobId).session(session);
      if (!job) {
        const error = new Error("JOB_NOT_FOUND"); error.code = "JOB_NOT_FOUND"; throw error;
      }
      if (!ASSIGNABLE_JOB_STATUSES.includes(job.status)) {
        const error = new Error("JOB_NOT_ASSIGNABLE"); error.code = "JOB_NOT_ASSIGNABLE"; throw error;
      }
      if (!Array.isArray(selections) || selections.length < 1) {
        const error = new Error("WORKER_SELECTION_REQUIRED"); error.code = "WORKER_SELECTION_REQUIRED"; throw error;
      }
      const teamErrors = validateRequestedTeam(job, selections, { allowIncomplete });
      if (teamErrors.length && !overrideReason) {
        const error = new Error("TEAM_ASSIGNMENT_INVALID"); error.code = "TEAM_ASSIGNMENT_INVALID"; error.details = teamErrors; throw error;
      }

      const ids = selections.map((s) => asId(s.workerId));
      const workers = await VendorUser.find({ _id: { $in: ids }, isActive: true, approvalStatus: "APPROVED", isRestricted: { $ne: true } }).session(session).lean();
      if (workers.length !== ids.length) {
        const error = new Error("ONE_OR_MORE_WORKERS_INELIGIBLE"); error.code = "ONE_OR_MORE_WORKERS_INELIGIBLE"; throw error;
      }
      const workerMap = new Map(workers.map((w) => [String(w._id), w]));
      const busyIds = await activeExecutionJobWorkerIds(jobId);
      const availabilityRows = await WorkerAvailability.find({ workerId: { $in: ids } }).session(session).lean();
      const availabilityMap = new Map(availabilityRows.map((a) => [String(a.workerId), a]));

      const snapshots = selections.map((selection) => {
        const worker = workerMap.get(String(selection.workerId));
        const role = job.teamRequirements.find((r) => normalizeKey(r.roleKey) === normalizeKey(selection.roleKey));
        if (!role) { const error = new Error("JOB_ROLE_NOT_FOUND"); error.code = "JOB_ROLE_NOT_FOUND"; throw error; }
        const availability = availabilityMap.get(String(worker._id));
        const conflict = busyIds.has(String(worker._id)) || (availability && (availability.currentStatus !== "AVAILABLE" || Number(availability.activeAssignmentCount || 0) >= Number(availability.maxActiveAssignments || 1)));
        const roleMatched = workerMatchesRole(worker, role);
        if ((conflict || !roleMatched) && !overrideReason) {
          const error = new Error(conflict ? "WORKER_ASSIGNMENT_CONFLICT" : "WORKER_ROLE_MISMATCH");
          error.code = conflict ? "WORKER_ASSIGNMENT_CONFLICT" : "WORKER_ROLE_MISMATCH";
          error.details = { workerId: worker._id, roleKey: role.roleKey };
          throw error;
        }
        return { ...buildWorkerPaymentSnapshot({ job, roleRequirement: role, worker }), status: "ASSIGNED" };
      });

      const assignment = await ExecutionJobAssignment.findOne({ executionJobId: job._id }).session(session);
      if (!assignment) { const error = new Error("JOB_ASSIGNMENT_NOT_FOUND"); error.code = "JOB_ASSIGNMENT_NOT_FOUND"; throw error; }
      if ((assignment.workers || []).some((worker) => ACTIVE_WORKER_STATUSES.includes(worker.status))) {
        const error = new Error("MANUAL_ASSIGNMENT_ALREADY_EXISTS");
        error.code = "MANUAL_ASSIGNMENT_ALREADY_EXISTS";
        throw error;
      }
      const totalRequired = (job.teamRequirements || []).reduce((sum, r) => sum + Number(r.requiredCount || 0), 0);
      const complete = snapshots.length === totalRequired && teamErrors.length === 0;
      assignment.assignmentMode = job.assignmentMode === "AUTOMATIC" ? "MIXED" : "MANUAL";
      assignment.workers = snapshots;
      assignment.status = complete ? "TEAM_ASSIGNED" : "PARTIALLY_ASSIGNED";
      assignment.updatedBy = actor.id;
      await assignment.save({ session });

      job.status = complete ? "TEAM_ASSIGNED" : "PARTIALLY_ASSIGNED";
      job.updatedBy = actor.id;
      await job.save({ session });

      await WorkerAvailability.bulkWrite(
        ids.map((workerId) => ({
          updateOne: {
            filter: { workerId },
            update: {
              $inc: { activeAssignmentCount: 1 },
              $set: { currentStatus: "BOOKED", lastStatusChangedAt: new Date(), isActive: true },
              $setOnInsert: { maxActiveAssignments: 1, dailyCapacityHours: 8, weeklyCapacityDays: 6 },
            },
            upsert: true,
          },
        })),
        { session }
      );
      await VendorUser.updateMany({ _id: { $in: ids } }, { $set: { lastAssignedAt: new Date() } }, { session });

      await ExecutionJobAuditLog.create([{
        executionJobId: job._id,
        action: "WORKERS_MANUALLY_ASSIGNED",
        actorType: actor.type || "ADMIN",
        actorId: actor.id,
        actorName: actor.name || "",
        actorRole: actor.role || "",
        after: { assignmentId: assignment._id, workers: snapshots, status: assignment.status },
        reason: overrideReason,
        metadata: { allowIncomplete, overrideUsed: Boolean(overrideReason) },
      }], { session });
      result = { job: job.toObject(), assignment: assignment.toObject() };
    });
  } finally {
    await session.endSession();
  }

  for (const worker of result.assignment.workers || []) {
    sendVendorNotification({
      vendorId: worker.workerId,
      type: "EXECUTION_JOB_ASSIGNED",
      title: "New job assigned",
      body: `${result.job.title} has been assigned to you.`,
      data: { executionJobId: String(result.job._id), assignmentId: String(result.assignment._id), sourceType: "EXECUTION_JOB" },
      dateKey: getISTDateKey(),
      cooldownMinutes: 1,
      maxPerDay: 20,
    }).catch((error) => console.error("execution job assignment notification failed", error));
  }
  return result;
}
