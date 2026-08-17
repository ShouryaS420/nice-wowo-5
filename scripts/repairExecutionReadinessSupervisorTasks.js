import dotenv from "dotenv";
import mongoose from "mongoose";

import ExecutionJob from "../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobReadinessTask from "../models/executionJobs/ExecutionJobReadinessTask.js";
import SupervisorTask from "../models/workOrder/SupervisorTask.js";
import { ensureSupervisorVisitInboxTask } from "../services/executionJobs/executionJobPrePoolReadiness.service.js";

dotenv.config({ path: "./config/config.env" });
dotenv.config();

async function main() {
  if (!process.env.MONGO_URI) throw new Error("MONGO_URI is missing");

  await mongoose.connect(process.env.MONGO_URI);

  const collection = mongoose.connection.collection("supervisor-tasks");
  const indexes = await collection.indexes();
  const legacy = indexes.find((index) => index.name === "workOrderId_1_supervisorId_1");

  if (legacy) {
    await collection.dropIndex(legacy.name);
    console.log("Dropped legacy supervisor-task unique index");
  }

  await SupervisorTask.syncIndexes();

  const readinessTasks = await ExecutionJobReadinessTask.find({ isActive: true });
  let repaired = 0;
  let skipped = 0;

  for (const readinessTask of readinessTasks) {
    const [job, assignment] = await Promise.all([
      ExecutionJob.findById(readinessTask.executionJobId),
      ExecutionJobAssignment.findById(readinessTask.executionJobAssignmentId),
    ]);

    if (!job || !assignment) {
      skipped += 1;
      continue;
    }

    await ensureSupervisorVisitInboxTask({
      job,
      assignment,
      readinessTask,
      source: readinessTask.assignmentSource || "AUTO_NEAREST",
    });

    repaired += 1;
  }

  console.log({ repaired, skipped });
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
