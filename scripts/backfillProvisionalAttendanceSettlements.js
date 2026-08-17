import "dotenv/config";
import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import AttendanceSession from "../models/AttendanceSession.js";
import AttendanceLocation from "../models/AttendanceLocation.js";
import VendorUsers from "../models/VendorUsers.js";
import ExecutionJobAssignment from "../models/executionJobs/ExecutionJobAssignment.js";
import { upsertWorkerWorkDayFromAttendance } from "../services/workerWorkDayService.js";

const isDryRun = process.argv.includes("--dry-run");

async function run() {
  await connectDatabase();
  const sessions = await AttendanceSession.find({
    status: "CLOSED",
    checkoutType: "NORMAL",
    checkInAt: { $ne: null },
    checkOutAt: { $ne: null },
    $or: [
      { "settlement.status": { $exists: false } },
      { "settlement.status": "NOT_CALCULATED" },
    ],
  }).sort({ checkOutAt: 1 });

  const summary = { scanned: 0, calculated: 0, skipped: 0, failed: 0 };

  for (const session of sessions) {
    summary.scanned += 1;
    try {
      const worker = await VendorUsers.findById(session.vendorId).lean();
      if (!worker) {
        summary.skipped += 1;
        continue;
      }

      const location = session.activeLocationId
        ? await AttendanceLocation.findById(session.activeLocationId).lean()
        : null;

      let workerPaymentSnapshot = null;
      if (session?.executionJob?.assignmentId) {
        const assignment = await ExecutionJobAssignment.findById(session.executionJob.assignmentId).lean();
        workerPaymentSnapshot = (assignment?.workers || []).find(
          (item) => String(item?.workerId || "") === String(session.vendorId)
        ) || null;
      }

      if (isDryRun) {
        summary.calculated += 1;
        continue;
      }

      const workDay = await upsertWorkerWorkDayFromAttendance({
        worker,
        session,
        location,
        dateKey: session.dateKey,
        workerPaymentSnapshot,
      });

      session.settlement = {
        status: workDay?.attendanceCalculation?.status || "PENDING_VERIFICATION",
        calculationVersion: workDay?.attendanceCalculation?.calculationVersion || "ATTENDANCE_SETTLEMENT_V1",
        calculatedAt: workDay?.attendanceCalculation?.calculatedAt || new Date(),
        grossAmount: Number(workDay?.attendanceCalculation?.grossAmount || 0),
        deductionTotal: Number(workDay?.attendanceCalculation?.deductionTotal || 0),
        bonusTotal: Number(workDay?.attendanceCalculation?.bonusTotal || 0),
        overtimeAmount: Number(workDay?.attendanceCalculation?.overtimeAmount || 0),
        netAmount: Number(workDay?.attendanceCalculation?.netAmount || 0),
        lateCheckInMins: Number(workDay?.attendanceCalculation?.lateCheckInMins || 0),
        earlyCheckOutMins: Number(workDay?.attendanceCalculation?.earlyCheckOutMins || 0),
        workDayId: workDay?._id || null,
        adjustments: workDay?.attendanceCalculation?.adjustments || [],
      };
      await session.save();
      summary.calculated += 1;
    } catch (error) {
      summary.failed += 1;
      console.error(`[PHASE5][BACKFILL] ${session._id}:`, error.message);
    }
  }

  console.log(JSON.stringify({ dryRun: isDryRun, ...summary }, null, 2));
  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error("[PHASE5][BACKFILL][FATAL]", error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
