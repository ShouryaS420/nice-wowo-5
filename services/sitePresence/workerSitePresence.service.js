import mongoose from "mongoose";
import AttendanceSession from "../../models/AttendanceSession.js";
import AttendanceLocation from "../../models/AttendanceLocation.js";
import WorkerAttendanceWindow from "../../models/WorkerAttendanceWindow.js";
import WorkerSitePresenceSample from "../../models/WorkerSitePresenceSample.js";
import WorkerSitePresenceState from "../../models/WorkerSitePresenceState.js";
import { evaluateWorkerSitePresence } from "./workerSiteExitDetection.service.js";
import { dispatchSiteExitDetectedAlert } from "../priorityAlerts/siteExitDetectedAlert.service.js";
import { evaluateSiteExitRollout } from "./workerSiteExitRuntime.service.js";
import {
  ensureSiteExitIncident,
  markSiteExitAlerted,
  resolveIncidentOnReturn,
  updateActiveIncidentLocation,
} from "./workerSiteExitIncident.service.js";

const MAX_CAPTURE_AGE_MS = 15 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 2 * 60 * 1000;

function asFiniteNumber(value, field) {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    const error = new Error(`${field} must be a valid number.`);
    error.code = "INVALID_SITE_PRESENCE_SAMPLE";
    error.status = 400;
    throw error;
  }
  return number;
}

function normalizeLanguage(value) {
  const language = String(value || "en").trim().toLowerCase();
  return ["en", "hi", "mr"].includes(language) ? language : "en";
}

function normalizeCapturedAt(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    const error = new Error("capturedAt is invalid.");
    error.code = "INVALID_SITE_PRESENCE_SAMPLE";
    error.status = 400;
    throw error;
  }

  const delta = Date.now() - date.getTime();
  if (delta > MAX_CAPTURE_AGE_MS || delta < -MAX_FUTURE_SKEW_MS) {
    const error = new Error("Location sample timestamp is stale or invalid.");
    error.code = "STALE_SITE_PRESENCE_SAMPLE";
    error.status = 422;
    throw error;
  }
  return date;
}

async function resolveSite(session, requestedSiteId) {
  const activeLocationId =
    session?.activeLocationId ||
    session?.checkIn?.locationId ||
    requestedSiteId ||
    null;

  if (activeLocationId && mongoose.isValidObjectId(activeLocationId)) {
    const location = await AttendanceLocation.findById(activeLocationId)
      .select("_id name address lat lng radiusM polygon polygons isActive")
      .lean();
    if (location) return location;
  }

  const geo = session?.executionJob?.geoLocation || {};
  const latitude = Number(geo.latitude);
  const longitude = Number(geo.longitude);
  if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
    return {
      _id: requestedSiteId || null,
      name: "Assigned execution site",
      address: geo.formattedAddress || "",
      lat: latitude,
      lng: longitude,
      radiusM: Number(geo.radiusMeters || 150),
      polygon: [],
      polygons: [],
      isActive: true,
    };
  }

  return null;
}

export async function recordWorkerSitePresenceSample({ workerId, payload, io = null }) {
  if (!workerId || !mongoose.isValidObjectId(workerId)) {
    const error = new Error("Authenticated worker is required.");
    error.code = "WORKER_AUTH_REQUIRED";
    error.status = 401;
    throw error;
  }

  const attendanceSessionId = String(payload?.attendanceSessionId || "");
  if (!mongoose.isValidObjectId(attendanceSessionId)) {
    const error = new Error("A valid attendance session is required.");
    error.code = "ATTENDANCE_SESSION_REQUIRED";
    error.status = 400;
    throw error;
  }

  const session = await AttendanceSession.findOne({
    _id: attendanceSessionId,
    vendorId: workerId,
  }).lean();

  if (!session) {
    const error = new Error("Attendance session was not found.");
    error.code = "ATTENDANCE_SESSION_NOT_FOUND";
    error.status = 404;
    throw error;
  }

  if (session.status !== "OPEN" || session.checkOutAt) {
    const error = new Error("Site-presence monitoring is not active for this attendance session.");
    error.code = "ATTENDANCE_SESSION_NOT_OPEN";
    error.status = 409;
    throw error;
  }

  const capturedAt = normalizeCapturedAt(payload?.capturedAt);
  const latitude = asFiniteNumber(payload?.latitude, "latitude");
  const longitude = asFiniteNumber(payload?.longitude, "longitude");
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    const error = new Error("Location coordinates are outside the valid range.");
    error.code = "INVALID_SITE_PRESENCE_SAMPLE";
    error.status = 400;
    throw error;
  }

  const sampleKey = `${attendanceSessionId}:${capturedAt.getTime()}:${latitude.toFixed(6)}:${longitude.toFixed(6)}`;
  const duplicate = await WorkerSitePresenceSample.findOne({ sampleKey })
    .select("_id processing capturedAt")
    .lean();
  if (duplicate) {
    return {
      accepted: true,
      duplicate: true,
      sampleId: duplicate._id,
      attendanceSessionId: session._id,
      monitoring: { active: true, phase: "SITE_EXIT_PHASE_7" },
      detection: duplicate.processing || null,
      serverTime: new Date(),
    };
  }

  const site = await resolveSite(session, payload?.siteId);
  const attendanceWindow = await WorkerAttendanceWindow.findOne({
    workerId,
    "sourceRef.attendanceSessionId": session._id,
  })
    .select("_id status source sourceKey")
    .lean();

  const rollout = evaluateSiteExitRollout({ workerId, siteId: site?._id || payload?.siteId || null });

  const detection = rollout.detectionEnabled
    ? await evaluateWorkerSitePresence({
        workerId,
        session,
        attendanceWindowId: attendanceWindow?._id || payload?.attendanceWindowId || null,
        site,
        sample: {
          latitude,
          longitude,
          accuracyMeters: Number.isFinite(Number(payload?.accuracyMeters)) ? Number(payload.accuracyMeters) : null,
          capturedAt,
        },
      })
    : {
        state: null,
        evaluation: {
          acceptedForDetection: false,
          reason: rollout.reason,
          currentState: "DISABLED",
          transition: "NONE",
          mode: "UNAVAILABLE",
          distanceMeters: null,
          consecutiveOutsideReadings: 0,
          outsideDwellSeconds: 0,
          alertEligible: false,
        },
      };

  let alertDispatch = null;
  let incident = null;

  if (detection.evaluation.transition === "SITE_EXIT_CONFIRMED") {
    incident = await ensureSiteExitIncident({
      workerId,
      session,
      attendanceWindow,
      site,
      state: detection.state,
      evaluation: detection.evaluation,
    });
    if (rollout.dispatchEnabled) {
      alertDispatch = await dispatchSiteExitDetectedAlert({
        io,
        workerId,
        session,
        attendanceWindow,
        site,
        state: detection.state,
        evaluation: detection.evaluation,
        incident,
      });
      await markSiteExitAlerted(incident._id, alertDispatch?.alert?.eventId || null);
    } else {
      incident.auditTrail = Array.isArray(incident.auditTrail) ? incident.auditTrail : [];
      incident.auditTrail.push({
        at: new Date(),
        type: "ALERT_SUPPRESSED_BY_ROLLOUT",
        actorType: "SYSTEM",
        note: `Site-exit alert suppressed by rollout mode ${rollout.mode}.`,
        data: { reason: rollout.reason },
      });
      await incident.save();
    }
  } else if (detection.evaluation.transition === "SITE_RETURN_CONFIRMED") {
    incident = await resolveIncidentOnReturn({
      workerId,
      sessionId: session._id,
      state: detection.state,
      evaluation: detection.evaluation,
      io,
    });
  } else if (detection.evaluation.currentState === "CONFIRMED_OUTSIDE") {
    incident = await updateActiveIncidentLocation({
      workerId,
      sessionId: session._id,
      state: detection.state,
      evaluation: detection.evaluation,
    });
  }

  const sample = await WorkerSitePresenceSample.create({
    sampleKey,
    workerId,
    attendanceSessionId: session._id,
    attendanceWindowId: attendanceWindow?._id || payload?.attendanceWindowId || null,
    siteId: site?._id || session?.activeLocationId || payload?.siteId || null,
    point: {
      latitude,
      longitude,
      accuracyMeters: Number.isFinite(Number(payload?.accuracyMeters))
        ? Number(payload.accuracyMeters)
        : null,
      altitudeMeters: Number.isFinite(Number(payload?.altitudeMeters))
        ? Number(payload.altitudeMeters)
        : null,
      speedMps: Number.isFinite(Number(payload?.speedMps))
        ? Number(payload.speedMps)
        : null,
      headingDegrees: Number.isFinite(Number(payload?.headingDegrees))
        ? Number(payload.headingDegrees)
        : null,
    },
    capturedAt,
    receivedAt: new Date(),
    source: ["BACKGROUND_LOCATION", "FOREGROUND_RECONCILE", "MANUAL_DIAGNOSTIC"].includes(
      String(payload?.source || "")
    )
      ? String(payload.source)
      : "BACKGROUND_LOCATION",
    language: normalizeLanguage(payload?.language),
    deviceTimestamp: payload?.deviceTimestamp ? new Date(payload.deviceTimestamp) : null,
    deviceSnapshot: {
      taskStarted: typeof payload?.deviceHealth?.taskStarted === "boolean" ? payload.deviceHealth.taskStarted : null,
      samplingProfile: String(payload?.deviceHealth?.samplingProfile || ""),
      foregroundPermission: String(payload?.deviceHealth?.foregroundPermission || ""),
      backgroundPermission: String(payload?.deviceHealth?.backgroundPermission || ""),
      appState: String(payload?.deviceHealth?.appState || ""),
    },
    sessionSnapshot: {
      attendanceContext: session?.attendanceContext || "NORMAL",
      executionJobId: session?.executionJob?.executionJobId || null,
      activeLocationId: session?.activeLocationId || null,
      checkedInAt: session?.checkInAt || null,
    },
    siteSnapshot: {
      name: site?.name || "",
      address: site?.address || "",
      latitude: Number.isFinite(Number(site?.lat)) ? Number(site.lat) : null,
      longitude: Number.isFinite(Number(site?.lng)) ? Number(site.lng) : null,
      radiusMeters: Number.isFinite(Number(site?.radiusM)) ? Number(site.radiusM) : null,
      hasPolygon:
        (Array.isArray(site?.polygon) && site.polygon.length >= 3) ||
        (Array.isArray(site?.polygons) && site.polygons.length > 0),
    },
    processing: {
      phase: "SITE_EXIT_PRODUCTION_PHASE_7",
      detectionEnabled: rollout.detectionEnabled,
      alertDispatchEnabled: rollout.dispatchEnabled,
      accepted: detection.evaluation.acceptedForDetection,
      rejectionReason: detection.evaluation.acceptedForDetection ? "" : detection.evaluation.reason,
      state: detection.evaluation.currentState,
      transition: detection.evaluation.transition,
      distanceMeters: detection.evaluation.distanceMeters ?? null,
      outsideDwellSeconds: detection.evaluation.outsideDwellSeconds || 0,
      consecutiveOutsideReadings: detection.evaluation.consecutiveOutsideReadings || 0,
      geofenceMode: detection.evaluation.mode || "UNAVAILABLE",
      evaluation: detection.evaluation,
    },
  });

  return {
    accepted: true,
    sampleId: sample._id,
    attendanceSessionId: session._id,
    attendanceWindowId: attendanceWindow?._id || null,
    monitoring: {
      active: true,
      detectionEnabled: rollout.detectionEnabled,
      alertDispatchEnabled: rollout.dispatchEnabled,
      rolloutMode: rollout.mode,
      rolloutReason: rollout.reason,
      phase: "SITE_EXIT_PHASE_7",
    },
    detection: {
      state: detection.evaluation.currentState,
      transition: detection.evaluation.transition,
      acceptedForDetection: detection.evaluation.acceptedForDetection,
      reason: detection.evaluation.reason,
      geofenceMode: detection.evaluation.mode || "UNAVAILABLE",
      distanceMeters: detection.evaluation.distanceMeters ?? null,
      consecutiveOutsideReadings: detection.evaluation.consecutiveOutsideReadings || 0,
      outsideDwellSeconds: detection.evaluation.outsideDwellSeconds || 0,
      alertEligible: detection.evaluation.alertEligible === true,
      alertDispatchEnabled: rollout.dispatchEnabled,
      rolloutMode: rollout.mode,
      alertEventId: alertDispatch?.alert?.eventId || null,
      alertDispatched: Boolean(alertDispatch && !alertDispatch.skipped),
      incidentId: incident?._id || null,
      incidentStatus: incident?.status || null,
    },
    serverTime: new Date(),
  };
}

export async function getWorkerSitePresenceStatus({ workerId }) {
  const session = await AttendanceSession.findOne({
    vendorId: workerId,
    status: "OPEN",
    checkOutAt: null,
  })
    .sort({ checkInAt: -1 })
    .lean();

  if (!session) {
    return { active: false, attendanceSessionId: null, lastSample: null };
  }

  const rollout = evaluateSiteExitRollout({ workerId, siteId: session?.activeLocationId || session?.checkIn?.locationId || null });

  const lastSample = await WorkerSitePresenceSample.findOne({
    workerId,
    attendanceSessionId: session._id,
  })
    .sort({ capturedAt: -1 })
    .select("capturedAt receivedAt point source siteSnapshot processing deviceSnapshot")
    .lean();

  const detectionState = await WorkerSitePresenceState.findOne({
    workerId,
    attendanceSessionId: session._id,
  })
    .select("state firstOutsideAt confirmedOutsideAt returnedAt consecutiveOutsideReadings consecutiveInsideReadings latestDistanceMeters latestAccuracyMeters latestSampleAt geofenceSnapshot policySnapshot exception alertDispatchEnabled lastEvaluation")
    .lean();

  return {
    active: true,
    attendanceSessionId: session._id,
    checkedInAt: session.checkInAt || null,
    lastSample,
    detectionState,
    detectionEnabled: rollout.detectionEnabled,
    alertDispatchEnabled: rollout.dispatchEnabled,
    rolloutMode: rollout.mode,
    rolloutReason: rollout.reason,
    phase: "SITE_EXIT_PHASE_7",
  };
}
