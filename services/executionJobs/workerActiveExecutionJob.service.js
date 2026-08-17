import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";

const ASSIGNMENT_STATUSES = ["MATCHING", "PARTIALLY_ASSIGNED", "TEAM_ASSIGNED", "ACTIVE"];
const WORKER_STATUSES = ["ACCEPTED", "ASSIGNED", "SELECTED", "CONFIRMED"];
const JOB_ATTENDANCE_STATUSES = [
  "ACCEPTED",
  "SELECTED",
  "ASSIGNED",
  "TEAM_ASSIGNED",
  "PARTIALLY_ASSIGNED",
  "READY_TO_START",
  "IN_PROGRESS",
  "REWORK_REQUIRED",
];
const READY_STATUSES = ["READY", "RELEASED", "READY_TO_START"];

function istDayBounds(date = new Date()) {
  const dateKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return {
    dateKey,
    start: new Date(`${dateKey}T00:00:00.000+05:30`),
    end: new Date(`${dateKey}T23:59:59.999+05:30`),
  };
}

function isJobAvailableToday(job, day) {
  const status = String(job?.status || "").toUpperCase();
  if (!JOB_ATTENDANCE_STATUSES.includes(status)) return false;

  const readinessRequired = job?.readiness?.required !== false;
  const readinessStatus = String(job?.readiness?.status || "").toUpperCase();
  if (readinessRequired && !READY_STATUSES.includes(readinessStatus)) return false;

  const startAt = job?.target?.startAt ? new Date(job.target.startAt) : null;
  const deadlineRaw =
    job?.target?.extendedDeadlineAt ||
    job?.target?.deadlineAt ||
    job?.target?.originalDeadlineAt ||
    null;
  const deadlineAt = deadlineRaw ? new Date(deadlineRaw) : null;

  if (startAt && !Number.isNaN(startAt.getTime()) && startAt > day.end) return false;
  if (deadlineAt && !Number.isNaN(deadlineAt.getTime()) && deadlineAt < day.start) return false;

  return true;
}

export async function findWorkerAttendanceEligibleExecutionJobs(workerId, date = new Date()) {
  const assignments = await ExecutionJobAssignment.find({
    status: { $in: ASSIGNMENT_STATUSES },
    workers: {
      $elemMatch: {
        workerId,
        status: { $in: WORKER_STATUSES },
      },
    },
  })
    .select("executionJobId workers status")
    .lean();

  const jobIds = [...new Set(assignments.map((item) => String(item.executionJobId || "")).filter(Boolean))];
  if (!jobIds.length) return [];

  const jobs = await ExecutionJob.find({ _id: { $in: jobIds } })
    .select("_id status readiness target attendanceSetup attendanceConfig")
    .lean();

  const day = istDayBounds(date);
  return jobs.filter((job) => isJobAvailableToday(job, day));
}

export async function hasWorkerAttendanceEligibleExecutionJob(workerId, date = new Date()) {
  const jobs = await findWorkerAttendanceEligibleExecutionJobs(workerId, date);
  return jobs.length > 0;
}
