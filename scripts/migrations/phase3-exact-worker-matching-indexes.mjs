import "dotenv/config";
import mongoose from "mongoose";
import VendorUser from "../../models/VendorUsers.js";
import WorkerPool from "../../models/intelligence/WorkerPool.js";
import WorkerPoolOffer from "../../models/intelligence/WorkerPoolOffer.js";

const uri = process.env.MONGO_URI || process.env.MONGODB_URI || process.env.DB_URI;
if (!uri) throw new Error("MongoDB connection URI is missing");

await mongoose.connect(uri);
try {
  await Promise.all([
    VendorUser.collection.createIndex({
      "workCapabilities.categoryId": 1,
      "workCapabilities.workTypeIds": 1,
      "workCapabilities.roleKey": 1,
      "workCapabilities.verified": 1,
      "workCapabilities.active": 1,
      approvalStatus: 1,
      isActive: 1,
    }, { name: "execution_job_exact_capability_match" }),
    WorkerPool.collection.createIndex({ executionJobId: 1 }, { unique: true, sparse: true, name: "execution_job_pool_unique" }),
    WorkerPool.collection.createIndex({ categoryId: 1, workTypeId: 1, status: 1 }, { name: "execution_job_pool_catalog_status" }),
    WorkerPoolOffer.collection.createIndex({ poolId: 1, workerId: 1, roleId: 1 }, { unique: true, name: "pool_worker_role_offer_unique" }),
    WorkerPoolOffer.collection.createIndex({ executionJobId: 1, status: 1, expiresAt: 1 }, { name: "execution_job_offer_status_expiry" }),
  ]);
  console.log("[phase3] exact worker matching indexes ensured");
} finally {
  await mongoose.disconnect();
}
