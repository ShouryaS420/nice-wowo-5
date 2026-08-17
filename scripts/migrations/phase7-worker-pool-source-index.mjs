import mongoose from "mongoose";
import WorkerPool from "../../models/intelligence/WorkerPool.js";

/**
 * Run once after connecting to MongoDB:
 *   node scripts/migrations/phase7-worker-pool-source-index.mjs
 *
 * Removes the legacy unique workOrderId index (which allows only one null value)
 * and creates source-specific sparse unique indexes for Work Orders and Execution Jobs.
 */
async function run() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGO_URI or MONGODB_URI is required");
  await mongoose.connect(uri);
  const collection = WorkerPool.collection;
  const indexes = await collection.indexes();
  for (const index of indexes) {
    if (index.name === "workOrderId_1" && index.unique) {
      await collection.dropIndex(index.name);
    }
  }
  await collection.createIndex(
    { workOrderId: 1 },
    { unique: true, sparse: true, name: "uniq_work_order_pool" }
  );
  await collection.createIndex(
    { executionJobId: 1 },
    { unique: true, sparse: true, name: "uniq_execution_job_pool" }
  );
  console.log("Phase 7 worker-pool indexes are ready.");
  await mongoose.disconnect();
}
run().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
