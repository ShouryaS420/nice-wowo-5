import express from "express";
import path from "path";
import cron from "node-cron";
import projectDetails from './routers/projectDetails.js';
import user from './routers/user.js';
import familyMember from './routers/familyMember.js';
import raiseTicket from './routers/raiseTicket.js';
import uploadRoutes from './routers/uploadRoutes.js';
import designRoutes from './routers/designRoutes.js';
import vendorRoutes from './routers/vendorRoutes.js';
import adminPayrollRoutes from "./routers/adminPayrollRoutes.js";
import vendorApprovalRoutes from "./routers/vendorApprovalRoutes.js";
import adminAttendanceRoutes from "./routers/adminAttendanceRoutes.js";
import adminLeadershipProgramRoutes from "./routers/adminLeadershipProgramRoutes.js";
import vendorLeadershipProgramRoutes from "./routers/vendorLeadershipProgramRoutes.js";
import activitiesRouter from './routers/activities.js';
import adminAuthRouter from './routers/adminAuth/index.js';
import { adminAuthConfig } from './config/adminAuthConfig.js';
import boqRoutes from "./routers/boq.js";
import siteVisitRoutes from "./routers/siteVisitRoutes.js";
import adminSiteVisitsRouter from "./routers/adminSiteVisits.js";
import siteVisitPdfRoutes from "./routers/SiteVisitPdfRoutes.js";
import trackingRouter from "./routers/tracking.js";
import emailEventsRouter from "./routers/emailEvents.js";
import referralRoutes from "./routers/referralRoutes.js";
import adminProjectRoutes from "./routers/adminProjectRoutes.js";
import projectPaymentsRoutes from "./routers/projectPaymentsRoutes.js";
import adminProjectPaymentRoutes from "./routers/adminProjectPaymentRoutes.js";
import vendorAttendanceRoutes from "./routers/vendorAttendanceRoutes.js";
import careerRoutes from "./routers/careerRoutes.js";
import publicSiteVisitRoutes from "./routers/publicSiteVisitRoutes.js";
import webhookRoutes from "./routes/webhooks.js";
import whatsAppFlowRoutes from "./routers/whatsAppFlowRoutes.js";
import vendorLeadershipApplyRoutes from "./routers/vendorLeadershipApplyRoutes.js";
import systemLeadershipSelectionRoutes from "./routers/systemLeadershipSelectionRoutes.js";
import adminAttendanceLocations from "./routers/adminAttendanceLocations.js";

import adminLeadershipApplicationRoutes from "./routers/adminLeadershipApplicationRoutes.js";
import vendorLeadershipTeamRoutes from "./routers/vendorLeadershipTeamRoutes.js";
import vendorLeadershipExecutionRoutes from "./routers/vendorLeadershipExecutionRoutes.js";
import adminLeadershipVerificationRoutes from "./routers/adminLeadershipVerificationRoutes.js";
import adminLeadershipApprovalRoutes from "./routers/adminLeadershipApprovalRoutes.js";

import workerHomeRoutes from "./routes/workerHomeRoutes.js";
import workerAttendanceApprovalRoutes from "./routes/workerAttendanceApproval.routes.js";
import adminBannerRoutes from "./routes/adminBannerRoutes.js";
import adminTranslateRoutes from "./routes/adminTranslateRoutes.js";
import adminRoutes from "./routers/adminRoutes.js";

import publicInfoVideosRoutes from "./routers/publicInfoVideos.routes.js";
import adminInfoVideosRoutes from "./routers/adminInfoVideos.routes.js";

import referralRouter from "./routes/referrals.routes.js";
// app.use("/api/referrals", authMiddleware, referralRouter);

import cookieParser from "cookie-parser";
import cors from "cors";
import vendorNotificationRoutes from "./routers/vendorNotificationRoutes.js";

import staffAuthRoutes from "./routes/staffAuthRoutes.js";
import supervisorAttendanceApprovalRoutes from "./routes/supervisorAttendanceApproval.routes.js";
import adminAttendanceApprovalRoutes from "./routes/adminAttendanceApproval.routes.js";
import adminStaffRoutes from "./routes/adminStaffRoutes.js";
import adminShiftRoutes from "./routes/adminShiftRoutes.js";
import payrollRoutes from "./routes/payrollRoutes.js";
import staffAttendanceRoutes from "./routes/staffAttendanceRoutes.js";
import staffAppAttendanceRoutes from "./routes/staffAppAttendanceRoutes.js";
import staffSiteSwitchRoutes from "./routes/staffSiteSwitchRoutes.js";

import staffWorkerAttendanceRoutes from "./routes/staffWorkerAttendanceRoutes.js";
import clientAuthRoutes from "./routers/clientAuthRoutes.js";
import clientSiteRoutes from "./routers/clientSiteRoutes.js";
import workCatalogRoutes from "./routers/workCatalogRoutes.js";
import clientWorkEstimateRoutes from "./routers/clientWorkEstimateRoutes.js";
import clientWorkOrderRoutes from "./routers/clientWorkOrderRoutes.js";
import supervisorTaskRoutes from "./routers/supervisorTaskRoutes.js";
import supervisorPhotoRoutes from "./routers/supervisorPhotoRoutes.js";
import supervisorMaterialRoutes from "./routers/supervisorMaterialRoutes.js";
import supervisorDecisionRoutes from "./routers/supervisorDecisionRoutes.js";
import supervisorWorkerPlanRoutes from "./routers/supervisorWorkerPlanRoutes.js";
import clientSlotRoutes from "./routers/clientSlotRoutes.js";
import workOrderPaymentRoutes from "./routers/workOrderPayment.routes.js";
import workOrderLifecycleRoutes from "./routers/workOrderLifecycle.routes.js";

import operatingZoneRoutes from "./routers/operatingZoneRoutes.js";
import staffZoneAssignmentRoutes from "./routes/staffZoneAssignmentRoutes.js";
import assignmentEngineRoutes from "./routes/assignmentEngineRoutes.js";
import clientMaterialActionRoutes from "./routers/clientMaterialActionRoutes.js";
import workerIntelligenceRoutes from "./routes/workerIntelligenceRoutes.js";
import workPackageRoutes from "./routes/workPackageRoutes.js";
import workerRequirementRoutes from "./routes/workerRequirementRoutes.js";
import capacityRoutes from "./routes/intelligence/capacityRoutes.js";
import workerPoolRoutes from "./routes/intelligence/workerPoolRoutes.js";
import eligibleJobsRoutes from "./routes/intelligence/eligibleJobsRoutes.js";
import workerAllocationRoutes from "./routes/intelligence/workerAllocation.routes.js";
import workerShortlistingRoutes from "./routes/intelligence/workerShortlistingRoutes.js";
import workerJobRoutes from "./routes/intelligence/workerJob.routes.js";
import workerJobLifecycleRoutes from "./routes/intelligence/workerJobLifecycle.routes.js";
import workOrderProgressRoutes from "./routes/intelligence/workOrderProgress.routes.js";
import productivityRoutes from "./routes/intelligence/productivityRoutes.js";
import packageProgressRoutes from "./routes/intelligence/packageProgress.routes.js";
import slotCapacityRoutes from "./routes/intelligence/slotCapacity.routes.js";
import demandForecastRoutes from "./routes/intelligence/demandForecast.routes.js";
import riskAlertRoutes from "./routes/intelligence/riskAlert.routes.js";
import executionHealthRoutes from "./routes/intelligence/executionHealth.routes.js";
import clientExecutionIntelligenceRoutes from "./routes/intelligence/clientExecutionIntelligence.routes.js";
import adminIntelligenceDashboardRoutes from "./routes/intelligence/adminIntelligenceDashboard.routes.js";
import bookingSlotIntelligenceRoutes from "./routes/intelligence/bookingSlotIntelligence.routes.js";
import verifiedExecutionSlotRoutes from "./routes/intelligence/verifiedExecutionSlot.routes.js";
import slotLockRoutes from "./routes/intelligence/slotLock.routes.js";
import stationRoutes from "./routes/station.routes.js";
import workerPoolOfferWaveRoutes from "./routes/intelligence/workerPoolOfferWaveRoutes.js";
import workerOfferedJobsRoutes from "./routes/intelligence/workerOfferedJobs.routes.js";
import workerPoolReplacementRoutes from "./routes/intelligence/workerPoolReplacement.routes.js";
import workerPoolCrewLockRoutes from "./routes/intelligence/workerPoolCrewLock.routes.js";
import workerMyWorkRoutes from "./routes/intelligence/workerMyWork.routes.js";
import executionStationGroupingRoutes from "./routes/operations/executionStationGrouping.routes.js";
import operationExecutionPlanRoutes from "./routes/operations/operationExecutionPlan.routes.js";
import executionDispatchPlanRoutes from "./routes/operations/executionDispatchPlan.routes.js";
import labourReadinessTaskRoutes from "./routes/operations/labourReadinessTask.routes.js";
import workerScanRoutes from "./routes/operations/workerScan.routes.js";
import walkingDispatchRoutes from "./routes/operations/walkingDispatch.routes.js";
import transportDispatchRoutes from "./routes/operations/transportDispatch.routes.js";
import transportVehicleRoutes from "./routes/operations/transportVehicle.routes.js";
import transportRoutePlanRoutes from "./routes/operations/transportRoutePlan.routes.js";
import supervisorSiteVerificationRoutes from "./routes/operations/supervisorSiteVerification.routes.js";
import supervisorDailyReportRoutes from "./routes/operations/supervisorDailyReport.routes.js";
import operationAlertRoutes from "./routes/operations/operationAlert.routes.js";
import executionSupervisorAssignmentRoutes from "./routes/operations/executionSupervisorAssignment.routes.js";
import adminExecutionJobRoutes from "./routes/executionJobs/adminExecutionJob.routes.js";
import adminJobTemplateRoutes from "./routes/jobTemplates/adminJobTemplate.routes.js";
import adminWorkerSettlementRoutes from "./routes/adminWorkerSettlement.routes.js";
import { runOperationDelayAlertJob } from "./services/operations/operationAlert.service.js";
import { runTodayExecutionTaskGuaranteeJob } from "./services/operations/executionTaskGuarantee.service.js";
import { runWorkerPoolOfferGuaranteeJob } from "./services/intelligence/workerPoolOfferGuarantee.service.js";
import healthRoutes from "./routes/system/health.routes.js";
import { requestContext } from "./middleware/production/requestContext.js";
import { securityHeaders } from "./middleware/production/securityHeaders.js";
import { createRateLimit } from "./middleware/production/rateLimit.js";
import { notFoundHandler, errorHandler } from "./middleware/production/errorHandler.js";
import workerDeviceRoutes from "./routes/workerDevice.routes.js";

import { runSlotCapacitySnapshotJob, } from "./jobs/slotCapacitySnapshot.job.js";

import workerAppEventRoutes from "./routes/workerAppEvent.routes.js";
import workerNotificationRoutes from "./routes/workerNotification.routes.js";
import adminWorkerPriorityAlertRoutes from "./routes/adminWorkerPriorityAlert.routes.js";
export const app = express();

const ALLOWED_ORIGINS = [
    adminAuthConfig.DASHBOARD_ORIGIN,
    "http://localhost:5173",
    "http://192.168.1.5:5173",
    "http://192.168.43.65:5173",
    "http://localhost:3001",
    "http://localhost:3002",
    "https://trytowardsnorth.com",
    "https://www.trytowardsnorth.com",
    "https://towardsnorth.in",
    "https://www.towardsnorth.in",
].filter(Boolean);

app.use(express.json({
    limit: "25mb",
    verify: (req, _res, buf) => {
        req.rawBody = buf;
    }
}));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(requestContext);
app.use(securityHeaders);
app.use(createRateLimit({ windowMs: 60_000, max: Number(process.env.API_RATE_LIMIT_PER_MINUTE || 180), keyPrefix: "api" }));
app.use(cors({
    origin(origin, callback) {
        if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
        const error = new Error("Origin is not allowed by CORS policy.");
        error.statusCode = 403;
        error.code = "CORS_ORIGIN_DENIED";
        return callback(error);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "Idempotency-Key"],
}));
app.use("/api/system/health", healthRoutes);

// Use project routes
app.use('/api/projects', projectDetails);

// Use user routes
app.use('/api/user', user);

// Use familyMember routes
app.use('/api/familyMember', familyMember);

// Use raiseTicket routes
app.use('/api/raiseTicket', raiseTicket);

// Use upload images routes
app.use('/api/uploadImage', uploadRoutes);

// Designs
app.use('/api/designs', designRoutes);

// Vendor
app.use('/api/vendor', vendorRoutes);

app.use("/api/admin/payroll", adminPayrollRoutes);

app.use("/api/vendor/approval", vendorApprovalRoutes);

app.use("/api/admin/attendance", adminAttendanceLocations);

app.use("/api/vendor/attendance", vendorAttendanceRoutes);

app.use("/api/vendor/attendance-approvals", workerAttendanceApprovalRoutes);

app.use("/api/vendor/leadership", vendorLeadershipProgramRoutes);
app.use("/api/vendor/leadership", vendorLeadershipApplyRoutes);
app.use("/api/vendor/leadership", vendorLeadershipTeamRoutes);
app.use("/api/vendor/leadership", vendorLeadershipExecutionRoutes);

app.use("/api/system/leadership", systemLeadershipSelectionRoutes);

app.use("/api/admin/leadership", adminLeadershipProgramRoutes);
app.use("/api/admin/leadership", adminLeadershipApplicationRoutes);
app.use("/api/admin/leadership", adminLeadershipVerificationRoutes);
app.use("/api/admin/leadership", adminLeadershipApprovalRoutes);

app.use("/api", workerHomeRoutes);

app.use("/api", adminBannerRoutes);

app.use("/api", adminRoutes);

app.use("/api/career", careerRoutes);

app.use('/api/activities', activitiesRouter);

app.use('/api/admin-auth', adminAuthRouter);

app.use("/api/boq", boqRoutes);

app.use("/api/site-visits", siteVisitRoutes);

app.use("/api/admin", adminSiteVisitsRouter);

app.use("/api/site-visits", siteVisitPdfRoutes);

app.use("/api/vendor/app-events", workerAppEventRoutes);
app.use("/api/vendor/worker-notifications", workerNotificationRoutes);
app.use("/api/admin/worker-priority-alerts", adminWorkerPriorityAlertRoutes);

// public tracking endpoints
app.use("/t", trackingRouter);

app.use("/api/email/events", emailEventsRouter);

// app.use("/api/referrals", referralRoutes);

app.use("/api/admin", adminProjectRoutes);

app.use("/api", projectPaymentsRoutes);

app.use("/api", adminProjectPaymentRoutes);

app.use("/api/public/site-visits", publicSiteVisitRoutes);

app.use("/api/public", publicInfoVideosRoutes);

app.use("/api/admin", adminInfoVideosRoutes);

app.use("/api/referrals", referralRouter);

app.use("/api/vendor/notifications", vendorNotificationRoutes);

app.use("/api/staff-auth", staffAuthRoutes);
app.use("/api/admin/attendance-approvals", adminAttendanceApprovalRoutes);
app.use("/api/admin/staff", adminStaffRoutes);
app.use("/api/admin/staff-zone-assignments", staffZoneAssignmentRoutes);
app.use("/api/admin/staff-shifts", adminShiftRoutes);
app.use("/api/payroll", payrollRoutes);
// app.use("/api/staff/attendance", staffAttendanceRoutes);
app.use("/api/staff", staffAppAttendanceRoutes);
app.use("/api/staff/attendance/switch-site", staffSiteSwitchRoutes);

app.use("/api/staff", staffWorkerAttendanceRoutes);

// Warkr Client App routes
app.use("/api/client/auth", clientAuthRoutes);
app.use("/api/client/sites", clientSiteRoutes);

app.use("/api/work-catalog", workCatalogRoutes);
app.use("/api/client/work-estimates", clientWorkEstimateRoutes);
app.use("/api/client/work-orders", clientWorkOrderRoutes);
app.use("/api/supervisor/tasks", supervisorTaskRoutes);
app.use("/api/supervisor/attendance-approvals", supervisorAttendanceApprovalRoutes);

app.use(
    "/uploads/verification-photos",
    express.static(path.join(process.cwd(), "uploads", "verification-photos"))
);

app.use("/api/supervisor/photos", supervisorPhotoRoutes);
app.use("/api/supervisor/material", supervisorMaterialRoutes);
app.use("/api/supervisor/decision", supervisorDecisionRoutes);
app.use("/api/supervisor/worker-plan", supervisorWorkerPlanRoutes);
app.use("/api/client/slots", clientSlotRoutes);
app.use("/api/client", workOrderPaymentRoutes);
app.use("/api/staff", workOrderLifecycleRoutes);

app.use("/api/admin/operating-zones", operatingZoneRoutes);
app.use("/api/admin/assignment-engine", assignmentEngineRoutes);

app.use(
    "/uploads/work-categories",
    express.static(path.join(process.cwd(), "uploads", "work-categories"))
);

app.use("/api/client", clientMaterialActionRoutes);

app.use("/api/admin/worker-intelligence", workerIntelligenceRoutes);
app.use("/api/work-packages", workPackageRoutes);
app.use("/api/worker-requirements", workerRequirementRoutes);
app.use("/api/intelligence/capacity", capacityRoutes);
app.use("/api/intelligence/worker-pools", workerPoolRoutes);
app.use("/api/intelligence/jobs/eligible", eligibleJobsRoutes);
app.use("/api/intelligence", workerAllocationRoutes);
app.use("/api/intelligence/shortlisting", workerShortlistingRoutes);
app.use("/api/intelligence/jobs", workerJobRoutes);
app.use("/api/intelligence/job-lifecycle", workerJobLifecycleRoutes);
app.use("/api/intelligence/work-order-progress", workOrderProgressRoutes);
app.use("/api/intelligence/productivity", productivityRoutes);
app.use("/api/intelligence/package-progress", packageProgressRoutes);
app.use("/api/intelligence/slot-capacity", slotCapacityRoutes);
app.use("/api/intelligence/demand-forecast", demandForecastRoutes);
app.use("/api/intelligence/risk-alerts", riskAlertRoutes);
app.use("/api/intelligence/execution-health", executionHealthRoutes);
app.use("/api/client/execution-intelligence", clientExecutionIntelligenceRoutes);
app.use("/api/admin/intelligence-dashboard", adminIntelligenceDashboardRoutes);
app.use("/api/intelligence/booking-slots", bookingSlotIntelligenceRoutes);
app.use("/api/client/execution-slots", verifiedExecutionSlotRoutes);
app.use("/api/client/execution-slots", slotLockRoutes);
app.use("/api/station", stationRoutes);
app.use("/api/intelligence/worker-pool-offers", workerPoolOfferWaveRoutes);
app.use("/api/intelligence/worker-offers", workerOfferedJobsRoutes);
app.use("/api/intelligence/worker-pool-replacement", workerPoolReplacementRoutes);
app.use("/api/intelligence/worker-pool-crew", workerPoolCrewLockRoutes);
app.use("/api/intelligence/worker-my-work", workerMyWorkRoutes);
app.use("/api/operations", executionStationGroupingRoutes);
app.use("/api/operations", operationExecutionPlanRoutes);
app.use("/api/operations", executionDispatchPlanRoutes);
app.use("/api/operations", labourReadinessTaskRoutes);
app.use("/api/operations/worker-scans", workerScanRoutes);
app.use("/api/operations/walking-dispatch", walkingDispatchRoutes);
app.use("/api/operations/transport-dispatch", transportDispatchRoutes);
app.use("/api/operations/transport-fleet", transportVehicleRoutes);
app.use("/api/operations/transport-routes", transportRoutePlanRoutes);
app.use("/api/operations/supervisor-site-verification", supervisorSiteVerificationRoutes);
app.use("/api/operations/supervisor-daily-reports", supervisorDailyReportRoutes);
app.use("/api/operations", operationAlertRoutes);
app.use("/api/operations", executionSupervisorAssignmentRoutes);
app.use("/api/admin/execution-jobs", adminExecutionJobRoutes);
app.use("/api/admin/job-builder", adminJobTemplateRoutes);
app.use("/api/admin/worker-payout-settlements", adminWorkerSettlementRoutes);
app.use("/api/vendor/devices", workerDeviceRoutes);

cron.schedule(
    "*/15 * * * *",
    runSlotCapacitySnapshotJob
);


cron.schedule("*/1 * * * *", async () => {
    try {
        const result = await runWorkerPoolOfferGuaranteeJob({
            source: "worker-pool-offer-guarantee-cron",
            limit: 50,
            forceFinalWave: true,
        });

        if (result?.createdOfferCount || result?.failed) {
            console.log(
                `[worker-pool-offer-guarantee] checked=${result.checked} recovered=${result.recovered} createdOffers=${result.createdOfferCount} failed=${result.failed}`
            );
        }
    } catch (err) {
        console.error("[worker-pool-offer-guarantee] cron failed", err?.message || err);
    }
});

cron.schedule("*/5 * * * *", async () => {
    try {
        await runOperationDelayAlertJob();
    } catch (err) {
        console.error("[OPS-11] operation delay alert job failed", err);
    }
});

cron.schedule(
    "15 5 * * *",
    async () => {
        try {
            await runTodayExecutionTaskGuaranteeJob({ source: "daily-5-15-ist-cron", limit: 50 });
        } catch (err) {
            console.error("[OPS-13C] daily execution task guarantee failed", err);
        }
    },
    { timezone: "Asia/Kolkata" }
);

cron.schedule(
    "*/30 6-12 * * *",
    async () => {
        try {
            await runTodayExecutionTaskGuaranteeJob({ source: "morning-recovery-cron", limit: 50 });
        } catch (err) {
            console.error("[OPS-13C] morning execution task recovery failed", err);
        }
    },
    { timezone: "Asia/Kolkata" }
);


/**
 * Webhooks:
 * - Interakt webhook: /api/webhooks/interakt
 */
app.use("/api/webhooks", webhookRoutes);

/**
    * Existing WhatsApp Flow routes (if you still keep them)
*/
// app.use("/api/webhooks", whatsAppFlowRoutes);


// Production-safe terminal handlers must remain last.
app.use(notFoundHandler);
app.use(errorHandler);
