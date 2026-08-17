import mongoose from "mongoose";
import "dotenv/config";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";
import WorkerPoolParticipation from "../../models/intelligence/WorkerPoolParticipation.js";
import WorkerAvailability from "../../models/intelligence/WorkerAvailability.js";
import VendorUser from "../../models/VendorUsers.js";
import { workerMatchesRole } from "../../services/executionEngine/executionJobManualAssignment.service.js";
import { publishExecutionJobToWorkerPool } from "../../services/executionJobs/executionJobPool.service.js";

const normalizeKey = (value = "") => String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
const args = process.argv.slice(2);
const jobId = args.find((arg) => !arg.startsWith("--")) || args.find((arg) => arg.startsWith("--jobId="))?.split("=")[1];
const dryRun = args.includes("--dry-run");
if (!jobId || !mongoose.isValidObjectId(jobId)) {
  throw new Error("Usage: node scripts/migrations/repair-execution-job-worker-matches.mjs <jobId> [--dry-run]");
}

const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
if (!uri) throw new Error("MONGO_URI_OR_MONGODB_URI_REQUIRED");
await mongoose.connect(uri);

const job = await ExecutionJob.findById(jobId).lean();
if (!job) throw new Error("JOB_NOT_FOUND");
const pool = await WorkerPool.findOne({ executionJobId: job._id });
if (!pool) throw new Error("WORKER_POOL_NOT_FOUND");
const assignment = await ExecutionJobAssignment.findOne({ executionJobId: job._id });
if (!assignment) throw new Error("EXECUTION_JOB_ASSIGNMENT_NOT_FOUND");

const offers = await WorkerPoolOffer.find({ poolId: pool._id, sourceType: "EXECUTION_JOB" }).lean();
const workers = await VendorUser.find({ _id: { $in: offers.map((offer) => offer.workerId) } }).lean();
const workerMap = new Map(workers.map((worker) => [String(worker._id), worker]));
const roleMap = new Map(pool.roles.map((role) => [String(role._id), role]));
const invalidOffers = offers.filter((offer) => {
  const worker = workerMap.get(String(offer.workerId));
  const role = roleMap.get(String(offer.roleId)) || pool.roles.find((item) => normalizeKey(item.roleKey) === normalizeKey(offer.roleKey));
  return !worker || !role || !workerMatchesRole(worker, role);
});

console.log(JSON.stringify({
  jobId: String(job._id),
  jobCode: job.jobCode,
  poolId: String(pool._id),
  checkedOffers: offers.length,
  invalidOffers: invalidOffers.map((offer) => ({
    offerId: String(offer._id),
    workerId: String(offer.workerId),
    workerName: workerMap.get(String(offer.workerId))?.fullName || "",
    workerDepartment: workerMap.get(String(offer.workerId))?.department || "",
    roleKey: offer.roleKey,
    status: offer.status,
  })),
  dryRun,
}, null, 2));

if (dryRun || invalidOffers.length === 0) {
  await mongoose.disconnect();
  process.exit(0);
}

const invalidOfferIds = invalidOffers.map((offer) => offer._id);
const invalidAccepted = invalidOffers.filter((offer) => offer.status === "ACCEPTED");
const now = new Date();
const session = await mongoose.startSession();
try {
  await session.withTransaction(async () => {
    await WorkerPoolOffer.updateMany(
      { _id: { $in: invalidOfferIds } },
      {
        $set: {
          status: "CANCELLED",
          isActive: false,
          cancelledAt: now,
          declineReasonCode: "SYSTEM_ROLE_MISMATCH",
          declineReason: "Cancelled by strict trade and role repair",
        },
      },
      { session }
    );

    await WorkerPoolParticipation.updateMany(
      { offerId: { $in: invalidOfferIds } },
      { $set: { status: "CANCELLED", isActive: false } },
      { session }
    );

    for (const invalid of invalidAccepted) {
      const assignmentWorker = assignment.workers.find(
        (item) => String(item.workerId) === String(invalid.workerId) && normalizeKey(item.roleKey) === normalizeKey(invalid.roleKey) && ["ASSIGNED", "OFFERED", "ACCEPTED"].includes(item.status)
      );
      if (assignmentWorker) assignmentWorker.status = "REMOVED";

      const availability = await WorkerAvailability.findOne({ workerId: invalid.workerId }).session(session);
      if (availability) {
        availability.activeAssignmentCount = Math.max(0, Number(availability.activeAssignmentCount || 0) - 1);
        if (availability.activeAssignmentCount === 0) availability.currentStatus = "AVAILABLE";
        availability.lastStatusChangedAt = now;
        await availability.save({ session });
      }
    }

    for (const role of pool.roles) {
      const [offered, viewed, accepted, selected] = await Promise.all([
        WorkerPoolOffer.countDocuments({ poolId: pool._id, roleId: role._id, status: "OFFERED", isActive: true }).session(session),
        WorkerPoolOffer.countDocuments({ poolId: pool._id, roleId: role._id, status: "VIEWED", isActive: true }).session(session),
        WorkerPoolOffer.countDocuments({ poolId: pool._id, roleId: role._id, status: "ACCEPTED", isActive: true }).session(session),
        WorkerPoolParticipation.countDocuments({ poolId: pool._id, roleId: role._id, status: { $in: ["SELECTED", "CONFIRMED", "LOCKED", "CHECKED_IN", "WORKING"] }, isActive: true }).session(session),
      ]);
      role.offeredWorkers = offered + viewed + accepted;
      role.viewedWorkers = viewed;
      role.acceptedWorkers = accepted;
      role.selectedWorkers = selected;
      role.availableSpots = Math.max(0, Number(role.requiredWorkers || 0) - selected);
      role.status = role.availableSpots === 0 ? "FULL" : selected > 0 ? "PARTIAL" : "OPEN";
    }

    const totalRequired = pool.roles.reduce((sum, role) => sum + Number(role.requiredWorkers || 0), 0);
    const totalSelected = pool.roles.reduce((sum, role) => sum + Number(role.selectedWorkers || 0), 0);
    const totalOffered = pool.roles.reduce((sum, role) => sum + Number(role.offeredWorkers || 0), 0);
    pool.summary.totalOfferedWorkers = totalOffered;
    pool.summary.totalViewedWorkers = pool.roles.reduce((sum, role) => sum + Number(role.viewedWorkers || 0), 0);
    pool.summary.totalAcceptedWorkers = pool.roles.reduce((sum, role) => sum + Number(role.acceptedWorkers || 0), 0);
    pool.summary.totalSelectedWorkers = totalSelected;
    pool.status = totalSelected >= totalRequired ? "FULL" : totalSelected > 0 || totalOffered > 0 ? "PARTIAL" : "OPEN";
    pool.filledAt = pool.status === "FULL" ? pool.filledAt || now : null;
    await pool.save({ session });

    assignment.status = totalSelected >= totalRequired ? "TEAM_ASSIGNED" : totalSelected > 0 ? "PARTIALLY_ASSIGNED" : "MATCHING";
    await assignment.save({ session });

    job.status = totalSelected >= totalRequired ? "TEAM_ASSIGNED" : totalSelected > 0 ? "PARTIALLY_ASSIGNED" : "MATCHING_WORKERS";
    job.statusReason = totalSelected >= totalRequired ? "REQUIRED_TEAM_ACCEPTED" : totalSelected > 0 ? "WAITING_FOR_REMAINING_WORKERS" : "REMATCH_REQUIRED_AFTER_ROLE_REPAIR";
    await ExecutionJob.updateOne({ _id: job._id }, { $set: { status: job.status, statusReason: job.statusReason } }, { session });
  });
} finally {
  await session.endSession();
}

const refill = await publishExecutionJobToWorkerPool({
  jobId: job._id,
  actor: {
    type: "SYSTEM",
    id: new mongoose.Types.ObjectId("000000000000000000000001"),
    name: "Strict Worker Match Repair",
    role: "system",
  },
});

console.log(JSON.stringify({
  repaired: true,
  invalidOffersCancelled: invalidOffers.length,
  invalidAcceptedWorkersRemoved: invalidAccepted.length,
  replacementOffersCreated: refill.offersCreated,
  matchingSummary: refill.matchingSummary,
}, null, 2));

await mongoose.disconnect();
