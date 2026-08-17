import express from "express";

import {
    getHealthController,
    recalculateHealthController,
} from "../../controllers/intelligence/executionHealth.controller.js";

const router = express.Router();

router.post(
    "/:workOrderId/recalculate",
    recalculateHealthController
);

router.get(
    "/:workOrderId",
    getHealthController
);

export default router;