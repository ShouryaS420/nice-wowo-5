import dotenv from "dotenv";
import mongoose from "mongoose";

import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import ExecutionJobReadinessTask from "../models/executionJobs/ExecutionJobReadinessTask.js";
import WorkerPool from "../models/intelligence/WorkerPool.js";
import { resolveExecutionJobCatalog } from "../services/executionJobs/executionJobCatalog.service.js";
import { ensureWorkerPoolAfterReadiness } from "../services/executionJobs/executionJobReadinessOrchestrator.service.js";

dotenv.config({ path: "./config/config.env" });
dotenv.config();

function positiveRoles(roles = []) {
  return (Array.isArray(roles) ? roles : [])
    .map((role) => ({
      ...role,
      roleKey: String(role?.roleKey || role?.roleCode || "").trim().toUpperCase(),
      roleName: String(role?.roleName || role?.name || "").trim(),
      requiredCount: Number(role?.requiredCount || role?.count || 0),
    }))
    .filter((role) => role.roleKey && role.roleName && role.requiredCount > 0);
}

async function repairTeam(job) {
  const readinessTask = await ExecutionJobReadinessTask.findOne({
    executionJobId: job._id,
    isActive: true,
  }).sort({ createdAt: -1 });

  const confirmed = positiveRoles(readinessTask?.confirmedWorkerRoles);
  const proposed = positiveRoles(readinessTask?.proposedWorkerRoles);
  const current = positiveRoles(job.teamRequirements);

  if (confirmed.length) return { roles: confirmed, source: "SUPERVISOR_CONFIRMED" };
  if (current.length) return { roles: current, source: job.teamSource || "EXISTING_JOB" };
  if (proposed.length) return { roles: proposed, source: "READINESS_PROPOSED" };

  const resolved = await resolveExecutionJobCatalog(
    {
      ...job.toObject(),
      categoryId: job.categoryId,
      workTypeId: job.workTypeId,
      catalogSelection: {
        ...(job.catalogSelection?.toObject?.() || job.catalogSelection || {}),
        options: job.catalogSelection?.options || [],
      },
      teamRequirements: [],
      teamSource: "AUTO_REPAIR",
    },
    { generateTeam: true }
  );

  return {
    roles: positiveRoles(resolved.teamRequirements),
    source: resolved.teamSource || "AUTO_REPAIR",
  };
}

async function main() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing");
  await mongoose.connect(process.env.MONGO_URI);

  const jobs = await ExecutionJob.find({
    sourceType: "DIRECT_ADMIN",
    "readiness.status": "READY",
    status: {
      $in: [
        "READY_FOR_WORKER_MATCHING",
        "MATCHING_WORKERS",
        "PARTIALLY_ASSIGNED",
      ],
    },
  });

  const summary = {
    scanned: jobs.length,
    repairedTeams: 0,
    poolsCreatedOrReused: 0,
    skipped: 0,
    failed: 0,
  };

  for (const job of jobs) {
    try {
      const existingPool = await WorkerPool.findOne({
        executionJobId: job._id,
        isActive: true,
        status: { $nin: ["CANCELLED", "CLOSED"] },
      });

      const team = await repairTeam(job);
      if (!team.roles.length) {
        console.warn(`[skip] ${job.jobCode}: no worker roles could be resolved`);
        summary.skipped += 1;
        continue;
      }

      if (!positiveRoles(job.teamRequirements).length) {
        job.teamRequirements = team.roles;
        job.teamSource = team.source;
        await job.save();
        summary.repairedTeams += 1;
      }

      const readinessTask = await ExecutionJobReadinessTask.findOne({
        executionJobId: job._id,
        isActive: true,
      }).sort({ createdAt: -1 });

      await ensureWorkerPoolAfterReadiness({
        executionJobId: job._id,
        supervisorId: readinessTask?.supervisorId || job.readiness?.verifiedBy,
      });

      summary.poolsCreatedOrReused += 1;
      console.log(`[ok] ${job.jobCode}: ${existingPool ? "pool reused/refilled" : "pool created"}`);
    } catch (error) {
      summary.failed += 1;
      console.error(`[failed] ${job.jobCode}:`, error?.message || error);
    }
  }

  console.log(summary);
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
