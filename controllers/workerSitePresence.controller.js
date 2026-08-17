import {
  getWorkerSitePresenceStatus,
  recordWorkerSitePresenceSample,
} from "../services/sitePresence/workerSitePresence.service.js";

function sendError(res, error) {
  return res.status(Number(error?.status || 500)).json({
    success: false,
    code: error?.code || "SITE_PRESENCE_ERROR",
    message: error?.message || "Unable to process site-presence location.",
  });
}

export async function submitWorkerSitePresenceSample(req, res) {
  try {
    const data = await recordWorkerSitePresenceSample({
      workerId: req.vendor?._id,
      payload: req.body || {},
    });
    return res.status(202).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function getMyWorkerSitePresenceStatus(req, res) {
  try {
    const data = await getWorkerSitePresenceStatus({ workerId: req.vendor?._id });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
}
