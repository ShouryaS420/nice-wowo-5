import express from "express";
import {
    generateDefaultDemandForecastsController,
    generateDemandForecastController,
    getDemandForecastController,
} from "../../controllers/intelligence/demandForecast.controller.js";

const router = express.Router();

/**
 * TODO: Add admin auth before production.
 */

router.post("/generate", generateDemandForecastController);

router.post("/generate-defaults", generateDefaultDemandForecastsController);

router.get("/:cityKey/:windowDays", getDemandForecastController);

export default router;