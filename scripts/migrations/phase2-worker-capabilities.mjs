import "dotenv/config";
import mongoose from "mongoose";
import { connectDatabase } from "../../config/database.js";
import { migrateAllWorkerCapabilities } from "../../services/workers/workerCapability.service.js";

const force = process.argv.includes("--force");
const limitArg = process.argv.find((arg) => arg.startsWith("--limit="));
const limit = limitArg ? Number(limitArg.split("=")[1] || 0) : 0;

try {
  await connectDatabase();
  const summary = await migrateAllWorkerCapabilities({ force, limit });
  console.log("[phase2-worker-capabilities]", JSON.stringify(summary, null, 2));
  process.exitCode = summary.failed ? 1 : 0;
} catch (error) {
  console.error("[phase2-worker-capabilities] failed", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
