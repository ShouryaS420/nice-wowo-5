import mongoose from "mongoose";
import dotenv from "dotenv";
import WorkerPool from "../models/intelligence/WorkerPool.js";
import { ensureWorkerPoolOffers } from "../services/intelligence/workerPoolOfferGuarantee.service.js";

dotenv.config();

const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;
if (!mongoUri) throw new Error("MONGO_URI or MONGODB_URI is required");

function getArg(name) {
  const prefix = `--${name}=`;
  const token = process.argv.find((item) => item.startsWith(prefix));
  return token ? token.slice(prefix.length) : "";
}

async function resolvePool() {
  const poolId = getArg("poolId");
  const executionJobId = getArg("executionJobId");

  if (!poolId && !executionJobId) {
    throw new Error("Pass --poolId=<id> or --executionJobId=<id>");
  }

  const pool = poolId
    ? await WorkerPool.findById(poolId)
    : await WorkerPool.findOne({ executionJobId }).sort({ createdAt: -1 });

  if (!pool) throw new Error("WORKER_POOL_NOT_FOUND");
  return pool;
}

async function run() {
  await mongoose.connect(mongoUri);
  const pool = await resolvePool();

  const before = {
    poolId: String(pool._id),
    status: pool.status,
    summary: pool.summary,
    roles: (pool.roles || []).map((role) => ({
      roleKey: role.roleKey,
      requiredWorkers: role.requiredWorkers,
      offeredWorkers: role.offeredWorkers,
    })),
  };

  const result = await ensureWorkerPoolOffers({
    poolId: pool._id,
    source: "MANUAL_COVERAGE_REPAIR",
    forceFinalWave: true,
  });

  const refreshed = await WorkerPool.findById(pool._id).lean();
  console.log(JSON.stringify({ before, result, after: refreshed }, null, 2));
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
