import AttendanceSession from "../../models/AttendanceSession.js";
import WorkerSiteExitIncident from "../../models/WorkerSiteExitIncident.js";
import WorkerSitePresenceState from "../../models/WorkerSitePresenceState.js";
import WorkerSitePresenceSample from "../../models/WorkerSitePresenceSample.js";
import { getSiteExitRuntimePolicy } from "./workerSiteExitRuntime.service.js";

export async function reconcileSiteExitRuntime({ limit = 100 } = {}) {
  const now = new Date();
  const policy = getSiteExitRuntimePolicy();
  const cutoff = new Date(now.getTime() - policy.staleSampleSeconds * 1000);

  const activeIncidents = await WorkerSiteExitIncident.find({ active: true })
    .sort({ updatedAt: 1 })
    .limit(Math.max(1, Math.min(Number(limit) || 100, 500)));

  let closedAfterCheckout = 0;
  let staleMonitoring = 0;

  for (const incident of activeIncidents) {
    const session = await AttendanceSession.findById(incident.attendanceSessionId)
      .select("status checkOutAt")
      .lean();

    if (
      policy.incidentAutoCloseAfterCheckout &&
      (!session || session.status !== "OPEN" || session.checkOutAt)
    ) {
      incident.active = false;
      incident.status = "RESOLVED";
      incident.resolvedAt = now;
      incident.resolutionType = "CHECKED_OUT";
      incident.resolutionNote = "Automatically resolved because attendance is no longer active.";
      incident.auditTrail.push({
        at: now,
        type: "AUTO_RESOLVED_AFTER_ATTENDANCE_END",
        actorType: "SYSTEM",
        note: incident.resolutionNote,
      });
      await incident.save();
      closedAfterCheckout += 1;
      continue;
    }

    const lastSample = await WorkerSitePresenceSample.findOne({
      attendanceSessionId: incident.attendanceSessionId,
    })
      .sort({ capturedAt: -1 })
      .select("capturedAt")
      .lean();

    if (!lastSample?.capturedAt || new Date(lastSample.capturedAt) < cutoff) {
      staleMonitoring += 1;
    }
  }

  const staleStates = await WorkerSitePresenceState.countDocuments({
    state: { $in: ["CANDIDATE_OUTSIDE", "CONFIRMED_OUTSIDE", "RETURN_CANDIDATE"] },
    latestSampleAt: { $lt: cutoff },
  });

  return {
    mode: policy.mode,
    checkedActiveIncidents: activeIncidents.length,
    closedAfterCheckout,
    staleMonitoring,
    staleStates,
    staleSampleSeconds: policy.staleSampleSeconds,
    at: now.toISOString(),
  };
}

export async function getSiteExitProductionDiagnostics() {
  const now = new Date();
  const policy = getSiteExitRuntimePolicy();
  const cutoff = new Date(now.getTime() - policy.staleSampleSeconds * 1000);

  const [
    activeIncidents,
    openSessions,
    confirmedOutside,
    staleStates,
    samplesLastHour,
    rejectedLastHour,
  ] = await Promise.all([
    WorkerSiteExitIncident.countDocuments({ active: true }),
    AttendanceSession.countDocuments({ status: "OPEN", checkOutAt: null }),
    WorkerSitePresenceState.countDocuments({ state: "CONFIRMED_OUTSIDE" }),
    WorkerSitePresenceState.countDocuments({ latestSampleAt: { $lt: cutoff } }),
    WorkerSitePresenceSample.countDocuments({ capturedAt: { $gte: new Date(now.getTime() - 3600000) } }),
    WorkerSitePresenceSample.countDocuments({
      capturedAt: { $gte: new Date(now.getTime() - 3600000) },
      "processing.accepted": false,
    }),
  ]);

  return {
    runtime: {
      version: policy.version,
      mode: policy.mode,
      staleSampleSeconds: policy.staleSampleSeconds,
      pilotWorkerCount: policy.pilotWorkerIds.size,
      pilotSiteCount: policy.pilotSiteIds.size,
    },
    health: {
      activeIncidents,
      openAttendanceSessions: openSessions,
      confirmedOutsideStates: confirmedOutside,
      stalePresenceStates: staleStates,
      samplesLastHour,
      rejectedSamplesLastHour: rejectedLastHour,
    },
    serverTime: now.toISOString(),
  };
}
