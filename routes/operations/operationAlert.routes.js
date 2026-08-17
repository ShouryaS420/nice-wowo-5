import express from "express";
import { staffAuth } from "../../middleware/staffAuth.js";
import {
    acknowledgeAlert,
    getOperationAlerts,
    resolveAlert,
    runOperationAlertsNow,
} from "../../controllers/operations/operationAlert.controller.js";

const router = express.Router();

router.use(staffAuth);

router.get("/operation-alerts", getOperationAlerts);
router.post("/operation-alerts/run-now", runOperationAlertsNow);
router.post("/operation-alerts/:alertId/acknowledge", acknowledgeAlert);
router.post("/operation-alerts/:alertId/resolve", resolveAlert);

export default router;
