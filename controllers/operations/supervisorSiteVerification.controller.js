import {
    getSupervisorSiteVerificationWorker,
    listSupervisorSiteVerificationTasks,
} from "../../services/operations/supervisorSiteVerification.service.js";
import { getStaffContext } from "../../services/operations/operationRbac.service.js";

export const listSupervisorSiteVerificationTasksController = async (req, res) => {
    try {
        const tasks = await listSupervisorSiteVerificationTasks({ ...(req.query || {}), staffContext: getStaffContext(req) });
        return res.json({ success: true, count: tasks.length, data: { tasks } });
    } catch (error) {
        console.error("[SUPERVISOR_SITE_VERIFY][LIST]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load supervisor site verification tasks",
        });
    }
};

export const getSupervisorSiteVerificationWorkerController = async (req, res) => {
    try {
        const data = await getSupervisorSiteVerificationWorker(req.params.workerJobId);
        return res.json({ success: true, data });
    } catch (error) {
        console.error("[SUPERVISOR_SITE_VERIFY][WORKER]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load worker site verification status",
        });
    }
};
