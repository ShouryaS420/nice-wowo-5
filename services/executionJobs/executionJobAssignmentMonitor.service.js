import mongoose from "mongoose";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import VendorUser from "../../models/VendorUsers.js";
import { publishExecutionJobToWorkerPool } from "./executionJobPool.service.js";

const OPEN_OFFER_STATES = ["OFFERED", "VIEWED"];
const ACTIVE_WORKER_STATES = ["ASSIGNED", "ACCEPTED"];

function normalizeKey(value = "") {
  return String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
}

function roleSummary(role, offers, assignmentWorkers) {
  const roleOffers = offers.filter((offer) => normalizeKey(offer.roleKey) === normalizeKey(role.roleKey));
  const acceptedWorkers = assignmentWorkers.filter(
    (worker) => normalizeKey(worker.roleKey) === normalizeKey(role.roleKey) && ACTIVE_WORKER_STATES.includes(worker.status)
  );
  const count = (status) => roleOffers.filter((offer) => offer.status === status).length;
  return {
    roleId: role._id,
    roleKey: role.roleKey,
    roleName: role.roleName,
    required: Number(role.requiredWorkers || 0),
    offered: count("OFFERED"),
    viewed: count("VIEWED"),
    accepted: acceptedWorkers.length,
    declined: count("DECLINED"),
    expired: count("EXPIRED"),
    cancelled: count("CANCELLED"),
    remaining: Math.max(0, Number(role.requiredWorkers || 0) - acceptedWorkers.length),
    waveNo: Number(role.waveNo || 0),
    status: role.status,
  };
}

export async function getExecutionJobAssignmentMonitor(jobId) {
  if (!mongoose.isValidObjectId(jobId)) return null;
  const [job, assignment, pool] = await Promise.all([
    ExecutionJob.findById(jobId).lean(),
    ExecutionJobAssignment.findOne({ executionJobId: jobId }).lean(),
    WorkerPool.findOne({ executionJobId: jobId }).lean(),
  ]);
  if (!job) return null;
  const offers = pool
    ? await WorkerPoolOffer.find({ poolId: pool._id }).sort({ roleKey: 1, waveNo: 1, rankScore: -1, createdAt: -1 }).lean()
    : [];
  const workerIds = [...new Set(offers.map((offer) => String(offer.workerId)).filter(Boolean))];
  const workers = workerIds.length
    ? await VendorUser.find({ _id: { $in: workerIds } }).select("name fullName mobile phone profileImage workCapabilities approvalStatus").lean()
    : [];
  const workerMap = new Map(workers.map((worker) => [String(worker._id), worker]));
  const assignmentWorkers = assignment?.workers || [];
  const roles = (pool?.roles || []).map((role) => roleSummary(role, offers, assignmentWorkers));
  const now = Date.now();
  const offerRows = offers.map((offer) => {
    const worker = workerMap.get(String(offer.workerId));
    return {
      offerId: offer._id,
      workerId: offer.workerId,
      workerName: worker?.fullName || worker?.name || "Worker",
      mobile: worker?.mobile || worker?.phone || "",
      roleKey: offer.roleKey,
      roleName: offer.roleName,
      status: offer.status,
      waveNo: offer.waveNo,
      rank: offer.rank,
      rankScore: offer.rankScore,
      matchReasons: offer.matchReasons || [],
      offerLayer: offer.offerLayer,
      offeredAt: offer.offeredAt,
      viewedAt: offer.viewedAt,
      acceptedAt: offer.acceptedAt,
      declinedAt: offer.declinedAt,
      declineReasonCode: offer.declineReasonCode,
      declineReason: offer.declineReason,
      expiresAt: offer.expiresAt,
      isExpired: Boolean(offer.expiresAt && new Date(offer.expiresAt).getTime() <= now),
    };
  });
  const totalRequired = roles.reduce((sum, role) => sum + role.required, 0);
  const totalAccepted = roles.reduce((sum, role) => sum + role.accepted, 0);
  const totalRemaining = roles.reduce((sum, role) => sum + role.remaining, 0);
  return {
    job: {
      _id: job._id,
      jobCode: job.jobCode,
      title: job.title,
      status: job.status,
      statusReason: job.statusReason,
      categorySnapshot: job.categorySnapshot,
      workTypeSnapshot: job.workTypeSnapshot,
      target: job.target,
      geoLocation: job.geoLocation,
    },
    assignment: assignment || null,
    pool: pool || null,
    summary: {
      totalRequired,
      totalAccepted,
      totalRemaining,
      openOffers: offers.filter((offer) => OPEN_OFFER_STATES.includes(offer.status) && offer.isActive).length,
      declinedOffers: offers.filter((offer) => offer.status === "DECLINED").length,
      expiredOffers: offers.filter((offer) => offer.status === "EXPIRED" || (offer.expiresAt && new Date(offer.expiresAt).getTime() <= now)).length,
      teamComplete: totalRequired > 0 && totalRemaining === 0,
      needsAttention: totalRemaining > 0 && !offers.some((offer) => OPEN_OFFER_STATES.includes(offer.status) && offer.isActive),
    },
    roles,
    offers: offerRows,
  };
}

export async function retryExecutionJobMatching({ jobId, actor, expiresAt = null }) {
  return publishExecutionJobToWorkerPool({ jobId, actor, expiresAt });
}

export async function expireAndRefillExecutionJobOffers({ jobId, actor }) {
  const pool = await WorkerPool.findOne({ executionJobId: jobId });
  if (!pool) throw Object.assign(new Error("WORKER_POOL_NOT_FOUND"), { code: "WORKER_POOL_NOT_FOUND", statusCode: 404 });
  const now = new Date();
  const expired = await WorkerPoolOffer.updateMany(
    { poolId: pool._id, status: { $in: OPEN_OFFER_STATES }, isActive: true, expiresAt: { $lte: now } },
    { $set: { status: "EXPIRED", expiredAt: now, isActive: false } }
  );
  const refill = await publishExecutionJobToWorkerPool({ jobId, actor });
  return { expiredOffers: expired.modifiedCount || 0, refill };
}
