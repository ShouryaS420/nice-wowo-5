import express from "express";
import {
    getAdminIntelligenceOverviewController,
} from "../../controllers/intelligence/adminIntelligenceDashboard.controller.js";

const router = express.Router();

/**
 * TODO: add admin auth middleware before production.
 */

router.get("/overview", getAdminIntelligenceOverviewController);

export default router;