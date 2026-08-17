import express from "express";
import {
    getSupervisorVerification,
    markSupervisorReachedSite,
} from "../controllers/supervisorVerificationController.js";
import { staffAuth } from "../middleware/staffAuth.js";

const router = express.Router();

router.post(
    "/tasks/:taskId/reached",
    staffAuth,
    markSupervisorReachedSite
);

router.get(
    "/tasks/:taskId",
    staffAuth,
    getSupervisorVerification
);

export default router;