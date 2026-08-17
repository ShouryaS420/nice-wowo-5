import mongoose from "mongoose";
import dotenv from "dotenv";
import PayrollConfig from "../models/PayrollConfig.js";
import VendorUsers from "../models/VendorUsers.js";

dotenv.config({ path: process.env.CONFIG_PATH || "./config/config.env" });

async function run() {
  const uri = process.env.MONGO_URI || process.env.DB_URI || process.env.DATABASE_URL;
  if (!uri) throw new Error("MongoDB connection string is missing");
  await mongoose.connect(uri);

  const payrollResult = await PayrollConfig.updateMany(
    {},
    {
      $set: {
        "attendancePolicy.graceInEarlyMins": 60,
        "attendancePolicy.graceInLateMins": 60,
        graceMinsLate: 60,
        policyVersion: "ATTENDANCE_POLICY_V2",
      },
    },
  );

  const workerResult = await VendorUsers.updateMany(
    {},
    {
      $set: {
        "attendancePolicy.graceInEarlyMins": 60,
        "attendancePolicy.graceInLateMins": 60,
        "attendancePolicy.policyVersion": "ATTENDANCE_POLICY_V2",
      },
    },
  );

  console.log({ payrollMatched: payrollResult.matchedCount, payrollModified: payrollResult.modifiedCount, workersMatched: workerResult.matchedCount, workersModified: workerResult.modifiedCount });
  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error(error);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
