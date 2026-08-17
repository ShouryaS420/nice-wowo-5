import AttendanceSession from "../../models/AttendanceSession.js";
import WorkerWorkDay from "../../models/WorkerWorkDay.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import WorkerPocketLedger from "../../models/WorkerPocketLedger.js";

export async function runExecutionFinancialReconciliation({ dateKey, dryRun = true } = {}) {
  const issues = [];
  const workdayQuery = dateKey ? { dateKey } : {};
  const closedSessions = await AttendanceSession.find({ status: { $in: ["CHECKED_OUT", "CLOSED"] }, ...(dateKey ? { dateKey } : {}) }).select("_id vendorUser executionJob").lean();
  const sessionIds = closedSessions.map((s) => s._id);
  const workdays = await WorkerWorkDay.find({ ...workdayQuery, attendanceSessionId: { $in: sessionIds } }).select("attendanceSessionId earningTreatment dayTotal").lean();
  const workdaySessionIds = new Set(workdays.map((w) => String(w.attendanceSessionId)));
  for (const session of closedSessions) if (!workdaySessionIds.has(String(session._id))) issues.push({ code: "CLOSED_ATTENDANCE_WITHOUT_WORKDAY", attendanceSessionId: session._id });
  const targetIncorrect = await WorkerWorkDay.find({ ...workdayQuery, earningTreatment: "TARGET_PARTICIPATION_ONLY", dayTotal: { $gt: 0 } }).select("_id workerId dateKey dayTotal").lean();
  targetIncorrect.forEach((row) => issues.push({ code: "TARGET_ATTENDANCE_HAS_DAILY_EARNING", ...row }));
  const completedJobs = await ExecutionJob.find({ status: { $in: ["COMPLETED", "EARNING_APPROVED", "SETTLED", "PAID"] } }).select("_id jobCode paymentConfig.status").lean();
  for (const job of completedJobs) {
    const assignment = await ExecutionJobAssignment.findOne({ executionJobId: job._id }).lean();
    if (!assignment) issues.push({ code: "COMPLETED_JOB_WITHOUT_ASSIGNMENT", executionJobId: job._id, jobCode: job.jobCode });
  }
  const duplicateLedger = await WorkerPocketLedger.aggregate([{ $match: { sourceKey: { $ne: "" } } }, { $group: { _id: "$sourceKey", count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }]);
  duplicateLedger.forEach((row) => issues.push({ code: "DUPLICATE_POCKET_SOURCE_KEY", sourceKey: row._id, count: row.count }));
  return { success: issues.length === 0, dryRun, checkedAt: new Date().toISOString(), issueCount: issues.length, issues };
}
