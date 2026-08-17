import mongoose from "mongoose";
import {
  getExecutionJobAssignmentMonitor,
  retryExecutionJobMatching,
  expireAndRefillExecutionJobOffers,
} from "../../services/executionJobs/executionJobAssignmentMonitor.service.js";

const SYSTEM_ACTOR_ID = new mongoose.Types.ObjectId("000000000000000000000001");
function actorFrom(req) {
  const source = req.admin || req.user || req.staff || req.auth || null;
  const rawId = source?.id || source?._id || source?.userId || source?.sub;
  return {
    type: "ADMIN",
    id: mongoose.isValidObjectId(rawId) ? new mongoose.Types.ObjectId(String(rawId)) : SYSTEM_ACTOR_ID,
    name: source?.name || source?.fullName || source?.email || "Dashboard Admin",
    role: source?.role || "admin",
  };
}
function sendError(res, error) {
  return res.status(error.statusCode || 400).json({ success: false, code: error.code || error.message || "ASSIGNMENT_MONITOR_FAILED", message: error.message });
}
export async function getAssignmentMonitor(req, res) {
  try {
    const data = await getExecutionJobAssignmentMonitor(req.params.jobId);
    if (!data) return res.status(404).json({ success: false, code: "JOB_NOT_FOUND" });
    return res.json({ success: true, data });
  } catch (error) { return sendError(res, error); }
}
export async function retryMatching(req, res) {
  try {
    const data = await retryExecutionJobMatching({ jobId: req.params.jobId, actor: actorFrom(req), expiresAt: req.body?.expiresAt || null });
    return res.json({ success: true, data });
  } catch (error) { return sendError(res, error); }
}
export async function expireAndRefill(req, res) {
  try {
    const data = await expireAndRefillExecutionJobOffers({ jobId: req.params.jobId, actor: actorFrom(req) });
    return res.json({ success: true, data });
  } catch (error) { return sendError(res, error); }
}
