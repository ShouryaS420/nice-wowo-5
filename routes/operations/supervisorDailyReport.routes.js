import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    ensureSupervisorDailyReportController,
    listSupervisorDailyReportsController,
    refreshSupervisorDailyReportController,
    submitEveningReportController,
    submitMorningBriefingReportController,
    submitSiteReadinessReportController,
} from "../../controllers/operations/supervisorDailyReport.controller.js";

const router = express.Router();

router.use(staffAuth);

router.get("/reports", listSupervisorDailyReportsController);
router.post("/tasks/:readinessTaskId/ensure", ensureSupervisorDailyReportController);
router.post("/reports/:reportId/site-readiness", submitSiteReadinessReportController);
router.post("/reports/:reportId/morning-briefing", submitMorningBriefingReportController);
router.post("/reports/:reportId/evening-report", submitEveningReportController);
router.post("/reports/:reportId/refresh", refreshSupervisorDailyReportController);

export default router;
