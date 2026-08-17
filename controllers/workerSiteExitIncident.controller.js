import {
  getWorkerActiveSiteExitIncident,
  requestSiteExitPermissionForWorker,
} from "../services/sitePresence/workerSiteExitIncident.service.js";

function workerId(req) {
  return req.vendorUser?._id || req.vendorUser?.id || req.user?._id || req.user?.id || null;
}

export async function getMyActiveSiteExitIncident(req, res) {
  try {
    const incident = await getWorkerActiveSiteExitIncident(workerId(req));
    return res.json({ success: true, data: incident || null });
  } catch (error) {
    return res.status(500).json({ success: false, code: "SITE_EXIT_INCIDENT_STATUS_FAILED", message: error?.message || "Unable to load site-exit incident." });
  }
}

export async function requestMySiteExitPermission(req, res) {
  try {
    const result = await requestSiteExitPermissionForWorker({
      workerId: workerId(req),
      incidentId: req.params.incidentId,
      reason: req.body?.reason || "",
    });
    if (result?.error === "INCIDENT_NOT_FOUND") {
      return res.status(404).json({ success: false, code: result.error, message: "Active site-exit incident was not found." });
    }
    return res.json({ success: true, idempotent: Boolean(result.idempotent), data: result.incident });
  } catch (error) {
    return res.status(500).json({ success: false, code: "SITE_EXIT_PERMISSION_REQUEST_FAILED", message: error?.message || "Unable to request temporary exit permission." });
  }
}
