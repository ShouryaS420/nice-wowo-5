import mongoose from "mongoose";
import "dotenv/config";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";

const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
if (!uri) throw new Error("MONGO_URI or MONGODB_URI is required");
await mongoose.connect(uri);
const jobs = await ExecutionJob.find({ assignmentMode: "AUTOMATIC", status: { $nin: ["DRAFT", "CANCELLED"] } }).lean();
let failed = 0;
for (const job of jobs) {
  const [assignment, pool] = await Promise.all([
    ExecutionJobAssignment.findOne({ executionJobId: job._id }).lean(),
    WorkerPool.findOne({ executionJobId: job._id }).lean(),
  ]);
  const offers = pool ? await WorkerPoolOffer.find({ poolId: pool._id }).lean() : [];
  const required = (job.teamRequirements || []).reduce((sum, role) => sum + Number(role.requiredCount || 0), 0);
  const accepted = (assignment?.workers || []).filter((worker) => ["ASSIGNED", "ACCEPTED"].includes(worker.status)).length;
  const issues = [];
  if (!job.categoryId || !job.workTypeId) issues.push("CATALOG_LINK_MISSING");
  if (!pool) issues.push("WORKER_POOL_MISSING");
  if (!assignment) issues.push("ASSIGNMENT_MISSING");
  if (["TEAM_ASSIGNED", "READY_TO_START", "IN_PROGRESS", "COMPLETED"].includes(job.status) && accepted < required) issues.push("TEAM_STATUS_COUNT_MISMATCH");
  if (pool && offers.length === 0 && ["MATCHING_WORKERS", "PARTIALLY_ASSIGNED"].includes(job.status)) issues.push("NO_WORKER_OFFERS");
  if (issues.length) failed += 1;
  console.log(JSON.stringify({ jobCode: job.jobCode, status: job.status, required, accepted, offerCount: offers.length, issues }));
}
await mongoose.disconnect();
if (failed) process.exitCode = 1;
