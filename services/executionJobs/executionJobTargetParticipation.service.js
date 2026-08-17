import mongoose from "mongoose";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";

function normalizeDayStatus(value) {
  const status = String(value || "").toUpperCase();
  return ["FULL", "HALF", "ABSENT"].includes(status) ? status : "ABSENT";
}

export async function recordTargetJobCheckoutParticipation({
  executionJobId,
  assignmentId,
  workerId,
  attendanceSessionId,
  dateKey,
  minutesWorked = 0,
  dayStatus,
  checkInAt,
  checkOutAt,
}) {
  if (![executionJobId, assignmentId, workerId].every(mongoose.isValidObjectId)) {
    const error = new Error("Invalid target Job participation identifiers.");
    error.code = "INVALID_TARGET_PARTICIPATION_IDENTIFIERS";
    throw error;
  }

  const normalizedDayStatus = normalizeDayStatus(dayStatus);
  const assignment = await ExecutionJobAssignment.findOne({
    _id: assignmentId,
    executionJobId,
    "workers.workerId": workerId,
  });

  if (!assignment) {
    const error = new Error("Worker assignment was not found for this target Job.");
    error.code = "TARGET_JOB_ASSIGNMENT_NOT_FOUND";
    throw error;
  }

  const worker = assignment.workers.find((item) => String(item.workerId) === String(workerId));
  if (!worker || worker.paymentType !== "TARGET_BASED") {
    const error = new Error("This worker is not configured for target-based participation.");
    error.code = "WORKER_NOT_TARGET_BASED";
    throw error;
  }

  const previousSessionId = String(worker.attendance?.lastSessionId || "");
  const recordedDateKeys = Array.isArray(worker.attendance?.recordedDateKeys)
    ? worker.attendance.recordedDateKeys.map(String)
    : [];
  if (
    (previousSessionId && previousSessionId === String(attendanceSessionId)) ||
    (dateKey && recordedDateKeys.includes(String(dateKey)))
  ) {
    return {
      duplicate: true,
      attendance: worker.attendance,
      earning: worker.targetEarning,
    };
  }

  const attendance = worker.attendance || {};
  attendance.daysWorked = Number(attendance.daysWorked || 0) + (normalizedDayStatus === "ABSENT" ? 0 : 1);
  attendance.fullDays = Number(attendance.fullDays || 0) + (normalizedDayStatus === "FULL" ? 1 : 0);
  attendance.halfDays = Number(attendance.halfDays || 0) + (normalizedDayStatus === "HALF" ? 1 : 0);
  attendance.absentDays = Number(attendance.absentDays || 0) + (normalizedDayStatus === "ABSENT" ? 1 : 0);
  attendance.totalMinutes = Number(attendance.totalMinutes || 0) + Math.max(0, Number(minutesWorked || 0));
  attendance.lastCheckInAt = checkInAt || null;
  attendance.lastCheckOutAt = checkOutAt || null;
  attendance.lastSessionId = attendanceSessionId;
  attendance.recordedDateKeys = [...new Set([...recordedDateKeys, String(dateKey || "")].filter(Boolean))];

  const targetEarning = worker.targetEarning || {};
  targetEarning.agreedAmount = Number(worker.agreedTargetAmount || 0);
  targetEarning.dailyHajariGenerated = 0;
  targetEarning.pendingAmount = Number(worker.agreedTargetAmount || 0);
  const participationIncrement = normalizedDayStatus === "FULL" ? 1 : normalizedDayStatus === "HALF" ? 0.5 : 0;
  targetEarning.participationUnits = Number(targetEarning.participationUnits || 0) + participationIncrement;
  const targetDays = Math.max(1, Number(worker.targetDurationDays || assignment.paymentSnapshot?.targetDurationDays || 1));
  targetEarning.provisionalContributionPercent = Math.min(
    100,
    Number(((targetEarning.participationUnits / targetDays) * 100).toFixed(2))
  );
  targetEarning.status = "IN_PROGRESS";
  targetEarning.lastParticipationDateKey = dateKey || "";
  targetEarning.updatedAt = new Date();

  worker.attendance = attendance;
  worker.targetEarning = targetEarning;
  assignment.markModified("workers");
  await assignment.save();

  const job = await ExecutionJob.findById(executionJobId);
  if (job && job.status === "READY_TO_START") {
    job.status = "IN_PROGRESS";
    await job.save();
  }

  await ExecutionJobAuditLog.create({
    executionJobId,
    action: "TARGET_JOB_PARTICIPATION_RECORDED",
    actorType: "WORKER",
    actorId: workerId,
    metadata: {
      assignmentId,
      attendanceSessionId,
      dateKey,
      dayStatus: normalizedDayStatus,
      minutesWorked: Math.max(0, Number(minutesWorked || 0)),
      dailyHajariGenerated: 0,
      pendingTargetAmount: Number(worker.agreedTargetAmount || 0),
    },
  });

  return {
    duplicate: false,
    attendance,
    earning: targetEarning,
  };
}
