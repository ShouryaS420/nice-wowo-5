import WorkerSitePresenceState from "../../models/WorkerSitePresenceState.js";

const numberEnv = (name, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) => {
  const value = Number(process.env[name]);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
};

export function getSiteExitDetectionPolicy() {
  return {
    version: "SITE_EXIT_DETECTION_V1",
    maxAccuracyMeters: numberEnv("SITE_EXIT_MAX_ACCURACY_METERS", 80, 5, 500),
    exitBufferMeters: numberEnv("SITE_EXIT_BUFFER_METERS", 40, 0, 500),
    returnBufferMeters: numberEnv("SITE_EXIT_RETURN_BUFFER_METERS", 10, 0, 500),
    requiredOutsideReadings: Math.round(numberEnv("SITE_EXIT_REQUIRED_OUTSIDE_READINGS", 3, 2, 10)),
    requiredInsideReadings: Math.round(numberEnv("SITE_EXIT_REQUIRED_INSIDE_READINGS", 2, 1, 10)),
    minimumOutsideDwellSeconds: Math.round(numberEnv("SITE_EXIT_MINIMUM_OUTSIDE_DWELL_SECONDS", 60, 10, 3600)),
    minimumReturnDwellSeconds: Math.round(numberEnv("SITE_EXIT_MINIMUM_RETURN_DWELL_SECONDS", 30, 5, 1800)),
    maximumSampleGapSeconds: Math.round(numberEnv("SITE_EXIT_MAX_SAMPLE_GAP_SECONDS", 300, 30, 3600)),
  };
}

const toRad = (value) => (Number(value) * Math.PI) / 180;

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeRing(ring) {
  return (Array.isArray(ring) ? ring : [])
    .map((point) => ({ lat: Number(point?.lat ?? point?.latitude), lng: Number(point?.lng ?? point?.longitude) }))
    .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
}

export function pointInPolygon(latitude, longitude, ringInput) {
  const ring = normalizeRing(ringInput);
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].lng;
    const yi = ring[i].lat;
    const xj = ring[j].lng;
    const yj = ring[j].lat;
    const intersects =
      yi > latitude !== yj > latitude &&
      longitude < ((xj - xi) * (latitude - yi)) / ((yj - yi) || Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function projectMeters(latitude, longitude, originLat, originLng) {
  const x = toRad(longitude - originLng) * 6371000 * Math.cos(toRad(originLat));
  const y = toRad(latitude - originLat) * 6371000;
  return { x, y };
}

function pointToSegmentDistanceMeters(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function distanceToPolygonBoundaryMeters(latitude, longitude, ringInput) {
  const ring = normalizeRing(ringInput);
  if (ring.length < 3) return null;
  const point = { x: 0, y: 0 };
  let minimum = Number.POSITIVE_INFINITY;
  for (let i = 0; i < ring.length; i += 1) {
    const aPoint = ring[i];
    const bPoint = ring[(i + 1) % ring.length];
    const a = projectMeters(aPoint.lat, aPoint.lng, latitude, longitude);
    const b = projectMeters(bPoint.lat, bPoint.lng, latitude, longitude);
    minimum = Math.min(minimum, pointToSegmentDistanceMeters(point, a, b));
  }
  return Number.isFinite(minimum) ? minimum : null;
}

function siteRings(site) {
  const multi = Array.isArray(site?.polygons)
    ? site.polygons.map(normalizeRing).filter((ring) => ring.length >= 3)
    : [];
  if (multi.length) return multi;
  const legacy = normalizeRing(site?.polygon);
  return legacy.length >= 3 ? [legacy] : [];
}

function evaluateGeofence({ site, latitude, longitude, accuracyMeters, policy, priorState }) {
  const rings = siteRings(site);
  if (rings.length) {
    const inside = rings.some((ring) => pointInPolygon(latitude, longitude, ring));
    const boundaryDistance = Math.min(
      ...rings.map((ring) => distanceToPolygonBoundaryMeters(latitude, longitude, ring)).filter(Number.isFinite)
    );
    const outsideDistance = inside ? 0 : (Number.isFinite(boundaryDistance) ? boundaryDistance : null);
    const returnCandidate = inside || (outsideDistance !== null && outsideDistance <= policy.returnBufferMeters);
    const outsideCandidate = !inside && outsideDistance !== null && outsideDistance > policy.exitBufferMeters;
    return {
      mode: rings.length > 1 ? "MULTI_POLYGON" : "POLYGON",
      geometricallyInside: inside,
      outsideCandidate,
      returnCandidate,
      distanceMeters: outsideDistance,
      exitThresholdMeters: policy.exitBufferMeters,
      returnThresholdMeters: policy.returnBufferMeters,
      accuracyAdjusted: false,
      priorState,
    };
  }

  const siteLat = Number(site?.lat);
  const siteLng = Number(site?.lng);
  const radius = Number.isFinite(Number(site?.radiusM)) && Number(site.radiusM) > 0 ? Number(site.radiusM) : 150;
  if (!Number.isFinite(siteLat) || !Number.isFinite(siteLng)) {
    return { mode: "UNAVAILABLE", geometricallyInside: null, outsideCandidate: false, returnCandidate: false, distanceMeters: null };
  }
  const distanceMeters = haversineMeters(latitude, longitude, siteLat, siteLng);
  const accuracyAllowance = Math.min(Number(accuracyMeters || 0), policy.maxAccuracyMeters);
  const exitThresholdMeters = radius + policy.exitBufferMeters + accuracyAllowance;
  const returnThresholdMeters = radius + policy.returnBufferMeters;
  return {
    mode: "CIRCLE",
    geometricallyInside: distanceMeters <= radius,
    outsideCandidate: distanceMeters > exitThresholdMeters,
    returnCandidate: distanceMeters <= returnThresholdMeters,
    distanceMeters,
    exitThresholdMeters,
    returnThresholdMeters,
    accuracyAdjusted: true,
    priorState,
  };
}

function resolveException(session, capturedAt) {
  const now = new Date(capturedAt);
  if (session?.journey?.status === "TRAVELLING") {
    return { active: true, type: "APPROVED_SITE_TRAVEL", reason: "Attendance journey is active.", validUntil: null };
  }
  if (session?.emergency?.requested === true && session?.approval?.status === "APPROVED") {
    return { active: true, type: "APPROVED_EMERGENCY_EXIT", reason: session?.emergency?.reason || "Approved emergency exit.", validUntil: null };
  }
  const permission = session?.siteExitPermission || session?.temporaryExitPermission || null;
  const validUntil = permission?.validUntil ? new Date(permission.validUntil) : null;
  if (permission?.approved === true && (!validUntil || validUntil > now)) {
    return { active: true, type: "TEMPORARY_EXIT_PERMISSION", reason: permission?.reason || "Temporary exit approved.", validUntil };
  }
  return { active: false, type: "", reason: "", validUntil: null };
}

export async function evaluateWorkerSitePresence({ workerId, session, attendanceWindowId, site, sample }) {
  const policy = getSiteExitDetectionPolicy();
  const capturedAt = new Date(sample.capturedAt);
  const accuracyMeters = Number(sample.accuracyMeters);
  const exception = resolveException(session, capturedAt);
  let state = await WorkerSitePresenceState.findOne({ attendanceSessionId: session._id });
  if (!state) {
    state = new WorkerSitePresenceState({
      workerId,
      attendanceSessionId: session._id,
      attendanceWindowId: attendanceWindowId || null,
      siteId: site?._id || session?.activeLocationId || null,
    });
  }

  const previousState = state.state;
  const evaluation = {
    evaluatedAt: new Date(),
    capturedAt,
    previousState,
    acceptedForDetection: false,
    reason: "",
    transition: "NONE",
    alertEligible: false,
    alertDispatchEnabled: false,
  };

  const gapSeconds = state.latestSampleAt
    ? Math.max(0, (capturedAt.getTime() - new Date(state.latestSampleAt).getTime()) / 1000)
    : 0;
  if (gapSeconds > policy.maximumSampleGapSeconds) {
    state.consecutiveOutsideReadings = 0;
    state.consecutiveInsideReadings = 0;
    if (state.state === "CANDIDATE_OUTSIDE" || state.state === "RETURN_CANDIDATE") state.state = "INSIDE";
  }

  if (!Number.isFinite(accuracyMeters) || accuracyMeters < 0 || accuracyMeters > policy.maxAccuracyMeters) {
    evaluation.reason = "LOW_GPS_ACCURACY";
  } else if (exception.active) {
    evaluation.acceptedForDetection = true;
    evaluation.reason = "ACTIVE_EXIT_EXCEPTION";
    state.state = "PAUSED_EXCEPTION";
    state.firstOutsideAt = null;
    state.firstReturnAt = null;
    state.consecutiveOutsideReadings = 0;
    state.consecutiveInsideReadings = 0;
  } else {
    evaluation.acceptedForDetection = true;
    const geo = evaluateGeofence({
      site,
      latitude: Number(sample.latitude),
      longitude: Number(sample.longitude),
      accuracyMeters,
      policy,
      priorState: previousState,
    });
    Object.assign(evaluation, geo);

    if (geo.mode === "UNAVAILABLE") {
      evaluation.acceptedForDetection = false;
      evaluation.reason = "SITE_GEOFENCE_UNAVAILABLE";
    } else if (geo.outsideCandidate) {
      state.consecutiveOutsideReadings += 1;
      state.consecutiveInsideReadings = 0;
      state.firstReturnAt = null;
      if (!state.firstOutsideAt) state.firstOutsideAt = capturedAt;
      const dwellSeconds = Math.max(0, (capturedAt.getTime() - new Date(state.firstOutsideAt).getTime()) / 1000);
      evaluation.outsideDwellSeconds = dwellSeconds;
      if (
        state.consecutiveOutsideReadings >= policy.requiredOutsideReadings &&
        dwellSeconds >= policy.minimumOutsideDwellSeconds
      ) {
        if (state.state !== "CONFIRMED_OUTSIDE") {
          evaluation.transition = "SITE_EXIT_CONFIRMED";
          state.confirmedOutsideAt = capturedAt;
        }
        state.state = "CONFIRMED_OUTSIDE";
        evaluation.alertEligible = true;
      } else {
        state.state = "CANDIDATE_OUTSIDE";
        evaluation.transition = previousState === "CANDIDATE_OUTSIDE" ? "OUTSIDE_CANDIDATE_CONTINUES" : "OUTSIDE_CANDIDATE_STARTED";
      }
    } else if (geo.returnCandidate) {
      state.consecutiveInsideReadings += 1;
      state.consecutiveOutsideReadings = 0;
      if (previousState === "CONFIRMED_OUTSIDE" || previousState === "RETURN_CANDIDATE") {
        if (!state.firstReturnAt) state.firstReturnAt = capturedAt;
        const returnDwellSeconds = Math.max(0, (capturedAt.getTime() - new Date(state.firstReturnAt).getTime()) / 1000);
        evaluation.returnDwellSeconds = returnDwellSeconds;
        if (
          state.consecutiveInsideReadings >= policy.requiredInsideReadings &&
          returnDwellSeconds >= policy.minimumReturnDwellSeconds
        ) {
          state.state = "INSIDE";
          state.returnedAt = capturedAt;
          state.firstOutsideAt = null;
          state.confirmedOutsideAt = null;
          state.firstReturnAt = null;
          evaluation.transition = "SITE_RETURN_CONFIRMED";
        } else {
          state.state = "RETURN_CANDIDATE";
          evaluation.transition = "RETURN_CANDIDATE";
        }
      } else {
        state.state = "INSIDE";
        state.firstOutsideAt = null;
        state.firstReturnAt = null;
        evaluation.transition = previousState === "INSIDE" ? "STILL_INSIDE" : "RETURNED_BEFORE_CONFIRMATION";
      }
    } else {
      evaluation.reason = "BOUNDARY_BUFFER_ZONE";
    }
  }

  state.attendanceWindowId = attendanceWindowId || state.attendanceWindowId || null;
  state.siteId = site?._id || state.siteId || null;
  state.latestDistanceMeters = Number.isFinite(Number(evaluation.distanceMeters)) ? Number(evaluation.distanceMeters) : null;
  state.maximumDistanceMeters = Math.max(Number(state.maximumDistanceMeters || 0), Number(state.latestDistanceMeters || 0));
  state.latestAccuracyMeters = Number.isFinite(accuracyMeters) ? accuracyMeters : null;
  state.latestSampleAt = capturedAt;
  state.exception = exception;
  state.alertDispatchEnabled = false;
  state.geofenceSnapshot = {
    mode: evaluation.mode || "UNAVAILABLE",
    radiusMeters: Number.isFinite(Number(site?.radiusM)) ? Number(site.radiusM) : null,
    exitThresholdMeters: Number.isFinite(Number(evaluation.exitThresholdMeters)) ? Number(evaluation.exitThresholdMeters) : null,
    returnThresholdMeters: Number.isFinite(Number(evaluation.returnThresholdMeters)) ? Number(evaluation.returnThresholdMeters) : null,
    exitBufferMeters: policy.exitBufferMeters,
    returnBufferMeters: policy.returnBufferMeters,
  };
  state.policySnapshot = policy;
  evaluation.currentState = state.state;
  evaluation.consecutiveOutsideReadings = state.consecutiveOutsideReadings;
  evaluation.consecutiveInsideReadings = state.consecutiveInsideReadings;
  evaluation.firstOutsideAt = state.firstOutsideAt;
  evaluation.confirmedOutsideAt = state.confirmedOutsideAt;
  evaluation.exception = exception;
  state.lastEvaluation = evaluation;
  await state.save();

  return { state, evaluation, policy };
}
