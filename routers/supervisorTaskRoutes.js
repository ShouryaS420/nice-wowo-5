import supervisorExecutionReadinessRoutes from "../routes/executionJobs/supervisorExecutionReadiness.routes.js";
import supervisorSiteExitIncidentRoutes from "../routes/supervisorSiteExitIncident.routes.js";
import express from "express";
import {
    acceptSupervisorTask,
    assignSupervisorTask,
    confirmSupervisorVisit,
    getMySupervisorTaskDetails,
    listMySupervisorTasks,
    startSupervisorVerification,
    getMyExecutionJobDetails,
    acceptMyExecutionJob,
    markExecutionJobReached,
    updateExecutionJobReadiness,
    blockExecutionJob,
    releaseExecutionJob,
    // updateSupervisorLiveLocation,
} from "../controllers/supervisorTaskController.js";
import { staffAuth } from "../middleware/staffAuth.js";
import { markSupervisorReachedSite, updateSupervisorLiveLocation } from "../controllers/supervisorLiveLocationController.js";
import { uploadSupervisorSiteProof } from "../controllers/supervisorProofController.js";
import { getSupervisorJobProgress } from "../controllers/executionJobProgressController.js";
import { reviewExecutionJobProgress } from "../controllers/executionJobVerificationController.js";
import { uploadVerificationPhoto } from "../middleware/uploadVerificationPhoto.js";

const router = express.Router();

router.use("/readiness-tasks", supervisorExecutionReadinessRoutes);
router.use("/site-exit-incidents", supervisorSiteExitIncidentRoutes);

/**
 * Dashboard/admin route.
 * Later add admin auth middleware.
 */
router.post("/assign", assignSupervisorTask);

/**
 * Supervisor app routes.
 */
router.get("/", staffAuth, listMySupervisorTasks);
router.get("/execution-jobs/:jobId", staffAuth, getMyExecutionJobDetails);
router.patch("/execution-jobs/:jobId/accept", staffAuth, acceptMyExecutionJob);
router.patch("/execution-jobs/:jobId/reached", staffAuth, markExecutionJobReached);
router.patch("/execution-jobs/:jobId/readiness", staffAuth, updateExecutionJobReadiness);
router.patch("/execution-jobs/:jobId/block", staffAuth, blockExecutionJob);
router.patch("/execution-jobs/:jobId/release", staffAuth, releaseExecutionJob);
router.get("/execution-jobs/:jobId/progress", staffAuth, getSupervisorJobProgress);
router.patch("/execution-jobs/:jobId/progress/:entryId/review", staffAuth, reviewExecutionJobProgress);
router.get("/:taskId", staffAuth, getMySupervisorTaskDetails);
router.patch("/:taskId/accept", staffAuth, acceptSupervisorTask);
router.patch(
    "/:taskId/visit-confirm",
    staffAuth,
    confirmSupervisorVisit
);
router.patch("/:taskId/start", staffAuth, startSupervisorVerification);
// router.patch("/:taskId/location", staffAuth, updateSupervisorLiveLocation);
router.patch("/:taskId/live-location", staffAuth, updateSupervisorLiveLocation);
router.patch("/:taskId/reached-site", staffAuth, markSupervisorReachedSite);

router.post(
    "/:taskId/site-proof",
    staffAuth,
    uploadVerificationPhoto.single("photo"),
    uploadSupervisorSiteProof
);

export default router;