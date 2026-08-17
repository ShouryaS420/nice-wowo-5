import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    getSupervisorSiteVerificationWorkerController,
    listSupervisorSiteVerificationTasksController,
} from "../../controllers/operations/supervisorSiteVerification.controller.js";

const router = express.Router();

router.use(staffAuth);

router.get("/tasks", listSupervisorSiteVerificationTasksController);
router.get("/workers/:workerJobId", getSupervisorSiteVerificationWorkerController);

export default router;
