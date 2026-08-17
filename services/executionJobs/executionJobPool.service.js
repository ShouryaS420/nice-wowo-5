import mongoose from "mongoose";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import VendorUser from "../../models/VendorUsers.js";
import { workerMatchesRole } from "../executionEngine/executionJobManualAssignment.service.js";
import { buildWorkerPaymentSnapshot } from "./executionJobPayment.service.js";
import { sendVendorNotification, getISTDateKey } from "../vendorNotificationService.js";
import { ensureExecutionJobSupervisorAssigned } from "./executionJobSupervisor.service.js";
import { assertPrePoolReadinessComplete } from "./executionJobPrePoolReadiness.service.js";
import { emitExecutionJobAssignmentUpdated } from "../realtime/realtimeEvents.js";
import { publishWorkerPoolOfferBatch } from "../realtime/workerAppEvent.service.js";
import { ensureWorkerPoolOffers } from "../intelligence/workerPoolOfferGuarantee.service.js";
import {
  buildWorkerAcceptanceSnapshot,
  resolveExecutionJobAcceptanceBindings,
} from "./executionJobWorkerAcceptance.service.js";
import { upsertJobAttendanceWindow } from "../attendanceWindows/workerAttendanceWindow.service.js";

const normalizeKey = (value = "") => String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
const normalizeSlug = (value = "") => String(value || "").trim().toLowerCase().replace(/[\s_]+/g, "-");
const activeWorkerStates = ["ASSIGNED", "OFFERED", "ACCEPTED"];
const activeAssignmentStates = ["PARTIALLY_ASSIGNED", "TEAM_ASSIGNED", "ACTIVE"];
const activeOfferStates = ["OFFERED", "VIEWED", "ACCEPTED"];
const roleAliases = Object.freeze({
  TILE_MASON: ["TILE_MASON", "TILING_MASON"],
  TILING_MASON: ["TILE_MASON", "TILING_MASON"],
  TILE_HELPER: ["TILE_HELPER", "TILING_HELPER"],
  TILING_HELPER: ["TILE_HELPER", "TILING_HELPER"],
  SHUTTERING_CARPENTER: ["SHUTTERING_CARPENTER", "FORMWORK_CARPENTER"],
  BAR_BENDER_FITTER: ["BAR_BENDER_FITTER", "BAR_BENDER", "STEEL_FIXER"],
});

function acceptedRoleKeys(value) {
  const key = normalizeKey(value);
  return roleAliases[key] || [key];
}

const skillRank = Object.freeze({ UNKNOWN: 0, HELPER: 1, SEMI_SKILLED: 2, SKILLED: 3, SENIOR: 4, EXPERT: 4, MASTER: 5, SUPERVISOR: 6 });

function dateKey(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function normalizeSkillLevel(value) {
  const token = String(value || "SKILLED").trim().toUpperCase().replace(/\s+/g, "_");
  if (token === "SEMISKILLED") return "SEMI_SKILLED";
  if (token === "EXPERT") return "SENIOR";
  if (Object.hasOwn(skillRank, token)) return token;
  const numeric = Number(value);
  if (Number.isFinite(numeric)) {
    if (numeric <= 1) return "HELPER";
    if (numeric === 2) return "SEMI_SKILLED";
    if (numeric === 3) return "SKILLED";
    if (numeric === 4) return "SENIOR";
    return "MASTER";
  }
  return "SKILLED";
}

function buildRoles(job) {
  return (job.teamRequirements || []).map((role) => ({
    requirementRoleId: role._id || null,
    tradeKey: normalizeKey(role.tradeKey || job.categorySnapshot?.slug || role.roleKey || "GENERAL"),
    roleKey: normalizeKey(role.roleKey),
    roleName: role.roleName,
    skillLevel: normalizeSkillLevel(role.minimumSkillLevel),
    requiredWorkers: Number(role.requiredCount || 0),
    availableSpots: Number(role.requiredCount || 0),
    standbyLimit: Math.max(1, Math.ceil(Number(role.requiredCount || 0) * 0.3)),
    status: "OPEN",
  }));
}

function summarize(roles) {
  return {
    totalRoles: roles.length,
    totalRequiredWorkers: roles.reduce((s, r) => s + Number(r.requiredWorkers || 0), 0),
    totalOfferedWorkers: roles.reduce((s, r) => s + Number(r.offeredWorkers || 0), 0),
    totalViewedWorkers: roles.reduce((s, r) => s + Number(r.viewedWorkers || 0), 0),
    totalAcceptedWorkers: roles.reduce((s, r) => s + Number(r.acceptedWorkers || 0), 0),
    totalJoinedWorkers: roles.reduce((s, r) => s + Number(r.joinedWorkers || 0), 0),
    totalSelectedWorkers: roles.reduce((s, r) => s + Number(r.selectedWorkers || 0), 0),
    totalStandbyWorkers: roles.reduce((s, r) => s + Number(r.standbyWorkers || 0), 0),
    totalConfirmedWorkers: roles.reduce((s, r) => s + Number(r.confirmedWorkers || 0), 0),
    totalLockedWorkers: roles.reduce((s, r) => s + Number(r.lockedWorkers || 0), 0),
    totalReplacedWorkers: roles.reduce((s, r) => s + Number(r.replacedWorkers || 0), 0),
    totalNoShowWorkers: roles.reduce((s, r) => s + Number(r.noShowWorkers || 0), 0),
    totalCompletedWorkers: roles.reduce((s, r) => s + Number(r.completedWorkers || 0), 0),
  };
}

async function busyWorkerIds(executionJobId) {
  const assignments = await ExecutionJobAssignment.find({
    executionJobId: { $ne: executionJobId },
    status: { $in: activeAssignmentStates },
    workers: { $elemMatch: { status: { $in: activeWorkerStates } } },
  }).select("workers.workerId workers.status").lean();
  return new Set(assignments.flatMap((a) => (a.workers || []).filter((w) => activeWorkerStates.includes(w.status)).map((w) => String(w.workerId))));
}

function availabilityAllowsOffer(availability, isBusy) {
  if (isBusy) return false;
  if (!availability) return true;

  const status = normalizeKey(availability.currentStatus || "AVAILABLE");
  if (["ON_LEAVE", "BLOCKED", "INACTIVE"].includes(status)) return false;

  // Real linked work is a hard blocker. A stale BOOKED status or stale counter without
  // a linked task/work order must not permanently remove a worker from matching.
  if (availability.currentWorkOrderId || availability.currentWorkerTaskId) return false;
  return true;
}

function workerMeetsMinimumSkill(worker, role) {
  const required = normalizeSkillLevel(role?.skillLevel || role?.minimumSkillLevel || "SKILLED");
  const actual = normalizeSkillLevel(worker?.skillCategory || worker?.skillLevel || "UNKNOWN");
  return Number(skillRank[actual] || 0) >= Number(skillRank[required] || 0);
}

function capabilityMatches({ capability, job, role }) {
  if (!capability?.active || !capability?.verified || capability.reviewStatus !== "VERIFIED") return false;
  if (String(capability.categoryId || "") !== String(job.categoryId || "")) return false;
  if (!(capability.workTypeIds || []).some((id) => String(id) === String(job.workTypeId))) return false;
  if (!acceptedRoleKeys(role.roleKey).includes(normalizeKey(capability.roleKey))) return false;
  return skillRank[normalizeSkillLevel(capability.skillLevel)] >= skillRank[normalizeSkillLevel(role.skillLevel)];
}

function scoreCandidate({ worker, capability, availability, job }) {
  let score = 70;
  const reasons = ["EXACT_CATEGORY", "EXACT_WORK_TYPE", "EXACT_ROLE", "VERIFIED_CAPABILITY"];
  const requiredSkill = normalizeSkillLevel(job?.minimumSkillLevel || "UNKNOWN");
  const workerSkill = normalizeSkillLevel(capability?.skillLevel);
  score += Math.max(0, Math.min(10, (skillRank[workerSkill] - skillRank[requiredSkill]) * 2));
  if (Number(capability?.experienceYears || 0) >= 3) { score += 5; reasons.push("EXPERIENCED"); }
  if (worker?.warkrTrust?.level && ["VERIFIED", "TRUSTED", "ELITE"].includes(String(worker.warkrTrust.level).toUpperCase())) { score += 5; reasons.push("TRUSTED_WORKER"); }
  if (!availability || availability.currentStatus === "AVAILABLE") { score += 5; reasons.push("AVAILABLE"); }
  if (!worker.lastAssignedAt || new Date(worker.lastAssignedAt).getTime() < Date.now() - 7 * 86400000) { score += 5; reasons.push("IDLE_PRIORITY"); }
  return { score: Math.min(100, score), reasons };
}

async function exactCandidates(job, role, limit) {
  const requiredSkill = normalizeSkillLevel(role.skillLevel);
  const workers = await VendorUser.find({
    isActive: true,
    approvalStatus: "APPROVED",
    isRestricted: { $ne: true },
    workCapabilities: {
      $elemMatch: {
        categoryId: job.categoryId,
        workTypeIds: job.workTypeId,
        verified: true,
        active: true,
        reviewStatus: "VERIFIED",
      },
    },
  }).lean();
  const availabilityRows = await WorkerAvailability.find({ workerId: { $in: workers.map((w) => w._id) } }).lean();
  const availabilityMap = new Map(availabilityRows.map((row) => [String(row.workerId), row]));
  const busy = await busyWorkerIds(job._id);

  return workers
    .map((worker) => {
      const capability = (worker.workCapabilities || []).find((cap) => capabilityMatches({ capability: cap, job, role }));
      const availability = availabilityMap.get(String(worker._id));
      if (!capability) return null;
      if (!availabilityAllowsOffer(availability, busy.has(String(worker._id)))) return null;
      const ranked = scoreCandidate({ worker, capability, availability, job: { minimumSkillLevel: requiredSkill } });
      return { worker, capability, availability, ...ranked, matchMode: "EXACT_CAPABILITY" };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || new Date(a.worker.lastAssignedAt || 0) - new Date(b.worker.lastAssignedAt || 0))
    .slice(0, limit);
}

async function legacyFallbackCandidates(job, role, limit, excludedIds) {
  if (limit <= 0) return [];

  // The feature flag controls whether legacy fields may be used. Do not additionally
  // exclude migrated workers here: a worker may have capabilities for another WorkType
  // while still needing a controlled legacy match during migration.
  const workers = await VendorUser.find({
    _id: { $nin: [...excludedIds] },
    isActive: true,
    approvalStatus: "APPROVED",
    isRestricted: { $ne: true },
  }).sort({ lastAssignedAt: 1, createdAt: -1 }).lean();

  const availabilityRows = await WorkerAvailability.find({ workerId: { $in: workers.map((w) => w._id) } }).lean();
  const availabilityMap = new Map(availabilityRows.map((row) => [String(row.workerId), row]));
  const busy = await busyWorkerIds(job._id);

  return workers
    .filter((worker) => workerMatchesRole(worker, role))
    // Offer to the full experience spectrum inside the correct role/trade.
    // Skill level influences rank, not basic offer eligibility.
    .filter((worker) => availabilityAllowsOffer(
      availabilityMap.get(String(worker._id)),
      busy.has(String(worker._id))
    ))
    .slice(0, limit)
    .map((worker, index) => ({
      worker,
      capability: null,
      availability: availabilityMap.get(String(worker._id)),
      score: Math.max(35, 50 - index),
      reasons: ["STRICT_LEGACY_TRADE_ROLE_MATCH", "AVAILABLE"],
      matchMode: "LEGACY_FALLBACK",
    }));
}

async function selectCandidates(job, role, limit, reservedWorkerIds = new Set()) {
  if (limit <= 0) return [];
  const exact = (await exactCandidates(job, role, limit + reservedWorkerIds.size))
    .filter((candidate) => !reservedWorkerIds.has(String(candidate.worker._id)))
    .slice(0, limit);
  if (exact.length >= limit || process.env.EXECUTION_JOB_ALLOW_LEGACY_MATCHING === "false") return exact;

  const excluded = new Set([
    ...reservedWorkerIds,
    ...exact.map((candidate) => String(candidate.worker._id)),
  ]);
  const fallback = await legacyFallbackCandidates(job, role, limit - exact.length, excluded);
  return [...exact, ...fallback];
}

export async function publishExecutionJobToWorkerPool({ jobId, actor, expiresAt = null }) {
  const job = await ExecutionJob.findById(jobId);
  if (!job) throw Object.assign(new Error("JOB_NOT_FOUND"), { code: "JOB_NOT_FOUND" });
  assertPrePoolReadinessComplete(job);
  if (job.assignmentMode !== "AUTOMATIC") throw Object.assign(new Error("JOB_NOT_AUTOMATIC"), { code: "JOB_NOT_AUTOMATIC" });
  if (!job.categoryId || !job.workTypeId) throw Object.assign(new Error("JOB_CATALOG_LINK_REQUIRED"), { code: "JOB_CATALOG_LINK_REQUIRED" });
  if (!job.teamRequirements?.length) throw Object.assign(new Error("JOB_TEAM_REQUIREMENTS_REQUIRED"), { code: "JOB_TEAM_REQUIREMENTS_REQUIRED" });
  if (!["PUBLISHED", "READY_FOR_WORKER_MATCHING", "MATCHING_WORKERS", "PARTIALLY_ASSIGNED"].includes(job.status)) throw Object.assign(new Error("JOB_NOT_POOL_PUBLISHABLE"), { code: "JOB_NOT_POOL_PUBLISHABLE" });

  const assignment = await ExecutionJobAssignment.findOne({ executionJobId: job._id });
  if (!assignment) throw Object.assign(new Error("JOB_ASSIGNMENT_NOT_FOUND"), { code: "JOB_ASSIGNMENT_NOT_FOUND" });

  let pool = await WorkerPool.findOne({ executionJobId: job._id });
  if (!pool) {
    const roles = buildRoles(job);
    pool = await WorkerPool.create({
      sourceType: "EXECUTION_JOB", executionJobId: job._id,
      categoryId: job.categoryId, workTypeId: job.workTypeId,
      categorySnapshot: job.categorySnapshot, workTypeSnapshot: job.workTypeSnapshot,
      categoryKey: normalizeKey(job.categorySnapshot?.slug || job.category?.key || job.category?.name),
      workTypeKey: normalizeKey(job.workTypeSnapshot?.slug || job.workType?.key || job.workType?.name),
      workTitle: job.title, executionDateKey: dateKey(job.target?.startAt),
      cityKey: normalizeKey(job.siteSnapshot?.city || "PUNE"), stationKey: normalizeKey(job.siteSnapshot?.stationKey || ""),
      siteSnapshot: { area: job.workLocation?.locationLabel || job.geoLocation?.formattedAddress || "", city: job.siteSnapshot?.city || "", address: job.geoLocation?.formattedAddress || "", latitude: job.geoLocation?.latitude ?? null, longitude: job.geoLocation?.longitude ?? null },
      attendanceLocationId: job.attendanceSetup?.attendanceLocationId || null,
      attendanceLocationSnapshot: {
        name: job.siteSnapshot?.name || job.title || "Execution Job Site",
        address: job.geoLocation?.formattedAddress || job.siteSnapshot?.address || job.workLocation?.locationLabel || "",
        latitude: job.geoLocation?.latitude ?? null,
        longitude: job.geoLocation?.longitude ?? null,
        radiusM: job.attendanceSetup?.radiusM || job.geoLocation?.radiusMeters || 150,
      },
      workWindow: { startAt: job.target?.startAt || null, endAt: job.target?.deadlineAt || null, reportAt: job.target?.startAt || null, crewLockAt: job.target?.startAt || null },
      offerStrategy: { mode: "SMART_CONTROLLED", offerMultiplier: 2, offerBuffer: 2, offerExpiryMinutes: 60, maxWaveNo: 5, allowStandby: true },
      roles, summary: summarize(roles), status: "OPEN", createdReason: "EXECUTION_JOB_PUBLISHED", openedAt: new Date(), isActive: true,
    });
  }

  job.workerMatching.status = "MATCHING";
  job.workerMatching.poolId = pool._id;
  job.workerMatching.poolCreatedAt = job.workerMatching.poolCreatedAt || new Date();
  job.workerMatching.triggerSource = job.workerMatching.triggerSource || "SITE_READINESS_READY";
  job.workerMatching.lastAttemptAt = new Date();
  job.workerMatching.lastError = "";

  const defaultExpiry = expiresAt ? new Date(expiresAt) : new Date(Date.now() + Number(pool.offerStrategy?.offerExpiryMinutes || 60) * 60000);
  const createdOffers = [];
  const matchingSummary = [];
  const reservedWorkerIds = new Set([
    ...(await WorkerPoolOffer.find({ poolId: pool._id, status: { $in: activeOfferStates }, isActive: true }).distinct("workerId")).map(String),
    ...(assignment.workers || []).filter((worker) => activeWorkerStates.includes(worker.status)).map((worker) => String(worker.workerId)),
  ]);

  for (const role of pool.roles) {
    const existingActive = await WorkerPoolOffer.countDocuments({ poolId: pool._id, roleId: role._id, status: { $in: activeOfferStates }, isActive: true });
    const desiredOffers = Math.max(role.requiredWorkers, Math.ceil(role.requiredWorkers * Number(pool.offerStrategy?.offerMultiplier || 2)) + Number(pool.offerStrategy?.offerBuffer || 0));
    const candidates = await selectCandidates(job, role, Math.max(0, desiredOffers - existingActive), reservedWorkerIds);
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      const worker = candidate.worker;
      const offer = await WorkerPoolOffer.findOneAndUpdate(
        { poolId: pool._id, workerId: worker._id, roleId: role._id },
        {
          $setOnInsert: {
            sourceType: "EXECUTION_JOB", executionJobId: job._id, poolId: pool._id, workerId: worker._id,
            roleId: role._id, tradeKey: role.tradeKey, roleKey: role.roleKey, roleName: role.roleName,
            waveNo: Math.max(1, Number(role.waveNo || 0) + 1), offerLayer: candidate.matchMode === "EXACT_CAPABILITY" ? "BEST_MATCH" : "NEW_WORKER_TRIAL",
            rank: index + 1, rankScore: candidate.score,
            scoreSnapshot: { finalScore: candidate.score, skillScore: candidate.matchMode === "EXACT_CAPABILITY" ? 100 : 45, availabilityScore: 100, reliabilityScore: Number(worker.warkrTrust?.score || 0), workerLevelScore: skillRank[normalizeSkillLevel(candidate.capability?.skillLevel || worker.skillCategory || worker.skillLevel)] * 20 },
            matchReasons: candidate.reasons,
            workerSnapshot: { name: worker.fullName || worker.profile?.fullName || worker.username || "Worker", mobile: worker.mobile || "", skillBand: normalizeSkillLevel(candidate.capability?.skillLevel || worker.skillCategory), skillConfidence: candidate.matchMode === "EXACT_CAPABILITY" ? "HIGH" : "LOW", warkrTrustLevel: String(worker.warkrTrust?.level || "UNKNOWN").toUpperCase(), claimedExperienceYears: Number(candidate.capability?.experienceYears || worker.externalExperience?.claimedExperienceYears || 0) },
            status: "OFFERED", offeredAt: new Date(), expiresAt: defaultExpiry, isActive: true,
          }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      reservedWorkerIds.add(String(worker._id));
      if (offer.status === "OFFERED" && offer.createdAt?.getTime() === offer.updatedAt?.getTime()) createdOffers.push(offer);
      sendVendorNotification({ vendorId: worker._id, type: "EXECUTION_JOB_OFFERED", title: "New work available", body: `${job.title} is available for your role.`, data: { executionJobId: String(job._id), poolId: String(pool._id), offerId: String(offer._id), sourceType: "EXECUTION_JOB" }, dateKey: getISTDateKey(), cooldownMinutes: 1, maxPerDay: 20 }).catch(() => { });
    }
    role.offeredWorkers = await WorkerPoolOffer.countDocuments({ poolId: pool._id, roleId: role._id, status: { $in: activeOfferStates }, isActive: true });
    role.waveNo = Math.max(1, Number(role.waveNo || 0) + (candidates.length ? 1 : 0));
    role.status = role.offeredWorkers >= role.requiredWorkers ? "FULL" : role.offeredWorkers > 0 ? "PARTIAL" : "OPEN";
    matchingSummary.push({ roleKey: role.roleKey, required: role.requiredWorkers, offered: role.offeredWorkers, exactMatches: candidates.filter((c) => c.matchMode === "EXACT_CAPABILITY").length, legacyFallbacks: candidates.filter((c) => c.matchMode === "LEGACY_FALLBACK").length });
  }
  pool.summary = summarize(pool.roles);
  pool.status = pool.summary.totalOfferedWorkers >= pool.summary.totalRequiredWorkers
    ? "FULL"
    : pool.summary.totalOfferedWorkers > 0
      ? "PARTIAL"
      : "OPEN";
  await pool.save();

  // The first matching pass is deliberately strict. Immediately run the
  // guarantee/recovery engine to fill any remaining role shortage from all
  // eligible vendor workers. This is idempotent and preserves one offer per
  // worker per pool.
  const offerGuarantee = await ensureWorkerPoolOffers({
    poolId: pool._id,
    source: "EXECUTION_JOB_READINESS",
    forceFinalWave: true,
  });

  pool = await WorkerPool.findById(pool._id);

  const finalMatchingSummary = await Promise.all((pool.roles || []).map(async (role) => {
    const offered = await WorkerPoolOffer.countDocuments({
      poolId: pool._id,
      roleId: role._id,
      status: { $in: activeOfferStates },
      isActive: true,
    });
    return {
      roleKey: role.roleKey,
      required: Number(role.requiredWorkers || 0),
      offered,
      shortage: Math.max(0, Number(role.requiredWorkers || 0) - offered),
    };
  }));

  const finalActiveOfferCount = await WorkerPoolOffer.countDocuments({
    poolId: pool._id,
    status: { $in: activeOfferStates },
    isActive: true,
  });
  const requiredOfferCount = Number(pool.summary?.totalRequiredWorkers || 0);
  const remainingOfferShortage = Math.max(0, requiredOfferCount - finalActiveOfferCount);

  assignment.assignmentMode = "AUTOMATIC"; assignment.workerPoolId = pool._id; assignment.assignmentDeadlineAt = defaultExpiry; assignment.status = "MATCHING"; assignment.updatedBy = actor.id; await assignment.save();
  job.status = "MATCHING_WORKERS";
  job.statusReason = remainingOfferShortage === 0
    ? "REQUIRED_WORKER_OFFERS_CREATED"
    : finalActiveOfferCount > 0
      ? "WORKER_OFFER_SHORTAGE"
      : "NO_ELIGIBLE_WORKERS_FOUND";
  job.updatedBy = actor.id;
  await job.save();

  const totalCreatedOffers = createdOffers.length + Number(offerGuarantee?.createdOfferCount || 0);


  const offerEvents = await WorkerPoolOffer.find({
    poolId: pool._id,
    status: { $in: ["OFFERED", "VIEWED"] },
    isActive: true,
    expiresAt: { $gt: new Date() },
  }).lean();

  const appEventDelivery = await publishWorkerPoolOfferBatch({
    offers: offerEvents,
    pool,
    job,
  }).catch((error) => ({
    attempted: offerEvents.length,
    published: 0,
    failed: offerEvents.length,
    error: error?.message || "WORKER_APP_EVENT_PUBLISH_FAILED",
  }));

  await ExecutionJobAuditLog.create({ executionJobId: job._id, action: "EXECUTION_JOB_PUBLISHED_TO_WORKER_POOL", actorType: actor.type || "ADMIN", actorId: actor.id, actorName: actor.name || "", actorRole: actor.role || "", after: { poolId: pool._id, offersCreated: totalCreatedOffers, activeOfferCount: finalActiveOfferCount, requiredOfferCount, remainingOfferShortage, assignmentDeadlineAt: defaultExpiry, matchingSummary: finalMatchingSummary, offerGuarantee, appEventDelivery } });
  emitExecutionJobAssignmentUpdated({ jobId: job._id, event: "executionJob:offers-updated", data: { status: job.status, offersCreated: totalCreatedOffers, activeOfferCount: finalActiveOfferCount, requiredOfferCount, remainingOfferShortage, matchingSummary: finalMatchingSummary } });
  return { job, assignment, pool, offersCreated: totalCreatedOffers, activeOfferCount: finalActiveOfferCount, requiredOfferCount, remainingOfferShortage, matchingSummary: finalMatchingSummary, offerGuarantee, appEventDelivery };
}

export async function acceptExecutionJobPoolOffer({ offerId, workerId }) {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const offer = await WorkerPoolOffer.findOne({ _id: offerId, workerId, sourceType: "EXECUTION_JOB", isActive: true }).session(session);
      if (!offer) throw Object.assign(new Error("OFFER_NOT_FOUND"), { statusCode: 404 });
      if (offer.expiresAt && offer.expiresAt <= new Date()) throw Object.assign(new Error("OFFER_EXPIRED"), { statusCode: 409 });
      const pool = await WorkerPool.findById(offer.poolId).session(session);
      const job = await ExecutionJob.findById(offer.executionJobId).session(session);
      const assignment = await ExecutionJobAssignment.findOne({ executionJobId: offer.executionJobId }).session(session);
      if (!pool || !job || !assignment) throw Object.assign(new Error("POOL_CONTEXT_NOT_FOUND"), { statusCode: 404 });
      const role = pool.roles.id(offer.roleId) || pool.roles.find((r) => r.roleKey === offer.roleKey);
      if (!role) throw Object.assign(new Error("POOL_ROLE_NOT_FOUND"), { statusCode: 409 });

      const bindings = await resolveExecutionJobAcceptanceBindings({ job, pool, session });
      assignment.attendanceBinding = {
        status: "READY",
        attendanceLocationId: bindings.attendanceLocationId,
        snapshot: bindings.attendanceLocationSnapshot,
        linkedAt: assignment.attendanceBinding?.linkedAt || bindings.linkedAt,
        lastError: "",
        version: bindings.bindingVersion,
      };

      const existingWorker = (assignment.workers || []).find((w) => String(w.workerId) === String(workerId) && activeWorkerStates.includes(w.status));
      if (existingWorker) {
        if (!existingWorker.acceptanceContext?.attendanceLocationId) {
          existingWorker.acceptanceContext = {
            ...(existingWorker.acceptanceContext?.toObject?.() || existingWorker.acceptanceContext || {}),
            offerId: offer._id,
            poolId: pool._id,
            attendanceLocationId: bindings.attendanceLocationId,
            attendanceLocationSnapshot: bindings.attendanceLocationSnapshot,
            shiftSnapshot: bindings.shiftSnapshot,
            acceptedAt: existingWorker.acceptedAt || offer.acceptedAt || new Date(),
            version: 1,
          };
        }
        offer.status = "ACCEPTED";
        offer.acceptedAt = offer.acceptedAt || new Date();
        await assignment.save({ session });
        await offer.save({ session });
        result = {
          alreadyAccepted: true,
          status: existingWorker.status,
          assignmentStatus: assignment.status,
          executionJobId: job._id,
          attendanceLocationId: bindings.attendanceLocationId,
        };
        return;
      }
      const selectedCount = (assignment.workers || []).filter((w) => normalizeKey(w.roleKey) === normalizeKey(role.roleKey) && activeWorkerStates.includes(w.status)).length;
      if (selectedCount >= Number(role.requiredWorkers || 0)) throw Object.assign(new Error("ROLE_ALREADY_FILLED"), { statusCode: 409 });
      const worker = await VendorUser.findById(workerId).session(session).lean();
      const exactCapability = (worker?.workCapabilities || []).some((cap) => capabilityMatches({ capability: cap, job, role }));
      const roleRequirement = (job.teamRequirements || []).find((item) => normalizeKey(item.roleKey) === normalizeKey(role.roleKey)) || role;
      const strictLegacyMatch = process.env.EXECUTION_JOB_ALLOW_LEGACY_MATCHING !== "false"
        && workerMatchesRole(worker, roleRequirement);
      if (!exactCapability && !strictLegacyMatch) {
        throw Object.assign(new Error("WORKER_CAPABILITY_MISMATCH"), { statusCode: 409, code: "WORKER_CAPABILITY_MISMATCH" });
      }
      const acceptedAt = new Date();
      const paymentSnapshot = buildWorkerPaymentSnapshot({ job, roleRequirement, worker });
      const snapshot = {
        ...paymentSnapshot,
        status: "ACCEPTED",
        acceptedAt,
      };
      assignment.workers.push(snapshot);

      const participation = await WorkerPoolParticipation.findOneAndUpdate(
        { poolId: pool._id, workerId, roleId: role._id },
        {
          $setOnInsert: {
            sourceType: "EXECUTION_JOB",
            executionJobId: job._id,
            workOrderId: null,
            poolId: pool._id,
            workerId,
            roleId: role._id,
            tradeKey: role.tradeKey,
            roleKey: role.roleKey,
            roleName: role.roleName,
            skillLevel: role.skillLevel || "UNKNOWN",
            workerSnapshot: offer.workerSnapshot || {},
            selectionLayer: offer.offerLayer || "BEST_MATCH",
            scoreSnapshot: offer.scoreSnapshot || {},
            matchScore: Number(offer.rankScore || offer.scoreSnapshot?.finalScore || 0),
            joinedAt: new Date(),
          },
          $set: {
            offerId: offer._id,
            status: "SELECTED",
            selectedAt: acceptedAt,
            attendanceLocationId: bindings.attendanceLocationId,
            attendanceLocationSnapshot: bindings.attendanceLocationSnapshot,
            paymentSnapshot,
            shiftSnapshot: bindings.shiftSnapshot,
            acceptanceSnapshotVersion: 1,
            isActive: true,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true, session }
      );
      const acceptedWorker = assignment.workers[assignment.workers.length - 1];
      const acceptanceSnapshot = buildWorkerAcceptanceSnapshot({
        offer,
        job,
        pool,
        participationId: participation._id,
        paymentSnapshot,
        bindings,
      });
      acceptedWorker.acceptanceContext = {
        offerId: acceptanceSnapshot.offerId,
        poolId: acceptanceSnapshot.poolId,
        participationId: acceptanceSnapshot.participationId,
        attendanceLocationId: acceptanceSnapshot.attendanceLocationId,
        attendanceLocationSnapshot: acceptanceSnapshot.attendanceLocationSnapshot,
        shiftSnapshot: acceptanceSnapshot.shiftSnapshot,
        acceptedAt,
        version: acceptanceSnapshot.version,
      };

      await upsertJobAttendanceWindow({
        workerId,
        job,
        assignment,
        acceptanceContext: acceptedWorker.acceptanceContext,
        session,
      });

      const requiredTotal = (job.teamRequirements || []).reduce((s, r) => s + Number(r.requiredCount || 0), 0);
      const complete = assignment.workers.filter((w) => activeWorkerStates.includes(w.status)).length >= requiredTotal;
      assignment.status = complete ? "TEAM_ASSIGNED" : "PARTIALLY_ASSIGNED";
      await assignment.save({ session });
      role.acceptedWorkers = Number(role.acceptedWorkers || 0) + 1; role.selectedWorkers = Number(role.selectedWorkers || 0) + 1; role.availableSpots = Math.max(0, Number(role.requiredWorkers || 0) - Number(role.selectedWorkers || 0)); role.status = role.availableSpots === 0 ? "FULL" : "PARTIAL";
      pool.summary = summarize(pool.roles); pool.status = complete ? "FULL" : "PARTIAL"; if (complete) pool.filledAt = new Date(); await pool.save({ session });
      offer.status = "ACCEPTED";
      offer.acceptedAt = acceptedAt;
      offer.acceptanceSnapshot = acceptanceSnapshot;
      offer.isActive = true;
      await offer.save({ session });
      await WorkerAvailability.findOneAndUpdate(
        { workerId },
        {
          $inc: { activeAssignmentCount: 1 },
          $set: {
            currentStatus: "BOOKED",
            currentExecutionJobId: job._id,
            currentAttendanceLocationId: bindings.attendanceLocationId,
            lastStatusChangedAt: acceptedAt,
            isActive: true,
          },
          $setOnInsert: { maxActiveAssignments: 1 },
        },
        { upsert: true, new: true, session }
      );
      const readinessReleased = ["READY", "RELEASED", "READY_TO_START"].includes(
        String(job.readiness?.status || "").toUpperCase()
      );
      job.status = readinessReleased
        ? "READY_TO_START"
        : complete
          ? "TEAM_ASSIGNED"
          : "PARTIALLY_ASSIGNED";
      job.statusReason = readinessReleased
        ? complete
          ? "SITE_READY_AND_REQUIRED_TEAM_ACCEPTED"
          : "SITE_READY_WORKER_ACCEPTED_CREW_FILLING_CONTINUES"
        : complete
          ? "REQUIRED_TEAM_ACCEPTED"
          : "WAITING_FOR_REMAINING_WORKERS";
      await job.save({ session });
      if (complete) await WorkerPoolOffer.updateMany({ poolId: pool._id, status: { $in: ["OFFERED", "VIEWED"] }, _id: { $ne: offer._id } }, { $set: { status: "CANCELLED", cancelledAt: new Date(), isActive: false } }, { session });
      await ExecutionJobAuditLog.create([{
        executionJobId: job._id,
        action: "WORKER_ACCEPTED_POOL_OFFER",
        actorType: "WORKER",
        actorId: workerId,
        after: {
          offerId: offer._id,
          roleKey: role.roleKey,
          assignmentStatus: assignment.status,
          exactCapability,
          participationId: participation._id,
          attendanceLocationId: bindings.attendanceLocationId,
          paymentType: paymentSnapshot.paymentType,
          referenceDailyRate: paymentSnapshot.referenceDailyRate,
          agreedTargetAmount: paymentSnapshot.agreedTargetAmount,
          hajariRate: paymentSnapshot.hajariRate,
          paymentCalculationVersion: paymentSnapshot.paymentCalculationVersion,
        },
      }], { session });
      result = {
        alreadyAccepted: false,
        status: "ACCEPTED",
        assignmentStatus: assignment.status,
        executionJobId: job._id,
        participationId: participation._id,
        attendanceLocationId: bindings.attendanceLocationId,
        paymentSnapshot,
        shiftSnapshot: bindings.shiftSnapshot,
      };
    });
  } finally { await session.endSession(); }
  if (result?.assignmentStatus === "TEAM_ASSIGNED" && result?.executionJobId) {
    const supervisor = await ensureExecutionJobSupervisorAssigned({
      executionJobId: result.executionJobId,
      source: "AUTO_TEAM_COMPLETE",
    }).catch((error) => ({ assigned: false, reason: error?.message || "SUPERVISOR_ASSIGNMENT_FAILED" }));
    result.supervisorAssignment = supervisor;
  }
  if (result?.executionJobId) emitExecutionJobAssignmentUpdated({ jobId: result.executionJobId, workerId, event: "executionJob:offer-accepted", data: { assignmentStatus: result.assignmentStatus } });
  return { message: result?.alreadyAccepted ? "Offer already accepted" : "Job accepted successfully", ...result };
}

export async function declineExecutionJobPoolOffer({ offerId, workerId, reasonCode = "OTHER", reason = "" }) {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const offer = await WorkerPoolOffer.findOne({ _id: offerId, workerId, sourceType: "EXECUTION_JOB", isActive: true }).session(session);
      if (!offer) throw Object.assign(new Error("OFFER_NOT_FOUND"), { statusCode: 404 });
      if (offer.status === "ACCEPTED") throw Object.assign(new Error("ACCEPTED_OFFER_CANNOT_BE_DECLINED"), { statusCode: 409 });
      if (["DECLINED", "EXPIRED", "CANCELLED"].includes(offer.status)) {
        result = { alreadyDeclined: true, status: offer.status, executionJobId: offer.executionJobId };
        return;
      }
      offer.status = "DECLINED";
      offer.declinedAt = new Date();
      offer.declineReasonCode = normalizeKey(reasonCode || "OTHER");
      offer.declineReason = String(reason || "").trim().slice(0, 500);
      offer.isActive = false;
      await offer.save({ session });

      const pool = await WorkerPool.findById(offer.poolId).session(session);
      if (pool) {
        const role = pool.roles.id(offer.roleId) || pool.roles.find((r) => normalizeKey(r.roleKey) === normalizeKey(offer.roleKey));
        if (role) {
          role.offeredWorkers = await WorkerPoolOffer.countDocuments({ poolId: pool._id, roleId: role._id, status: { $in: ["OFFERED", "VIEWED", "ACCEPTED"] }, isActive: true }).session(session);
          role.availableSpots = Math.max(0, Number(role.requiredWorkers || 0) - Number(role.acceptedWorkers || 0));
          role.status = role.availableSpots > 0 ? (Number(role.acceptedWorkers || 0) > 0 ? "PARTIAL" : "OPEN") : "FULL";
        }
        pool.summary = summarize(pool.roles);
        await pool.save({ session });
      }

      await ExecutionJobAuditLog.create([{ executionJobId: offer.executionJobId, action: "WORKER_DECLINED_POOL_OFFER", actorType: "WORKER", actorId: workerId, after: { offerId: offer._id, roleKey: offer.roleKey, reasonCode: offer.declineReasonCode, reason: offer.declineReason } }], { session });
      result = { alreadyDeclined: false, status: "DECLINED", executionJobId: offer.executionJobId, poolId: offer.poolId, roleKey: offer.roleKey };
    });
  } finally {
    await session.endSession();
  }

  // Outside transaction: safely create the next ranked offer for the remaining role vacancy.
  if (!result?.alreadyDeclined && result?.executionJobId) {
    const refill = await publishExecutionJobToWorkerPool({
      jobId: result.executionJobId,
      actor: { type: "SYSTEM", id: new mongoose.Types.ObjectId("000000000000000000000001"), name: "Worker Pool Replacement", role: "system" },
    }).catch(() => null);
    await WorkerPoolOffer.updateOne({ _id: offerId }, { $set: { replacementWaveTriggeredAt: new Date() } }).catch(() => { });
    result.replacementOffersCreated = Number(refill?.offersCreated || 0);
  }

  if (result?.executionJobId) emitExecutionJobAssignmentUpdated({ jobId: result.executionJobId, workerId, event: "executionJob:offer-declined", data: { roleKey: result.roleKey, replacementOffersCreated: result.replacementOffersCreated || 0 } });
  return { message: result?.alreadyDeclined ? "Offer already closed" : "Offer declined. Another matching worker will be invited.", ...result };
}

export async function getExecutionJobPoolStatus(jobId) {
  const [job, assignment, pool] = await Promise.all([ExecutionJob.findById(jobId).lean(), ExecutionJobAssignment.findOne({ executionJobId: jobId }).lean(), WorkerPool.findOne({ executionJobId: jobId }).lean()]);
  if (!job) return null;
  return { job, assignment, pool };
}

export async function expireExecutionJobPoolOffers({ jobId, actor }) {
  const pool = await WorkerPool.findOne({ executionJobId: jobId });
  if (!pool) throw Object.assign(new Error("WORKER_POOL_NOT_FOUND"), { code: "WORKER_POOL_NOT_FOUND" });
  const now = new Date();
  const expired = await WorkerPoolOffer.updateMany({ poolId: pool._id, status: { $in: ["OFFERED", "VIEWED"] }, isActive: true }, { $set: { status: "EXPIRED", expiredAt: now, isActive: false } });
  pool.isActive = false; pool.status = "CANCELLED"; pool.cancelledAt = now; await pool.save();
  await ExecutionJobAuditLog.create({ executionJobId: jobId, action: "EXECUTION_JOB_POOL_EXPIRED", actorType: actor.type || "ADMIN", actorId: actor.id, metadata: { expiredOffers: expired.modifiedCount || 0 } });
  return { pool, expiredOffers: expired.modifiedCount || 0 };
}
