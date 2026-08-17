import WorkerSiteExitIncident from "../models/WorkerSiteExitIncident.js";
import {
  decideSiteExitPermission,
  listSupervisorSiteExitIncidents,
  resolveSiteExitIncidentBySupervisor,
} from "../services/sitePresence/workerSiteExitIncident.service.js";

function supervisorId(req) {
  return req.staff?._id || req.staff?.id || null;
}

export async function listMySiteExitIncidents(req, res) {
  try {
    const activeOnly = String(req.query.active ?? "true").toLowerCase() !== "false";
    const incidents = await listSupervisorSiteExitIncidents(supervisorId(req), { activeOnly, limit: req.query.limit });
    return res.json({ success: true, data: incidents });
  } catch (error) {
    return res.status(500).json({ success: false, code: "SITE_EXIT_INCIDENT_LIST_FAILED", message: error?.message || "Unable to load site-exit incidents." });
  }
}

export async function getMySiteExitIncident(req, res) {
  try {
    const incident = await WorkerSiteExitIncident.findOne({ _id: req.params.incidentId, supervisorId: supervisorId(req) }).lean();
    if (!incident) return res.status(404).json({ success: false, code: "INCIDENT_NOT_FOUND", message: "Site-exit incident was not found." });
    return res.json({ success: true, data: incident });
  } catch (error) {
    return res.status(500).json({ success: false, code: "SITE_EXIT_INCIDENT_READ_FAILED", message: error?.message || "Unable to load site-exit incident." });
  }
}

export async function decideMySiteExitPermission(req, res) {
  try {
    const result = await decideSiteExitPermission({
      supervisorId: supervisorId(req),
      incidentId: req.params.incidentId,
      decision: req.body?.decision,
      reason: req.body?.reason || "",
      validMinutes: req.body?.validMinutes,
    });
    if (result?.error === "INVALID_DECISION") return res.status(400).json({ success: false, code: result.error, message: "decision must be APPROVE or REJECT." });
    if (result?.error === "INCIDENT_NOT_FOUND") return res.status(404).json({ success: false, code: result.error, message: "Active site-exit incident was not found." });
    return res.json({ success: true, data: result.incident });
  } catch (error) {
    return res.status(500).json({ success: false, code: "SITE_EXIT_PERMISSION_DECISION_FAILED", message: error?.message || "Unable to decide temporary exit permission." });
  }
}

export async function resolveMySiteExitIncident(req, res) {
  try {
    const result = await resolveSiteExitIncidentBySupervisor({
      supervisorId: supervisorId(req),
      incidentId: req.params.incidentId,
      reason: req.body?.reason || "",
    });
    if (result?.error === "INCIDENT_NOT_FOUND") return res.status(404).json({ success: false, code: result.error, message: "Active site-exit incident was not found." });
    return res.json({ success: true, data: result.incident });
  } catch (error) {
    return res.status(500).json({ success: false, code: "SITE_EXIT_INCIDENT_RESOLVE_FAILED", message: error?.message || "Unable to resolve site-exit incident." });
  }
}
