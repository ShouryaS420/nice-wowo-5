import "dotenv/config";
import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import { ensureExecutionJobAttendanceLocation } from "../services/executionJobs/executionJobAttendanceLocation.service.js";

async function run() {
  await connectDatabase();

  const jobs = await ExecutionJob.find({
    "readiness.status": "READY",
    status: { $nin: ["CANCELLED"] },
    $or: [
      { "attendanceSetup.status": { $ne: "READY" } },
      { "attendanceSetup.attendanceLocationId": null },
      { "attendanceSetup.attendanceLocationId": { $exists: false } },
    ],
  }).select("_id jobCode title readiness attendanceSetup");

  const summary = { checked: jobs.length, ready: 0, created: 0, reused: 0, failed: 0, failures: [] };

  for (const job of jobs) {
    try {
      const result = await ensureExecutionJobAttendanceLocation({
        executionJobId: job._id,
        triggerSource: "PHASE_2_BACKFILL",
      });
      summary.ready += 1;
      if (result.created) summary.created += 1;
      else summary.reused += 1;
      console.log(`[attendance-location] ${job.jobCode}: READY (${result.created ? "created" : "reused"})`);
    } catch (error) {
      summary.failed += 1;
      summary.failures.push({
        executionJobId: String(job._id),
        jobCode: job.jobCode,
        error: error?.message || String(error),
      });
      console.error(`[attendance-location] ${job.jobCode}: FAILED - ${error?.message || error}`);
    }
  }

  console.log(JSON.stringify(summary, null, 2));
  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
