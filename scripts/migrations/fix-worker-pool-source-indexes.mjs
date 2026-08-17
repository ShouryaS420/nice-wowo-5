import mongoose from "mongoose";
import "dotenv/config";

const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
if (!uri) throw new Error("MONGO_URI_OR_MONGODB_URI_REQUIRED");
await mongoose.connect(uri);
const collection = mongoose.connection.collection("worker-pools");

for (const name of ["workOrderId_1", "executionJobId_1", "uniq_execution_job_pool", "uniq_work_order_pool"]) {
  try { await collection.dropIndex(name); console.log(`Dropped ${name}`); } catch (error) { if (error?.codeName !== "IndexNotFound") console.log(`Skip ${name}: ${error.message}`); }
}

await collection.createIndex(
  { workOrderId: 1 },
  { unique: true, name: "uniq_work_order_pool", partialFilterExpression: { sourceType: "WORK_ORDER", workOrderId: { $type: "objectId" } } }
);
await collection.createIndex(
  { executionJobId: 1 },
  { unique: true, name: "uniq_execution_job_pool", partialFilterExpression: { sourceType: "EXECUTION_JOB", executionJobId: { $type: "objectId" } } }
);
console.log("Worker Pool source indexes repaired");
await mongoose.disconnect();
