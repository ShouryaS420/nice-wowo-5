import express from "express";
import { requireAdminAuth } from "../middleware/adminAuth/requireAdminAuth.js";
import { getSettings,updateSettings,runScheduler,listDiagnostics,getDiagnostic,manualDispatch,overview,runJobAlertRecovery,jobAlertOverview,siteExitProductionOverview,runSiteExitRecovery,siteExitRuntimePolicy } from "../controllers/adminWorkerPriorityAlert.controller.js";
const router=express.Router(); router.use(requireAdminAuth);
router.get("/overview",overview); router.get("/site-exit/overview",siteExitProductionOverview); router.get("/site-exit/runtime",siteExitRuntimePolicy); router.post("/site-exit/reconcile",runSiteExitRecovery); router.get("/job-alerts/overview",jobAlertOverview); router.post("/job-alerts/reconcile",runJobAlertRecovery); router.get("/settings",getSettings); router.put("/settings",updateSettings); router.post("/scheduler/run",runScheduler); router.get("/diagnostics",listDiagnostics); router.get("/diagnostics/:eventId",getDiagnostic); router.post("/dispatch",manualDispatch);
export default router;
