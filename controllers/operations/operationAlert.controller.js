import {
    acknowledgeOperationAlert,
    listOperationAlerts,
    resolveOperationAlert,
    runOperationDelayAlertJob,
} from "../../services/operations/operationAlert.service.js";
import { getStaffContext } from "../../services/operations/operationRbac.service.js";

function sendError(res, err) {
    return res.status(400).json({
        success: false,
        message: err?.message || "Operation alert request failed.",
    });
}

export async function getOperationAlerts(req, res) {
    try {
        const result = await listOperationAlerts({ ...(req.query || {}), staffContext: getStaffContext(req) });
        return res.json({ success: true, ...result });
    } catch (err) {
        return sendError(res, err);
    }
}

export async function runOperationAlertsNow(req, res) {
    try {
        const result = await runOperationDelayAlertJob(req.body || {});
        return res.json({ success: true, ...result });
    } catch (err) {
        return sendError(res, err);
    }
}

export async function acknowledgeAlert(req, res) {
    try {
        const actorId = req.user?._id || req.staff?._id || req.body?.actorId || null;
        const result = await acknowledgeOperationAlert(req.params.alertId, actorId, { staffContext: getStaffContext(req) });
        return res.json({ success: true, ...result });
    } catch (err) {
        return sendError(res, err);
    }
}

export async function resolveAlert(req, res) {
    try {
        const actorId = req.user?._id || req.staff?._id || req.body?.actorId || null;
        const result = await resolveOperationAlert(req.params.alertId, {
            actorId,
            note: req.body?.note || "Resolved manually.",
        }, { staffContext: getStaffContext(req) });
        return res.json({ success: true, ...result });
    } catch (err) {
        return sendError(res, err);
    }
}
