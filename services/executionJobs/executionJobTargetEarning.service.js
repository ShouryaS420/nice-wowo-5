import mongoose from "mongoose";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";

const money = (value) => {
  const number = Number(value || 0);
  return Number.isFinite(number) ? Math.round((number + Number.EPSILON) * 100) / 100 : 0;
};

const clampPercent = (value, fallback = 100) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(100, Math.max(0, money(number)));
};

function policyAmount(rule, agreedAmount) {
  if (!rule?.enabled) return 0;
  if (rule.method === "PERCENT_OF_TARGET") {
    const raw = money((agreedAmount * Number(rule.percent || 0)) / 100);
    const cap = money(rule.maximumAmount);
    return cap > 0 ? Math.min(raw, cap) : raw;
  }
  return money(rule.amount);
}

function approvedBonus({ rule, agreedAmount, decision, key }) {
  const maximum = policyAmount(rule, agreedAmount);
  const approved = Boolean(decision?.[`${key}Approved`]);
  if (!approved || maximum <= 0) return { approved: false, amount: 0, maximum };
  const requested = decision?.[`${key}Amount`];
  const amount = requested == null ? maximum : Math.min(maximum, Math.max(0, money(requested)));
  return { approved: true, amount, maximum };
}

function normalizeDecisions(decisions = []) {
  const map = new Map();
  for (const decision of Array.isArray(decisions) ? decisions : []) {
    if (!decision?.workerId || !mongoose.isValidObjectId(decision.workerId)) continue;
    map.set(String(decision.workerId), decision);
  }
  return map;
}

export function calculateTargetJobEarnings({ job, assignment, decisions = [] }) {
  if (!job || !assignment) throw Object.assign(new Error("Job assignment not found"), { code: "JOB_ASSIGNMENT_NOT_FOUND" });
  if (job.paymentConfig?.paymentType !== "TARGET_BASED" || assignment.paymentSnapshot?.paymentType !== "TARGET_BASED") {
    throw Object.assign(new Error("Only target-based jobs use this calculation"), { code: "TARGET_PAYMENT_REQUIRED" });
  }

  const decisionMap = normalizeDecisions(decisions);
  const workers = (assignment.workers || []).filter((worker) =>
    ["ASSIGNED", "ACCEPTED"].includes(worker.status) && worker.paymentType === "TARGET_BASED"
  );
  if (!workers.length) throw Object.assign(new Error("No assigned workers"), { code: "ASSIGNED_WORKERS_REQUIRED" });

  const results = workers.map((worker) => {
    const decision = decisionMap.get(String(worker.workerId)) || {};
    const agreedAmount = money(worker.agreedTargetAmount || worker.targetEarning?.agreedAmount);
    const approvedContributionPercent = clampPercent(
      decision.approvedContributionPercent,
      worker.targetEarning?.approvedContributionPercent > 0 ? worker.targetEarning.approvedContributionPercent : 100
    );
    const approvedBaseAmount = money((agreedAmount * approvedContributionPercent) / 100);

    const bonusPolicy = worker.bonusPolicySnapshot || assignment.paymentSnapshot?.bonusPolicy || {};
    const early = approvedBonus({ rule: bonusPolicy.earlyCompletion, agreedAmount, decision, key: "earlyCompletionBonus" });
    const quality = approvedBonus({ rule: bonusPolicy.quality, agreedAmount, decision, key: "qualityBonus" });
    const safety = approvedBonus({ rule: bonusPolicy.safety, agreedAmount, decision, key: "safetyBonus" });

    const reworkAdjustment = Math.max(0, money(decision.reworkAdjustment));
    const disciplineAdjustment = Math.max(0, money(decision.disciplineAdjustment));
    const contributionAdjustment = Math.max(0, money(agreedAmount - approvedBaseAmount));
    const manualAdjustment = money(decision.manualAdjustment);
    const totalBonuses = money(early.amount + quality.amount + safety.amount);
    const totalDeductions = money(reworkAdjustment + disciplineAdjustment + contributionAdjustment);
    const finalAmount = Math.max(0, money(agreedAmount + totalBonuses + manualAdjustment - totalDeductions));

    return {
      workerId: worker.workerId,
      name: worker.name || "",
      roleKey: worker.roleKey,
      roleName: worker.roleName,
      agreedAmount,
      approvedContributionPercent,
      approvedBaseAmount,
      bonuses: {
        earlyCompletion: early,
        quality,
        safety,
        total: totalBonuses,
      },
      adjustments: {
        contribution: contributionAdjustment,
        rework: reworkAdjustment,
        discipline: disciplineAdjustment,
        manual: manualAdjustment,
        totalDeductions,
      },
      finalAmount,
      remarks: String(decision.remarks || "").trim(),
    };
  });

  const lockedWorkerPool = money(assignment.paymentSnapshot?.totalWorkerPoolAmount || job.paymentConfig?.totalWorkerPoolAmount);
  const allocatedAgreedPool = money(results.reduce((sum, row) => sum + row.agreedAmount, 0));
  const approvedBasePool = money(results.reduce((sum, row) => sum + row.approvedBaseAmount, 0));
  const totalBonuses = money(results.reduce((sum, row) => sum + row.bonuses.total, 0));
  const totalDeductions = money(results.reduce((sum, row) => sum + row.adjustments.totalDeductions, 0));
  const totalManualAdjustments = money(results.reduce((sum, row) => sum + row.adjustments.manual, 0));
  const finalPayable = money(results.reduce((sum, row) => sum + row.finalAmount, 0));

  const errors = [];
  if (lockedWorkerPool <= 0) errors.push({ code: "TARGET_WORKER_POOL_REQUIRED" });
  if (allocatedAgreedPool > lockedWorkerPool + 0.01) {
    errors.push({ code: "WORKER_ALLOCATION_EXCEEDS_POOL", allocatedAgreedPool, lockedWorkerPool });
  }
  if (Math.abs(allocatedAgreedPool - lockedWorkerPool) > 0.01) {
    errors.push({ code: "WORKER_POOL_NOT_FULLY_ALLOCATED", allocatedAgreedPool, lockedWorkerPool });
  }
  if (results.some((row) => row.agreedAmount <= 0)) errors.push({ code: "WORKER_TARGET_AMOUNT_INVALID" });

  return {
    valid: errors.length === 0,
    errors,
    calculationVersion: "TARGET_EARNING_V1",
    jobId: job._id,
    assignmentId: assignment._id,
    currency: assignment.paymentSnapshot?.currency || job.paymentConfig?.currency || "INR",
    workers: results,
    reconciliation: {
      lockedWorkerPool,
      allocatedAgreedPool,
      approvedBasePool,
      unapprovedBasePool: money(lockedWorkerPool - approvedBasePool),
      totalBonuses,
      totalDeductions,
      totalManualAdjustments,
      finalPayable,
      basePoolReconciled: Math.abs(allocatedAgreedPool - lockedWorkerPool) <= 0.01,
    },
  };
}

export async function previewTargetJobEarnings({ jobId, decisions = [] }) {
  const [job, assignment] = await Promise.all([
    ExecutionJob.findById(jobId).lean(),
    ExecutionJobAssignment.findOne({ executionJobId: jobId }).lean(),
  ]);
  if (!job) return null;
  return calculateTargetJobEarnings({ job, assignment, decisions });
}

export async function approveTargetJobEarnings({ jobId, decisions = [], actor, reason = "" }) {
  const session = await mongoose.startSession();
  try {
    let response;
    await session.withTransaction(async () => {
      const [job, assignment] = await Promise.all([
        ExecutionJob.findById(jobId).session(session),
        ExecutionJobAssignment.findOne({ executionJobId: jobId }).session(session),
      ]);
      if (!job) throw Object.assign(new Error("Job not found"), { code: "JOB_NOT_FOUND" });
      if (!assignment) throw Object.assign(new Error("Assignment not found"), { code: "JOB_ASSIGNMENT_NOT_FOUND" });
      if (!["COMPLETED", "EARNING_PENDING"].includes(job.status)) {
        throw Object.assign(new Error("Job must be completed first"), { code: "JOB_NOT_COMPLETED" });
      }
      if (assignment.earningApproval?.status === "APPROVED") {
        throw Object.assign(new Error("Earnings already approved"), { code: "TARGET_EARNINGS_ALREADY_APPROVED" });
      }

      const calculation = calculateTargetJobEarnings({ job: job.toObject(), assignment: assignment.toObject(), decisions });
      if (!calculation.valid) {
        throw Object.assign(new Error("Target earning reconciliation failed"), {
          code: "TARGET_EARNING_RECONCILIATION_FAILED",
          details: calculation.errors,
        });
      }

      for (const result of calculation.workers) {
        const worker = assignment.workers.find((item) => String(item.workerId) === String(result.workerId));
        if (!worker) continue;
        worker.targetEarning.approvedContributionPercent = result.approvedContributionPercent;
        worker.targetEarning.approvedAmount = result.finalAmount;
        worker.targetEarning.pendingAmount = 0;
        worker.targetEarning.status = "APPROVED";
        worker.targetEarning.updatedAt = new Date();
        worker.markModified?.("targetEarning");
        worker.earningBreakdown = {
          agreedAmount: result.agreedAmount,
          approvedBaseAmount: result.approvedBaseAmount,
          bonuses: result.bonuses,
          adjustments: result.adjustments,
          finalAmount: result.finalAmount,
          remarks: result.remarks,
          approvedAt: new Date(),
          approvedBy: actor?.id || null,
          calculationVersion: calculation.calculationVersion,
        };
      }

      assignment.earningApproval = {
        status: "APPROVED",
        calculationVersion: calculation.calculationVersion,
        reconciliation: calculation.reconciliation,
        approvedAt: new Date(),
        approvedBy: actor?.id || null,
        reason: String(reason || "").trim(),
      };
      assignment.markModified("workers");
      assignment.markModified("earningApproval");
      await assignment.save({ session });

      job.status = "EARNING_APPROVED";
      await job.save({ session });

      await ExecutionJobAuditLog.create([{
        executionJobId: job._id,
        action: "TARGET_JOB_EARNINGS_APPROVED",
        actorType: actor?.type || "ADMIN",
        actorId: actor?.id || null,
        actorName: actor?.name || "",
        actorRole: actor?.role || "",
        reason: String(reason || "").trim(),
        after: calculation,
      }], { session });

      response = calculation;
    });
    return response;
  } finally {
    await session.endSession();
  }
}
