import {
    ensureSupervisorDailyReportForTask,
    listSupervisorDailyReports,
    refreshSupervisorDailyReport,
    submitEveningReport,
    submitMorningBriefingReport,
    submitSiteReadinessReport,
} from "../../services/operations/supervisorDailyReport.service.js";
import { getStaffContext } from "../../services/operations/operationRbac.service.js";

function actorFromRequest(req) {
    const actor = req.staff || req.user || req.admin || req.auth || {};
    return { ...actor, staffContext: getStaffContext(req) };
}

export const listSupervisorDailyReportsController = async (req, res) => {
    try {
        const reports = await listSupervisorDailyReports({ ...(req.query || {}), staffContext: getStaffContext(req) });
        return res.json({ success: true, count: reports.length, data: { reports } });
    } catch (error) {
        console.error("[SUPERVISOR_DAILY_REPORT][LIST]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to load supervisor daily reports",
        });
    }
};

export const ensureSupervisorDailyReportController = async (req, res) => {
    try {
        const report = await ensureSupervisorDailyReportForTask(req.params.readinessTaskId, {
            supervisor: actorFromRequest(req),
            staffContext: getStaffContext(req),
        });
        return res.json({ success: true, data: { report } });
    } catch (error) {
        console.error("[SUPERVISOR_DAILY_REPORT][ENSURE]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to prepare supervisor report",
        });
    }
};

export const submitSiteReadinessReportController = async (req, res) => {
    try {
        const report = await submitSiteReadinessReport(req.params.reportId, req.body || {}, actorFromRequest(req));
        return res.json({ success: true, data: { report } });
    } catch (error) {
        console.error("[SUPERVISOR_DAILY_REPORT][SITE_READINESS]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to submit site readiness report",
        });
    }
};

export const submitMorningBriefingReportController = async (req, res) => {
    try {
        const report = await submitMorningBriefingReport(req.params.reportId, req.body || {}, actorFromRequest(req));
        return res.json({ success: true, data: { report } });
    } catch (error) {
        console.error("[SUPERVISOR_DAILY_REPORT][MORNING]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to submit morning briefing",
        });
    }
};

export const submitEveningReportController = async (req, res) => {
    try {
        const report = await submitEveningReport(req.params.reportId, req.body || {}, actorFromRequest(req));
        return res.json({ success: true, data: { report } });
    } catch (error) {
        console.error("[SUPERVISOR_DAILY_REPORT][EVENING]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to submit evening report",
        });
    }
};

export const refreshSupervisorDailyReportController = async (req, res) => {
    try {
        const report = await refreshSupervisorDailyReport(req.params.reportId, actorFromRequest(req));
        return res.json({ success: true, data: { report } });
    } catch (error) {
        console.error("[SUPERVISOR_DAILY_REPORT][REFRESH]", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Failed to refresh supervisor report",
        });
    }
};
