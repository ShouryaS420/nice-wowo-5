import Staff from "../../models/Staff.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import ExecutionJobAssignment from "../../models/executionJobs/ExecutionJobAssignment.js";
import ExecutionJobAuditLog from "../../models/executionJobs/ExecutionJobAuditLog.js";

const SUPERVISOR_ROLES = ["SITE_SUPERVISOR", "SITE_ENGINEER", "SUPERVISOR"];
const ACTIVE_ASSIGNMENT_STATUSES = ["TEAM_ASSIGNED", "ACTIVE"];

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function haversineMeters(a = {}, b = {}) {
  const lat1 = numberOrNull(a.latitude);
  const lon1 = numberOrNull(a.longitude);
  const lat2 = numberOrNull(b.latitude);
  const lon2 = numberOrNull(b.longitude);
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return null;
  const earthRadius = 6371000;
  const radians = (degree) => (degree * Math.PI) / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(earthRadius * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

function supervisorLocation(staff = {}) {
  const location = staff.operationProfile?.baseLocation || {};
  return {
    latitude: numberOrNull(location.latitude),
    longitude: numberOrNull(location.longitude),
  };
}

function jobLocation(job = {}) {
  return {
    latitude: numberOrNull(job.geoLocation?.latitude),
    longitude: numberOrNull(job.geoLocation?.longitude),
  };
}

async function activeWorkloadBySupervisor(supervisorIds = [], excludeAssignmentId = null) {
  const query = {
    supervisorId: { $in: supervisorIds },
    status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
  };
  if (excludeAssignmentId) query._id = { $ne: excludeAssignmentId };
  const rows = await ExecutionJobAssignment.aggregate([
    { $match: query },
    { $group: { _id: "$supervisorId", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), Number(row.count || 0)]));
}

export async function ensureExecutionJobSupervisorAssigned({ executionJobId, source = "AUTO_TEAM_COMPLETE" } = {}) {
  const [job, assignment] = await Promise.all([
    ExecutionJob.findById(executionJobId),
    ExecutionJobAssignment.findOne({ executionJobId }),
  ]);
  if (!job || !assignment) return { assigned: false, reason: "JOB_OR_ASSIGNMENT_NOT_FOUND" };
  if (assignment.status !== "TEAM_ASSIGNED") return { assigned: false, reason: "TEAM_NOT_COMPLETE" };
  if (assignment.supervisorId) return { assigned: true, alreadyAssigned: true, supervisorId: assignment.supervisorId };

  const supervisors = await Staff.find({
    role: { $in: SUPERVISOR_ROLES },
    isActive: true,
    "operationProfile.isAvailableForAssignment": { $ne: false },
    "operationProfile.assignmentStatus": { $nin: ["PAUSED", "ON_LEAVE", "INACTIVE"] },
  }).lean();

  if (!supervisors.length) {
    job.statusReason = "SUPERVISOR_NOT_AVAILABLE";
    await job.save();
    return { assigned: false, reason: "SUPERVISOR_NOT_AVAILABLE" };
  }

  const workload = await activeWorkloadBySupervisor(supervisors.map((item) => item._id), assignment._id);
  const targetLocation = jobLocation(job);
  const ranked = supervisors
    .map((staff) => {
      const activeCount = workload.get(String(staff._id)) || 0;
      const maxActive = Number(staff.operationProfile?.maxActiveTasks || 8);
      const maxDaily = Number(staff.operationProfile?.maxDailyVerificationTasks || 4);
      const capacity = Math.max(1, Math.min(maxActive || 8, maxDaily || 4));
      return {
        staff,
        activeCount,
        capacity,
        distanceMeters: haversineMeters(supervisorLocation(staff), targetLocation),
      };
    })
    .filter((candidate) => candidate.activeCount < candidate.capacity)
    .sort((a, b) => {
      const distanceA = Number.isFinite(a.distanceMeters) ? a.distanceMeters : Number.MAX_SAFE_INTEGER;
      const distanceB = Number.isFinite(b.distanceMeters) ? b.distanceMeters : Number.MAX_SAFE_INTEGER;
      if (distanceA !== distanceB) return distanceA - distanceB;
      return a.activeCount - b.activeCount;
    });

  const selected = ranked[0];
  if (!selected) {
    job.statusReason = "SUPERVISOR_CAPACITY_FULL";
    await job.save();
    return { assigned: false, reason: "SUPERVISOR_CAPACITY_FULL" };
  }

  const now = new Date();
  assignment.supervisorId = selected.staff._id;
  assignment.supervisorAssignment = {
    source,
    assignedAt: now,
    acceptedAt: null,
    status: "ASSIGNED",
    supervisorSnapshot: {
      name: selected.staff.name || selected.staff.fullName || "",
      mobile: selected.staff.mobile || selected.staff.phone || "",
      role: selected.staff.role || "SITE_SUPERVISOR",
      distanceMeters: selected.distanceMeters,
    },
  };
  await assignment.save();

  job.status = "TEAM_ASSIGNED";
  job.statusReason = "SUPERVISOR_ASSIGNED_WAITING_ACCEPTANCE";
  job.readiness.status = "PENDING";
  job.readiness.updatedAt = now;
  await job.save();

  await ExecutionJobAuditLog.create({
    executionJobId: job._id,
    action: "EXECUTION_JOB_SUPERVISOR_ASSIGNED",
    actorType: "SYSTEM",
    actorName: "Automatic Supervisor Assignment",
    after: {
      supervisorId: selected.staff._id,
      assignmentId: assignment._id,
      source,
      distanceMeters: selected.distanceMeters,
      activeWorkload: selected.activeCount,
    },
  });

  return {
    assigned: true,
    supervisorId: selected.staff._id,
    distanceMeters: selected.distanceMeters,
    assignment,
  };
}
