import { getClientExecutionTimeline } from "../../services/operations/clientExecutionTimeline.service.js";

function sendSuccess(res, data) {
    return res.status(200).json({ success: true, data });
}

function sendError(res, err) {
    const status = err?.statusCode || 500;
    return res.status(status).json({
        success: false,
        message: err?.message || "Unable to load client execution timeline.",
    });
}

export async function getClientExecutionTimelineController(req, res) {
    try {
        const workOrderId = req.params.workOrderId || req.query.workOrderId;
        const data = await getClientExecutionTimeline({
            workOrderId,
            poolId: req.query.poolId || null,
        });

        return sendSuccess(res, data);
    } catch (err) {
        return sendError(res, err);
    }
}
