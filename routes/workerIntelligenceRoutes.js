import express from "express";
import {
    syncApprovedWorkers,
    syncOneWorkerIntelligence,
} from "../controllers/workerIntelligenceController.js";

const router = express.Router();

/**
 * TODO: Add admin auth middleware before production.
 */
router.post("/sync-approved", syncApprovedWorkers);
router.post("/workers/:workerId/sync", syncOneWorkerIntelligence);

export default router;