const VALID_MODES = new Set(["OFF", "LOG_ONLY", "PILOT", "ENFORCE"]);

function csvSet(value) {
  return new Set(
    String(value || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

function normalizeMode(value) {
  const mode = String(value || "ENFORCE").trim().toUpperCase();
  return VALID_MODES.has(mode) ? mode : "LOG_ONLY";
}

export function getSiteExitRuntimePolicy() {
  return {
    version: "SITE_EXIT_RUNTIME_PHASE7_V1",
    mode: normalizeMode(process.env.SITE_EXIT_ROLLOUT_MODE),
    pilotWorkerIds: csvSet(process.env.SITE_EXIT_PILOT_WORKER_IDS),
    pilotSiteIds: csvSet(process.env.SITE_EXIT_PILOT_SITE_IDS),
    staleSampleSeconds: Math.max(120, Number(process.env.SITE_EXIT_STALE_SAMPLE_SECONDS || 600)),
    incidentAutoCloseAfterCheckout: String(process.env.SITE_EXIT_AUTO_CLOSE_ON_CHECKOUT || "true").toLowerCase() !== "false",
  };
}

export function evaluateSiteExitRollout({ workerId, siteId } = {}) {
  const policy = getSiteExitRuntimePolicy();
  const workerKey = String(workerId || "");
  const siteKey = String(siteId || "");

  if (policy.mode === "OFF") {
    return { ...policy, detectionEnabled: false, dispatchEnabled: false, reason: "ROLLOUT_OFF" };
  }

  if (policy.mode === "LOG_ONLY") {
    return { ...policy, detectionEnabled: true, dispatchEnabled: false, reason: "LOG_ONLY" };
  }

  if (policy.mode === "PILOT") {
    const hasWorkerScope = policy.pilotWorkerIds.size > 0;
    const hasSiteScope = policy.pilotSiteIds.size > 0;
    const workerAllowed = hasWorkerScope && policy.pilotWorkerIds.has(workerKey);
    const siteAllowed = hasSiteScope && policy.pilotSiteIds.has(siteKey);
    const allowed = workerAllowed || siteAllowed;
    return {
      ...policy,
      detectionEnabled: true,
      dispatchEnabled: allowed,
      reason: allowed ? "PILOT_ALLOWED" : "PILOT_OBSERVE_ONLY",
    };
  }

  return { ...policy, detectionEnabled: true, dispatchEnabled: true, reason: "ENFORCE" };
}
