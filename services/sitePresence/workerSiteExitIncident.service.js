import mongoose from "mongoose";
import WorkerSiteExitIncident from "../../models/WorkerSiteExitIncident.js";
import WorkerSitePresenceState from "../../models/WorkerSitePresenceState.js";
import ExecutionJob from "../../models/executionJobs/ExecutionJob.js";
import AttendanceSession from "../../models/AttendanceSession.js";
import { getIO } from "../realtime/socket.js";
import {
  dispatchSiteExitEscalatedAlert,
  dispatchSiteReturnedAlert,
  dispatchSiteExitResolvedAlert,
} from "../priorityAlerts/siteExitLifecycleAlert.service.js";

const FIRST_ESCALATION_MINUTES = Math.max(1, Number(process.env.SITE_EXIT_FIRST_ESCALATION_MINUTES || 5));
const ESCALATION_INTERVAL_MINUTES = Math.max(1, Number(process.env.SITE_EXIT_ESCALATION_INTERVAL_MINUTES || 5));
const MAX_ESCALATION_LEVEL = Math.max(1, Math.min(3, Number(process.env.SITE_EXIT_MAX_ESCALATION_LEVEL || 3)));

function ioSafe() {
  try { return getIO(); } catch { return null; }
}

function pushAudit(incident, type, { actorType = "SYSTEM", actorId = null, note = "", data = {} } = {}) {
  incident.auditTrail = Array.isArray(incident.auditTrail) ? incident.auditTrail : [];
  incident.auditTrail.push({ at: new Date(), type, actorType, actorId, note, data });
}

async function resolveSupervisorId(session) {
  const jobId = session?.executionJob?.executionJobId;
  if (!jobId || !mongoose.isValidObjectId(jobId)) return null;
  const job = await ExecutionJob.findById(jobId).select("prePoolReadiness.supervisorId").lean();
  return job?.prePoolReadiness?.supervisorId || null;
}

function emitSupervisorIncident(incident, event = "siteExitIncident:updated") {
  const io = ioSafe();
  if (!io || !incident?.supervisorId) return false;
  io.to(`staff:${incident.supervisorId}`).emit(event, {
    incidentId: String(incident._id),
    workerId: String(incident.workerId),
    attendanceSessionId: String(incident.attendanceSessionId),
    executionJobId: String(incident.executionJobId || ""),
    status: incident.status,
    active: incident.active,
    severity: incident.severity,
    site: incident.siteSnapshot,
    latestDistanceMeters: incident.latestDistanceMeters,
    maximumDistanceMeters: incident.maximumDistanceMeters,
    confirmedAt: incident.confirmedAt,
    escalationLevel: Number(incident.escalation?.level || 0),
    permission: incident.permission,
    updatedAt: incident.updatedAt || new Date(),
  });
  return true;
}

export async function ensureSiteExitIncident({ workerId, session, attendanceWindow, site, state, evaluation }) {
  const incidentKey = `${session._id}:${state._id}`;
  const supervisorId = await resolveSupervisorId(session);
  const now = new Date();
  let incident = await WorkerSiteExitIncident.findOne({ incidentKey });
  if (!incident) {
    incident = new WorkerSiteExitIncident({
      incidentKey,
      workerId,
      attendanceSessionId: session._id,
      attendanceWindowId: attendanceWindow?._id || null,
      presenceStateId: state._id,
      siteId: site?._id || null,
      executionJobId: session?.executionJob?.executionJobId || null,
      supervisorId,
      status: "CONFIRMED",
      active: true,
      severity: "CRITICAL",
      firstOutsideAt: evaluation?.firstOutsideAt || state?.firstOutsideAt || now,
      confirmedAt: evaluation?.confirmedOutsideAt || state?.confirmedOutsideAt || now,
      latestDistanceMeters: evaluation?.distanceMeters ?? state?.latestDistanceMeters ?? null,
      maximumDistanceMeters: Math.max(Number(state?.maximumDistanceMeters || 0), Number(evaluation?.distanceMeters || 0)),
      latestAccuracyMeters: evaluation?.accuracyMeters ?? state?.latestAccuracyMeters ?? null,
      latestSampleAt: state?.latestSampleAt || now,
      siteSnapshot: {
        name: site?.name || "Assigned work site",
        address: site?.address || "",
        latitude: Number.isFinite(Number(site?.lat)) ? Number(site.lat) : null,
        longitude: Number.isFinite(Number(site?.lng)) ? Number(site.lng) : null,
        radiusMeters: Number.isFinite(Number(site?.radiusM)) ? Number(site.radiusM) : null,
      },
      escalation: {
        level: 0,
        alertCount: 1,
        nextEscalationAt: new Date(now.getTime() + FIRST_ESCALATION_MINUTES * 60_000),
      },
    });
    pushAudit(incident, "SITE_EXIT_CONFIRMED", { data: { distanceMeters: incident.latestDistanceMeters } });
    await incident.save();
    emitSupervisorIncident(incident, "siteExitIncident:created");
  } else {
    incident.latestDistanceMeters = evaluation?.distanceMeters ?? incident.latestDistanceMeters;
    incident.maximumDistanceMeters = Math.max(Number(incident.maximumDistanceMeters || 0), Number(incident.latestDistanceMeters || 0));
    incident.latestAccuracyMeters = evaluation?.accuracyMeters ?? incident.latestAccuracyMeters;
    incident.latestSampleAt = state?.latestSampleAt || now;
    if (!incident.supervisorId && supervisorId) incident.supervisorId = supervisorId;
    await incident.save();
  }
  return incident;
}

export async function markSiteExitAlerted(incidentId, alertEventId) {
  const incident = await WorkerSiteExitIncident.findById(incidentId);
  if (!incident) return null;
  incident.status = incident.status === "CONFIRMED" ? "ALERTED" : incident.status;
  pushAudit(incident, "WORKER_ALERT_DISPATCHED", { data: { eventId: alertEventId || "" } });
  await incident.save();
  return incident;
}

export async function updateActiveIncidentLocation({ workerId, sessionId, state, evaluation }) {
  const incident = await WorkerSiteExitIncident.findOne({ workerId, attendanceSessionId: sessionId, active: true }).sort({ createdAt: -1 });
  if (!incident) return null;
  incident.latestDistanceMeters = evaluation?.distanceMeters ?? incident.latestDistanceMeters;
  incident.maximumDistanceMeters = Math.max(Number(incident.maximumDistanceMeters || 0), Number(incident.latestDistanceMeters || 0));
  incident.latestAccuracyMeters = evaluation?.accuracyMeters ?? incident.latestAccuracyMeters;
  incident.latestSampleAt = state?.latestSampleAt || new Date();
  await incident.save();
  return incident;
}

export async function resolveIncidentOnReturn({ workerId, sessionId, state, evaluation, io = null }) {
  const incident = await WorkerSiteExitIncident.findOne({ workerId, attendanceSessionId: sessionId, active: true }).sort({ createdAt: -1 });
  if (!incident) return null;
  const now = evaluation?.capturedAt ? new Date(evaluation.capturedAt) : new Date();
  incident.status = "RETURNED";
  incident.active = false;
  incident.returnedAt = state?.returnedAt || now;
  incident.resolvedAt = now;
  incident.resolutionType = "SITE_RETURNED";
  incident.resolutionNote = "Worker returned inside the assigned site boundary.";
  incident.escalation.nextEscalationAt = null;
  await AttendanceSession.updateOne(
    { _id: incident.attendanceSessionId },
    { $set: { "siteExitPermission.approved": false, "siteExitPermission.validUntil": null } }
  );
  // SITE_RETURNED_CLEAR_PERMISSION
  pushAudit(incident, "SITE_RETURN_CONFIRMED", { data: { distanceMeters: evaluation?.distanceMeters ?? null } });
  await incident.save();
  emitSupervisorIncident(incident, "siteExitIncident:resolved");
  await dispatchSiteReturnedAlert({ io: io || ioSafe(), incident });
  return incident;
}

export async function requestSiteExitPermissionForWorker({ workerId, incidentId, reason = "" }) {
  if (!mongoose.isValidObjectId(incidentId)) return { error: "INCIDENT_NOT_FOUND" };
  const incident = await WorkerSiteExitIncident.findOne({ _id: incidentId, workerId, active: true });
  if (!incident) return { error: "INCIDENT_NOT_FOUND" };
  if (incident.permission?.status === "APPROVED" && incident.permission?.validUntil > new Date()) {
    return { incident, idempotent: true };
  }
  const now = new Date();
  incident.status = "PERMISSION_REQUESTED";
  incident.permission.status = "REQUESTED";
  incident.permission.requestedAt = now;
  incident.permission.requestReason = String(reason || "").trim().slice(0, 500);
  await AttendanceSession.updateOne(
    { _id: incident.attendanceSessionId, vendorId: workerId, status: "OPEN", checkOutAt: null },
    { $set: {
      "siteExitPermission.approved": false,
      "siteExitPermission.incidentId": incident._id,
      "siteExitPermission.requestedAt": now,
      "siteExitPermission.reason": incident.permission.requestReason,
    } }
  );
  pushAudit(incident, "TEMPORARY_EXIT_PERMISSION_REQUESTED", { actorType: "WORKER", actorId: workerId, note: incident.permission.requestReason });
  await incident.save();
  emitSupervisorIncident(incident, "siteExitIncident:permission-requested");
  return { incident, idempotent: false };
}

export async function decideSiteExitPermission({ supervisorId, incidentId, decision, reason = "", validMinutes = 15 }) {
  const normalized = String(decision || "").trim().toUpperCase();
  if (!["APPROVE", "REJECT"].includes(normalized)) return { error: "INVALID_DECISION" };
  const incident = await WorkerSiteExitIncident.findOne({ _id: incidentId, supervisorId, active: true });
  if (!incident) return { error: "INCIDENT_NOT_FOUND" };
  const now = new Date();
  incident.permission.decidedAt = now;
  incident.permission.decidedBy = supervisorId;
  incident.permission.decisionReason = String(reason || "").trim().slice(0, 500);
  if (normalized === "APPROVE") {
    const minutes = Math.max(5, Math.min(180, Number(validMinutes || 15)));
    incident.permission.status = "APPROVED";
    incident.permission.validUntil = new Date(now.getTime() + minutes * 60_000);
    incident.status = "PERMISSION_GRANTED";
    incident.active = false;
    incident.resolvedAt = now;
    incident.resolutionType = "SUPERVISOR_PERMISSION";
    incident.resolvedBy = supervisorId;
    incident.escalation.nextEscalationAt = null;
    await AttendanceSession.updateOne(
      { _id: incident.attendanceSessionId, status: "OPEN", checkOutAt: null },
      { $set: {
        "siteExitPermission.approved": true,
        "siteExitPermission.incidentId": incident._id,
        "siteExitPermission.approvedAt": now,
        "siteExitPermission.approvedBy": supervisorId,
        "siteExitPermission.validUntil": incident.permission.validUntil,
        "siteExitPermission.reason": incident.permission.decisionReason || "Supervisor approved temporary exit",
      } }
    );
    await WorkerSitePresenceState.updateOne(
      { _id: incident.presenceStateId },
      { $set: { exception: { active: true, type: "TEMPORARY_EXIT_PERMISSION", reason: incident.permission.decisionReason || "Supervisor approved temporary exit", validUntil: incident.permission.validUntil }, state: "PAUSED_EXCEPTION", consecutiveOutsideReadings: 0, consecutiveInsideReadings: 0 } }
    );
    pushAudit(incident, "TEMPORARY_EXIT_PERMISSION_APPROVED", { actorType: "SUPERVISOR", actorId: supervisorId, data: { validUntil: incident.permission.validUntil } });
    await incident.save();
    emitSupervisorIncident(incident, "siteExitIncident:resolved");
    await dispatchSiteExitResolvedAlert({ io: ioSafe(), incident });
  } else {
    incident.permission.status = "REJECTED";
    incident.permission.validUntil = null;
    await AttendanceSession.updateOne(
      { _id: incident.attendanceSessionId },
      { $set: { "siteExitPermission.approved": false, "siteExitPermission.validUntil": null, "siteExitPermission.approvedAt": null, "siteExitPermission.approvedBy": null } }
    );
    incident.status = "PERMISSION_REJECTED";
    incident.escalation.nextEscalationAt = new Date(now.getTime() + ESCALATION_INTERVAL_MINUTES * 60_000);
    pushAudit(incident, "TEMPORARY_EXIT_PERMISSION_REJECTED", { actorType: "SUPERVISOR", actorId: supervisorId });
    await incident.save();
    emitSupervisorIncident(incident, "siteExitIncident:permission-rejected");
  }
  return { incident };
}

export async function resolveSiteExitIncidentBySupervisor({ supervisorId, incidentId, reason = "" }) {
  const incident = await WorkerSiteExitIncident.findOne({ _id: incidentId, supervisorId, active: true });
  if (!incident) return { error: "INCIDENT_NOT_FOUND" };
  const now = new Date();
  incident.status = "RESOLVED";
  incident.active = false;
  incident.resolvedAt = now;
  incident.resolutionType = "SUPERVISOR_RESOLVED";
  incident.resolvedBy = supervisorId;
  incident.resolutionNote = String(reason || "").trim().slice(0, 500);
  incident.escalation.nextEscalationAt = null;
  pushAudit(incident, "SUPERVISOR_RESOLVED", { actorType: "SUPERVISOR", actorId: supervisorId, note: incident.resolutionNote });
  await incident.save();
  emitSupervisorIncident(incident, "siteExitIncident:resolved");
  await dispatchSiteExitResolvedAlert({ io: ioSafe(), incident });
  return { incident };
}

export async function processSiteExitIncidentEscalations(now = new Date()) {
  const incidents = await WorkerSiteExitIncident.find({
    active: true,
    status: { $in: ["ALERTED", "PERMISSION_REJECTED", "ESCALATED"] },
    "escalation.nextEscalationAt": { $lte: now },
  }).limit(100);
  const summary = { escalated: 0, skipped: 0, failed: 0 };
  for (const incident of incidents) {
    try {
      const nextLevel = Math.min(MAX_ESCALATION_LEVEL, Number(incident.escalation?.level || 0) + 1);
      if (nextLevel <= Number(incident.escalation?.level || 0)) {
        incident.escalation.nextEscalationAt = null;
        await incident.save();
        summary.skipped += 1;
        continue;
      }
      incident.status = "ESCALATED";
      incident.escalation.level = nextLevel;
      incident.escalation.alertCount = Number(incident.escalation.alertCount || 1) + 1;
      incident.escalation.lastEscalatedAt = now;
      incident.escalation.nextEscalationAt = nextLevel >= MAX_ESCALATION_LEVEL ? null : new Date(now.getTime() + ESCALATION_INTERVAL_MINUTES * 60_000);
      pushAudit(incident, "SITE_EXIT_ESCALATED", { data: { level: nextLevel } });
      await incident.save();
      emitSupervisorIncident(incident, "siteExitIncident:escalated");
      await dispatchSiteExitEscalatedAlert({ io: ioSafe(), incident });
      summary.escalated += 1;
    } catch (error) {
      summary.failed += 1;
      console.error("[Site Exit Incident] escalation failed:", incident?._id, error?.message || error);
    }
  }
  return summary;
}

export async function getWorkerActiveSiteExitIncident(workerId) {
  return WorkerSiteExitIncident.findOne({ workerId, active: true }).sort({ createdAt: -1 }).lean();
}

export async function listSupervisorSiteExitIncidents(supervisorId, { activeOnly = true, limit = 50 } = {}) {
  const query = { supervisorId };
  if (activeOnly) query.active = true;
  return WorkerSiteExitIncident.find(query).sort({ active: -1, confirmedAt: -1 }).limit(Math.max(1, Math.min(100, Number(limit || 50)))).lean();
}
