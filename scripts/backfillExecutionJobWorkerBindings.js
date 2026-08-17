import "dotenv/config";
import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../models/executionJobs/ExecutionJobAssignment.js";
import WorkerPool from "../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../models/intelligence/WorkerPoolOffer.js";
import WorkerPoolParticipation from "../models/intelligence/WorkerPoolParticipation.js";
import WorkerAvailability from "../models/intelligence/WorkerAvailability.js";
import { resolveExecutionJobAcceptanceBindings } from "../services/executionJobs/executionJobWorkerAcceptance.service.js";

const ACTIVE_WORKER_STATES = new Set(["ASSIGNED", "OFFERED", "ACCEPTED"]);
const isDryRun = process.argv.includes("--dry-run");

async function run() {
  await connectDatabase();

  const assignments = await ExecutionJobAssignment.find({
    "workers.0": { $exists: true },
    status: { $in: ["PARTIALLY_ASSIGNED", "TEAM_ASSIGNED", "ACTIVE"] },
  });

  const summary = { scanned: 0, assignmentsUpdated: 0, workersUpdated: 0, skipped: 0, failed: 0 };

  for (const assignment of assignments) {
    summary.scanned += 1;
    try {
      const [job, pool] = await Promise.all([
        ExecutionJob.findById(assignment.executionJobId),
        WorkerPool.findOne({ executionJobId: assignment.executionJobId, isActive: true }),
      ]);

      if (!job || !pool) {
        summary.skipped += 1;
        continue;
      }

      const bindings = await resolveExecutionJobAcceptanceBindings({ job, pool });
      let assignmentChanged = false;

      if (!assignment.attendanceBinding?.attendanceLocationId) {
        assignment.attendanceBinding = {
          status: "READY",
          attendanceLocationId: bindings.attendanceLocationId,
          snapshot: bindings.attendanceLocationSnapshot,
          linkedAt: new Date(),
          lastError: "",
          version: 1,
        };
        assignmentChanged = true;
      }

      for (const worker of assignment.workers || []) {
        if (!ACTIVE_WORKER_STATES.has(String(worker.status || "").toUpperCase())) continue;
        if (worker.acceptanceContext?.attendanceLocationId) continue;

        const offer = await WorkerPoolOffer.findOne({
          poolId: pool._id,
          workerId: worker.workerId,
          status: "ACCEPTED",
        }).sort({ acceptedAt: -1 });

        const participation = await WorkerPoolParticipation.findOne({
          poolId: pool._id,
          workerId: worker.workerId,
          isActive: true,
        });

        worker.acceptanceContext = {
          offerId: offer?._id || null,
          poolId: pool._id,
          participationId: participation?._id || null,
          attendanceLocationId: bindings.attendanceLocationId,
          attendanceLocationSnapshot: bindings.attendanceLocationSnapshot,
          shiftSnapshot: bindings.shiftSnapshot,
          acceptedAt: worker.acceptedAt || offer?.acceptedAt || worker.assignedAt || new Date(),
          version: 1,
        };
        assignmentChanged = true;
        summary.workersUpdated += 1;

        if (!isDryRun && participation) {
          participation.attendanceLocationId = bindings.attendanceLocationId;
          participation.attendanceLocationSnapshot = bindings.attendanceLocationSnapshot;
          participation.paymentSnapshot = {
            paymentType: worker.paymentType,
            currency: worker.currency,
            referenceDailyRate: worker.referenceDailyRate,
            targetDurationDays: worker.targetDurationDays,
            agreedTargetAmount: worker.agreedTargetAmount,
            hajariRate: worker.hajariRate,
            createsDailyHajari: worker.createsDailyHajari,
            targetAttendanceOnly: worker.targetAttendanceOnly,
            bonusPolicySnapshot: worker.bonusPolicySnapshot,
            paymentCalculationVersion: worker.paymentCalculationVersion,
            paymentSnapshotAt: worker.paymentSnapshotAt,
          };
          participation.shiftSnapshot = bindings.shiftSnapshot;
          participation.acceptanceSnapshotVersion = 1;
          await participation.save();
        }

        if (!isDryRun && offer && !offer.acceptanceSnapshot) {
          offer.acceptanceSnapshot = {
            offerId: offer._id,
            poolId: pool._id,
            participationId: participation?._id || null,
            executionJobId: job._id,
            attendanceLocationId: bindings.attendanceLocationId,
            attendanceLocationSnapshot: bindings.attendanceLocationSnapshot,
            shiftSnapshot: bindings.shiftSnapshot,
            acceptedAt: worker.acceptedAt || offer.acceptedAt || new Date(),
            version: 1,
          };
          await offer.save();
        }

        if (!isDryRun) {
          await WorkerAvailability.findOneAndUpdate(
            { workerId: worker.workerId },
            {
              $set: {
                currentStatus: "BOOKED",
                currentExecutionJobId: job._id,
                currentAttendanceLocationId: bindings.attendanceLocationId,
                isActive: true,
              },
              $setOnInsert: { maxActiveAssignments: 1 },
            },
            { upsert: true }
          );
        }
      }

      if (assignmentChanged) {
        summary.assignmentsUpdated += 1;
        if (!isDryRun) await assignment.save();
      }
    } catch (error) {
      summary.failed += 1;
      console.error(`[PHASE3][BACKFILL] ${assignment.executionJobId}:`, error.message);
    }
  }

  console.log(JSON.stringify({ dryRun: isDryRun, ...summary }, null, 2));
  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error("[PHASE3][BACKFILL][FATAL]", error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
