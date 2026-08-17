import express from "express";

import {
    scanRiskController,
    getRiskAlertsController,
} from "../../controllers/intelligence/riskAlert.controller.js";

const router = express.Router();

router.post(
    "/scan",
    scanRiskController
);

router.get(
    "/alerts",
    getRiskAlertsController
);

export default router;