import mongoose from "mongoose";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";
import WorkerPocketLedger from "../../models/WorkerPocketLedger.js";

const money = (value) => {
  const n = Number(value || 0);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
};

function ledgerKey(jobId, assignmentId, workerId) {
  return `TARGET_JOB:${jobId}:${assignmentId}:${workerId}`;
}

export async function creditApprovedTargetEarnings({ jobId, actor, reason = "" }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const job = await ExecutionJob.findById(jobId).session(session);
      if (!job) throw Object.assign(new Error("Execution Job not found"), { code: "JOB_NOT_FOUND" });
      if (job.paymentConfig?.paymentType !== "TARGET_BASED") {
        throw Object.assign(new Error("Only target-based Jobs use target earning credit"), { code: "TARGET_PAYMENT_REQUIRED" });
      }

      const assignment = await ExecutionJobAssignment.findOne({ executionJobId: job._id }).session(session);
      if (!assignment) throw Object.assign(new Error("Job assignment not found"), { code: "JOB_ASSIGNMENT_NOT_FOUND" });
      if (assignment.earningApproval?.status !== "APPROVED") {
        throw Object.assign(new Error("Target earnings must be approved before Pocket credit"), {
          code: "TARGET_EARNINGS_NOT_APPROVED",
        });
      }

      const workers = assignment.workers.filter(
        (worker) => worker.paymentType === "TARGET_BASED" && worker.targetEarning?.status === "APPROVED"
      );
      if (!workers.length) {
        const alreadyCredited = assignment.workers.every(
          (worker) => worker.paymentType !== "TARGET_BASED" || worker.targetEarning?.status === "CREDITED"
        );
        if (alreadyCredited && assignment.earningApproval?.status === "CREDITED") {
          result = { alreadyCredited: true, creditedWorkers: 0, totalCredited: money(assignment.earningApproval?.reconciliation?.finalPayable) };
          return;
        }
        throw Object.assign(new Error("No approved worker earnings available for credit"), {
          code: "NO_APPROVED_TARGET_EARNINGS",
        });
      }

      let totalCredited = 0;
      const credited = [];
      for (const worker of workers) {
        const amount = money(worker.targetEarning?.approvedAmount || worker.earningBreakdown?.finalAmount);
        if (amount < 0) {
          throw Object.assign(new Error("Worker approved amount is invalid"), { code: "WORKER_APPROVED_AMOUNT_INVALID" });
        }
        const sourceKey = ledgerKey(job._id, assignment._id, worker.workerId);
        if (amount === 0) {
          worker.targetEarning.creditedAmount = 0;
          worker.targetEarning.pendingAmount = 0;
          worker.targetEarning.status = "CREDITED";
          worker.targetEarning.updatedAt = new Date();
          credited.push({ workerId: worker.workerId, amount: 0, ledgerId: null, skippedZeroCredit: true });
          continue;
        }
        const ledger = await WorkerPocketLedger.findOneAndUpdate(
          { sourceKey },
          {
            $setOnInsert: {
              workerId: worker.workerId,
              sourceType: "TARGET_JOB_EARNING",
              sourceKey,
              executionJobId: job._id,
              executionJobAssignmentId: assignment._id,
              title: job.title || job.jobCode || "Target Job earning",
              description: `Approved target earning for ${job.jobCode || "Execution Job"}`,
              currency: worker.currency || assignment.paymentSnapshot?.currency || "INR",
              amount,
              direction: "CREDIT",
              status: "CREDITED",
              breakdown: worker.earningBreakdown || null,
              approvedAt: worker.earningBreakdown?.approvedAt || assignment.earningApproval?.approvedAt || new Date(),
              approvedBy: worker.earningBreakdown?.approvedBy || assignment.earningApproval?.approvedBy || actor?.id || null,
              creditedAt: new Date(),
              metadata: {
                jobCode: job.jobCode || "",
                roleKey: worker.roleKey,
                roleName: worker.roleName,
                reason: String(reason || assignment.earningApproval?.reason || ""),
              },
            },
          },
          { new: true, upsert: true, session, setDefaultsOnInsert: true }
        );

        worker.targetEarning.creditedAmount = amount;
        worker.targetEarning.pendingAmount = 0;
        worker.targetEarning.status = "CREDITED";
        worker.targetEarning.updatedAt = new Date();
        totalCredited += amount;
        credited.push({ workerId: worker.workerId, amount, ledgerId: ledger._id });
      }

      assignment.earningApproval.status = "CREDITED";
      assignment.markModified("workers");
      assignment.markModified("earningApproval");
      await assignment.save({ session });

      await ExecutionJobAuditLog.create(
        [
          {
            executionJobId: job._id,
            action: "TARGET_JOB_EARNINGS_CREDITED_TO_POCKET",
            actorId: actor?.id || null,
            actorType: "ADMIN",
            actorRole: actor?.role || "admin",
            reason: String(reason || "Approved target earnings credited to worker Pocket"),
            after: { totalCredited: money(totalCredited), workers: credited },
          },
        ],
        { session }
      );

      result = { alreadyCredited: false, creditedWorkers: credited.length, totalCredited: money(totalCredited), workers: credited };
    });
    return result;
  } finally {
    await session.endSession();
  }
}
